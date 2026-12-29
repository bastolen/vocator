import { readFileSync } from 'node:fs';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { describeEnv } from './server-status.ts';
import { createTestDatabase, startVocator } from './testing.ts';

const { db, drop } = await createTestDatabase();
const env = {
  ...{
    SECRET: 'hidden-1',
    DATABASE_PASSWORD: 'hidden-2',
    DATABASE_URL: 'postgres://a:hidden-3@b/c',
  },
  ...{ MAIL_FROM: 'Vocator <vocator@example.com>', SMTP_URL: 'smtps://name:hidden-4@example.com' },
  ...{ MAIL_BOUNCE_ADDRESS: 'bounces@example.com' },
  ...{ MAIL_BOUNCE_MAILBOX: 'imaps://name:hidden-5@example.com', TIME_ZONE: 'Europe/Amsterdam' },
  ...{ SOMETHING_ELSE: 'hidden-6', DEFAULT_COUNTRY: '' },
};
let vocator: Awaited<ReturnType<typeof startVocator>>;

beforeAll(async () => {
  vocator = await startVocator({ db, env });
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

test('an administrator sees how the server is doing, and never a secret', async () => {
  const admin = await vocator.logInAsAdmin();
  await db
    .insertInto('commandRuns')
    .values({ command: 'segment:update', startedAt: new Date(), endedAt: new Date(), failed: true })
    .execute();
  const answer = await (await admin('/auth/api/server')).text();
  expect(answer).not.toContain('hidden');
  const { commands, database, ...status } = JSON.parse(answer);
  expect(status.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(Date.parse(status.startedAt)).toBeLessThan(Date.now());
  expect(database.version).toMatch(/^\d+(\.\d+)?$/);
  expect(database.size).toBeGreaterThan(1_000_000);
  expect(commands.failed).toEqual(['segment:update']);
  expect(commands.never).toContain('email:send');
  expect(commands.never).toHaveLength(commands.all - 1);

  const secret = { secret: true, value: null, page: null };
  expect(status.env).toHaveLength(8);
  expect(status.env).toEqual(
    expect.arrayContaining([
      ...['SECRET', 'DATABASE_PASSWORD', 'DATABASE_URL', 'SMTP_URL', 'MAIL_BOUNCE_MAILBOX'].map(
        (name) => ({ name, ...secret }),
      ),
      { name: 'TIME_ZONE', secret: false, value: 'Europe/Amsterdam', page: 'general' },
      { name: 'MAIL_FROM', secret: false, value: env.MAIL_FROM, page: 'email' },
    ]),
  );
});

test('only for administrators', async () => {
  const other = await vocator.logInWithRole({ 'general.view': 'all', 'general.edit': 'all' });
  expect((await other('/auth/api/server')).status).toBe(403);
  expect((await vocator.browser()('/auth/api/server')).status).toBe(401);
});

test('what a plugin opens counts as a secret, and Docker sets some itself', () => {
  const secret = (name: string) => ({ name, secret: true, value: null, page: null });
  const all = {
    ...{ PLUGIN_REGION: 'eu', PORT: '4000', FILES_DIR: '/files', DATABASE_URL: 'x' },
    ...{ VOCATOR_VERSION: '1.2.3', IN_DOCKER: 'true' },
  };
  const version = { name: 'VOCATOR_VERSION', secret: false, value: '1.2.3', page: null };
  // With your own PostgreSQL, its address is in .env.
  expect(describeEnv(all, ['PLUGIN_REGION', 'NOT_SET'])).toEqual([
    ...[secret('DATABASE_URL'), version, secret('PLUGIN_REGION')],
  ]);
  expect(describeEnv({ ...all, DATABASE_PASSWORD: 'x' }, [])).toEqual([
    ...[secret('DATABASE_PASSWORD'), version],
  ]);
});

test('every setting in .env.example is a secret or has a place', () => {
  const example = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
  const names = [...example.matchAll(/^#?([A-Z][A-Z_]+)=/gm)].map(([, name = '']) => name);
  const found = describeEnv(Object.fromEntries(names.map((name) => [name, 'x'])), names);
  expect(
    found
      .filter(({ secret }) => secret)
      .map(({ name }) => name)
      .sort(),
  ).toEqual([
    ...['DATABASE_URL', 'MAILJET_API_KEY', 'MAILJET_SECRET_KEY'],
    ...['MAIL_BOUNCE_MAILBOX', 'SECRET', 'SES_ACCESS_KEY_ID', 'SES_SECRET_ACCESS_KEY', 'SMTP_URL'],
    'TRACKING_KEY',
  ]);
});
