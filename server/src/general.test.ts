import { afterAll, expect, onTestFinished, test } from 'vitest';

import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

const address = '/auth/api/general';
const start = async (env = {}) => {
  const vocator = await startVocator({ db, env });
  onTestFinished(vocator.stop);
  return vocator;
};
const read = async (send: Send) => (await send(address)).json();
const put = (send: Send, json: object) => send(address, { method: 'PUT', json });
const save = (send: Send, timeZone: string, version = 0) =>
  put(send, { timeZone: { value: timeZone, version } });

test('an administrator chooses the time zone, and .env wins', async () => {
  const { logInAsAdmin } = await start();
  const admin = await logInAsAdmin();
  expect(await read(admin)).toMatchObject({
    timeZone: { value: 'UTC', version: 0, inEnv: false },
    country: { value: '', version: 0, inEnv: false },
  });
  expect((await save(admin, 'Europe/Nowhere')).status).toBe(400);
  expect((await save(admin, 'Europe/Amsterdam')).status).toBe(200);
  expect(await read(admin)).toMatchObject({ timeZone: { value: 'Europe/Amsterdam' } });
  // Someone else who still sees the old one.
  expect((await save(admin, 'Asia/Tokyo')).status).toBe(409);
  const entry = await db
    .selectFrom('activity')
    .select('details')
    .where('kind', '=', 'general.time-zone')
    .executeTakeFirstOrThrow();
  expect(entry.details).toEqual({ from: 'UTC', to: 'Europe/Amsterdam' });

  const later = await (await start({ TIME_ZONE: 'Asia/Tokyo' })).logInAsAdmin();
  expect(await read(later)).toMatchObject({ timeZone: { inEnv: true, value: 'Asia/Tokyo' } });
  const refused = await save(later, 'UTC', 1);
  expect([refused.status, (await refused.json()).code]).toEqual([409, 'set-in-env']);
});

test('the default country can be chosen and removed, also when the time zone is in .env', async () => {
  const admin = await (await start({ TIME_ZONE: 'Asia/Tokyo' })).logInAsAdmin();
  const { countries } = await read(admin);
  expect(countries).toContain('NL');
  const choose = (value: string, version: number) => put(admin, { country: { value, version } });
  expect((await choose('XX', 0)).status).toBe(400);
  expect((await choose('NL', 0)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ country: { value: 'NL', version: 1 } });
  expect((await choose('', 1)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ country: { value: '' } });
  const entries = await db
    .selectFrom('activity')
    .select('details')
    .where('kind', '=', 'general.country')
    .orderBy('at')
    .execute();
  expect(entries.map(({ details }) => details)).toEqual([
    { from: '', to: 'NL' },
    { from: 'NL', to: '' },
  ]);

  const later = await (await start({ DEFAULT_COUNTRY: 'be' })).logInAsAdmin();
  expect(await read(later)).toMatchObject({ country: { inEnv: true, value: 'BE' } });
  expect((await put(later, { country: { value: 'NL', version: 2 } })).status).toBe(409);
});

test('the websites that may show forms can be chosen and removed, and .env wins', async () => {
  const admin = await (await start()).logInAsAdmin();
  expect(await read(admin)).toMatchObject({
    formWebsites: { value: '', version: 0, inEnv: false },
  });
  const choose = (value: string, version: number) =>
    put(admin, { formWebsites: { value, version } });
  expect((await choose('example.com\nnot a website', 0)).status).toBe(400);
  expect((await choose('https://www.example.com/a\nexample.com\nschool.test', 0)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ formWebsites: { value: 'example.com,school.test' } });
  expect((await choose('', 1)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ formWebsites: { value: '' } });
  const entries = await db
    .selectFrom('activity')
    .select('details')
    .where('kind', '=', 'general.form-websites')
    .orderBy('at')
    .execute();
  expect(entries.map(({ details }) => details)).toEqual([
    { from: '', to: 'example.com, school.test' },
    { from: 'example.com, school.test', to: '' },
  ]);

  const later = await (await start({ FORM_WEBSITES: 'example.org' })).logInAsAdmin();
  expect(await read(later)).toMatchObject({ formWebsites: { inEnv: true, value: 'example.org' } });
  expect((await put(later, { formWebsites: { value: '', version: 2 } })).status).toBe(409);
});

