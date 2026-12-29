import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { createVault, useNewestSecret } from './secrets.ts';
import { createSettings, type Env } from './settings.ts';
import { createTestDatabase, testSecret } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);
beforeEach(async () => void (await db.deleteFrom('settings').where('name', '=', 'post').execute()));

const group = {
  name: 'post',
  settings: {
    region: { env: 'POST_REGION', rule: z.string().regex(/^[a-z]+$/, 'has to be small letters.') },
    key: { env: 'POST_KEY', rule: z.string().min(4, 'is too short.'), secret: true as const },
  },
};
const open = (env: Env = {}, secret = testSecret) =>
  createSettings(db, createVault(secret), env)(group);
const saved = { region: 'europe', key: 'hidden key' };
const stored = async () =>
  JSON.stringify(await db.selectFrom('settings').selectAll().where('name', '=', 'post').execute());

test('.env wins, and what was saved counts again after it is gone', async () => {
  expect(await open().read()).toBeUndefined();
  await open().save(db, saved);
  expect(await open().read()).toEqual(saved);
  const fromEnv = open({ POST_REGION: 'asia', POST_KEY: 'other key' });
  expect(await fromEnv.read()).toEqual({ region: 'asia', key: 'other key' });
  expect((await fromEnv.saved()).values).toEqual(saved);
  expect(await open({ POST_REGION: '', POST_KEY: ' ' }).read()).toEqual(saved);
});

test('a set never comes from two places', async () => {
  await open().save(db, saved);
  expect(() => open({ POST_REGION: 'asia' })).toThrow('Set POST_KEY too');
  expect(() => open({ POST_KEY: 'other key' })).toThrow('Set POST_REGION too');
});

test('the same rule checks both, without repeating what was typed', async () => {
  const wrong = { region: 'Europe', key: 'hidden key' };
  expect(() => open({ POST_REGION: wrong.region, POST_KEY: wrong.key })).toThrow(
    /^POST_REGION has to be small letters\.$/,
  );
  await expect(open().save(db, wrong)).rejects.toThrow(/^POST_REGION has to be small letters\.$/);
  expect(await stored()).toBe('[]');
});

test('two people cannot overwrite the change of each other', async () => {
  await open().save(db, saved, 0);
  await expect(open().save(db, saved, 0)).rejects.toMatchObject({ code: 'changed-meanwhile' });
  await open().save(db, { ...saved, region: 'asia' }, 1);
  await expect(open().save(db, saved, 1)).rejects.toMatchObject({ code: 'changed-meanwhile' });
  expect(await open().saved()).toMatchObject({ version: 2, values: { region: 'asia' } });
});

test('a secret is encrypted, and stays readable with a new SECRET', async () => {
  const [second, third] = ['b'.repeat(32), 'c'.repeat(32)];
  await open().save(db, saved);
  expect(await stored()).not.toContain('hidden');
  expect(await stored()).toContain('europe');

  const both = `2:${second},1:${testSecret}`;
  expect(await open({}, both).read()).toEqual(saved);
  await useNewestSecret(db, createVault(both));
  expect(await open({}, `2:${second}`).read()).toEqual(saved);

  // Someone who forgot to keep the old one can still put it back.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await useNewestSecret(db, createVault(`3:${third}`));
  expect(warn.mock.calls.join()).toContain('"post"');
  expect(await open({}, `3:${third}`).saved()).toEqual({ version: 1, broken: true });
  expect(await open({}, `3:${third},2:${second}`).read()).toEqual(saved);

  // A different secret with the same number.
  warn.mockClear();
  await useNewestSecret(db, createVault(`2:${third}`));
  expect(warn.mock.calls.join()).toContain('"post"');
  expect(await open({}, `2:${second}`).read()).toEqual(saved);
  warn.mockRestore();
});