test('only an administrator chooses the allowed hosts, and .env wins', async () => {
  const vocator = await start();
  const admin = await vocator.logInAsAdmin();
  const choose = (value: string, version: number, from = admin) =>
    put(from, { allowedHosts: { value, version } });
  const editor = await vocator.logInWithRole({ 'general.view': 'all', 'general.edit': 'all' });
  expect((await choose('example.com', 0, editor)).status).toBe(403);
  expect((await choose('not a host', 0)).status).toBe(400);
  expect((await choose('*.Example.com,10.0.0.0/24', 0)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ allowedHosts: { value: '*.example.com,10.0.0.0/24' } });
  const [entry] = await db
    .selectFrom('activity')
    .select('details')
    .where('kind', '=', 'general.allowed-hosts')
    .execute();
  expect(entry?.details).toEqual({ from: '', to: '*.example.com, 10.0.0.0/24' });

  const later = await (await start({ ALLOWED_HOSTS: 'crm.internal' })).logInAsAdmin();
  expect(await read(later)).toMatchObject({ allowedHosts: { inEnv: true, value: 'crm.internal' } });
  expect((await put(later, { allowedHosts: { value: '', version: 1 } })).status).toBe(409);
});

test('the line to unsubscribe needs a link, and an empty one is that of Vocator', async () => {
  const admin = await (await start()).logInAsAdmin();
  const own = (await read(admin)).unsubscribeLine.value;
  const link = (words: string) => `{{email:unsubscribe_link|${words}}}`;
  expect(own).toContain('{{email:unsubscribe_link|');
  const choose = (value: string, version: number) =>
    put(admin, { unsubscribeLine: { value, version } });
  const wrong = ['No link', '[Stop]', link(' '), '{{email:unsubscribe_link}}'];
  for (const text of [...wrong, link('One') + link('Two'), '{{contact:first_name|Stop}}']) {
    expect((await choose(text, 0)).status, text).toBe(400);
  }
  const mine = `Geen zin meer? ${link('Meld je af')}.`;
  expect((await choose(mine, 0)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ unsubscribeLine: { value: mine } });
  expect((await choose('', 1)).status).toBe(200);
  expect((await read(admin)).unsubscribeLine.value).toBe(own);

  const value = `Bye? ${link('Stop')}`;
  const later = await (await start({ UNSUBSCRIBE_LINE: value })).logInAsAdmin();
  expect(await read(later)).toMatchObject({ unsubscribeLine: { inEnv: true, value } });
  const refused = await put(later, { unsubscribeLine: { value: '', version: 2 } });
  expect(refused.status).toBe(409);
});

test('only for people with the permission', async () => {
  const { logInWithRole } = await start();
  expect((await (await logInWithRole({ 'segments.view': 'all' }))(address)).status).toBe(403);
  const viewer = await logInWithRole({ 'general.view': 'all' });
  expect((await viewer(address)).status).toBe(200);
  expect((await save(viewer, 'UTC')).status).toBe(403);
});

test('Vocator does not start with a time zone in .env that does not exist', async () => {
  await expect(startVocator({ db, env: { TIME_ZONE: 'Mars' } })).rejects.toThrow(
    'TIME_ZONE has to be a time zone, such as Europe/Amsterdam',
  );
});

test('Dot can be turned off for everyone, and .env wins', async () => {
  const vocator = await start();
  const admin = await vocator.logInAsAdmin();
  const choose = (value: string, version: number) => put(admin, { showDot: { value, version } });
  const forEveryone = async (send: Send) =>
    (await (await send('/auth/api/session')).json()).dotForEveryone;
  expect(await read(admin)).toMatchObject({ showDot: { value: 'true', inEnv: false } });
  expect((await choose('sometimes', 0)).status).toBe(400);
  expect(await forEveryone(admin)).toBe(true);
  expect((await choose('false', 0)).status).toBe(200);
  expect(await read(admin)).toMatchObject({ showDot: { value: 'false', version: 1 } });
  expect(await forEveryone(admin)).toBe(false);
  expect((await choose('true', 1)).status).toBe(200);
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'details'])
    .where('kind', 'like', 'general.dot-%')
    .orderBy('at')
    .execute();
  expect(entries).toEqual([
    { kind: 'general.dot-off', details: {} },
    { kind: 'general.dot-on', details: {} },
  ]);

  const off = await (await start({ SHOW_DOT: 'false' })).logInAsAdmin();
  expect(await read(off)).toMatchObject({ showDot: { inEnv: true, value: 'false' } });
  expect(await forEveryone(off)).toBe(false);
  expect((await put(off, { showDot: { value: 'true', version: 2 } })).status).toBe(409);
});

test('Vocator does not start with another word for Dot in .env', async () => {
  await expect(startVocator({ db, env: { SHOW_DOT: 'maybe' } })).rejects.toThrow(
    'SHOW_DOT has to be true or false',
  );
});
