import { sql } from 'kysely';
import { afterAll, beforeEach, expect, onTestFinished, test } from 'vitest';

import type { SendMail } from './mail.ts';
import { createTestDatabase, setTestMode, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);
const mails: Parameters<SendMail>[0][] = [];

beforeEach(async () => {
  mails.length = 0;
  await sql`delete from settings where name like 'test-mode%'`.execute(db);
  await sql`truncate activity, campaigns cascade`.execute(db);
});

const start = async (env = {}) => {
  const vocator = await startVocator({
    ...{ db, env },
    sendMail: async (mail) => void mails.push(mail),
  });
  onTestFinished(vocator.stop);
  return vocator;
};
const path = '/auth/api/test-mode';
const read = async (send: Send) => (await send(path)).json();
const entries = async () => {
  const kinds = sql<boolean>`kind like 'test-mode.%'`;
  const found = await db
    .selectFrom('activity')
    .select(['kind', 'details', 'userId'])
    .where(kinds)
    .orderBy('at')
    .execute();
  return found.map(({ kind, details, userId }) => ({ kind, details, byUser: Boolean(userId) }));
};
async function addCampaign(isLive = true) {
  const { id } = await db
    .insertInto('campaigns')
    .values({ name: 'Welcome', draft: '{}', revision: 'a' } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  if (isLive) {
    await sql`
      with made as (
        insert into campaign_versions (campaign_id, number, content) values (${id}, 1, '{}') returning id
      )
      update campaigns set live_version = made.id from made where campaigns.id = ${id}`.execute(db);
  }
  return id;
}
const pauseOf = (id: string) =>
  db
    .selectFrom('campaigns')
    .select(['pausedAt', 'pausedBy', 'pauseReason'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();

test('an administrator turns it on and off, and the activity log says who', async () => {
  const { logInAsAdmin } = await start();
  const admin = await logInAsAdmin();
  expect(await read(admin)).toEqual({
    ...{ isOn: false, addresses: [], sendsData: false, version: 0, inEnv: false },
    running: { campaigns: 0, broadcasts: 0 },
  });
  await setTestMode(admin, ['Ada@Example.com', '*.example.org']);
  expect(await read(admin)).toMatchObject({
    ...{ isOn: true, addresses: ['ada@example.com', '*.example.org'], version: 1 },
  });
  expect(await (await admin('/auth/api/session')).json()).toMatchObject({ testMode: true });
  await setTestMode(admin, ['example.org'], { sendsData: true });
  await setTestMode(admin, undefined, { addresses: 'example.org', sendsData: true });
  expect(await entries()).toEqual([
    {
      ...{ kind: 'test-mode.on', byUser: true },
      details: { allowed: 'ada@example.com, *.example.org' },
    },
    {
      ...{ kind: 'test-mode.addresses', byUser: true },
      details: { from: 'ada@example.com, *.example.org', to: 'example.org' },
    },
    { kind: 'test-mode.data', byUser: true, details: { from: 'off', to: 'on' } },
    { kind: 'test-mode.off', byUser: true, details: { campaigns: 0, broadcasts: 0 } },
  ]);
});

test('wrong addresses, an old screen and other people are refused', async () => {
  const { logInAsAdmin, logInWithRole } = await start();
  const admin = await logInAsAdmin();
  await expect(setTestMode(admin, ['not an address'])).rejects.toThrow();
  await setTestMode(admin, ['example.com']);
  const old = { isOn: false, addresses: '', sendsData: false, version: 0 };
  expect((await admin(path, { method: 'PUT', json: old })).status).toBe(409);
  const other = await logInWithRole({ 'mail.view': 'all', 'mail.edit': 'all' });
  expect((await other(path)).status).toBe(403);
  // They do see that it is on.
  expect(await (await other('/auth/api/session')).json()).toMatchObject({ testMode: true });
});

test('someone who is not signed in does not learn that it is on', async () => {
  const { publicUrl } = await start({ TEST_MODE: 'on' });
  const answer = await (await fetch(`${publicUrl}/auth/api/session`)).json();
  expect(answer.testMode).toBe(false);
});

test('turning it off pauses live campaigns, unless someone chooses otherwise', async () => {
  const admin = await (await start()).logInAsAdmin();
  const live = await addCampaign();
  const draft = await addCampaign(false);
  await setTestMode(admin, []);
  expect(await read(admin)).toMatchObject({ running: { campaigns: 1, broadcasts: 0 } });
  await setTestMode(admin, undefined, { pause: false });
  expect(await pauseOf(live)).toMatchObject({ pausedAt: null });
  await setTestMode(admin, []);
  await setTestMode(admin, undefined);
  expect(await pauseOf(live)).toEqual({
    ...{ pausedAt: expect.any(Date), pausedBy: expect.any(String) },
    pauseReason: { testMode: true },
  });
  expect(await pauseOf(draft)).toMatchObject({ pausedAt: null });
});

test('.env wins, and turning it off there always pauses', async () => {
  const live = await addCampaign();
  const env = { TEST_MODE: 'on', TEST_MODE_ADDRESSES: 'ada@example.com, example.org' };
  const admin = await (await start(env)).logInAsAdmin();
  expect(await read(admin)).toMatchObject({
    ...{ isOn: true, inEnv: true, addresses: ['ada@example.com', 'example.org'] },
  });
  await expect(setTestMode(admin, undefined)).rejects.toThrow('set-in-env');
  // Another start changes nothing.
  await start(env);
  expect(await pauseOf(live)).toMatchObject({ pausedAt: null });
  await start();
  expect(await pauseOf(live)).toMatchObject({ pausedBy: null, pauseReason: { testMode: true } });
  expect(await entries()).toEqual([
    { kind: 'test-mode.on', byUser: false, details: { allowed: 'ada@example.com, example.org' } },
    { kind: 'test-mode.off', byUser: false, details: { campaigns: 1, broadcasts: 0 } },
  ]);
});

test.each([
  { TEST_MODE: 'yes' },
  { TEST_MODE: 'on', TEST_MODE_ADDRESSES: 'ada' },
  { TEST_MODE: 'on', TEST_MODE_SEND_DATA: 'maybe' },
])('Vocator does not start with %j', async (env) => {
  await expect(start(env)).rejects.toThrow(/TEST_MODE/);
});

test('an email to a contact is held back, and the timeline says why', async () => {
  const admin = await (await start()).logInAsAdmin();
  await setTestMode(admin, ['example.org']);
  mails.length = 0;
  const emails = '/auth/api/emails';
  const { id } = await (await admin(emails, { json: { name: 'Hi', kind: 'service' } })).json();
  const { revision } = await (await admin(`${emails}/${id}`)).json();
  const to = crypto.randomUUID().replaceAll('-', '');
  const text = [{ type: 'text', text: 'Hi' }];
  const content = {
    ...{ format: 3, preview: [], subject: text },
    blocks: [{ id: 'a', type: 'text', lines: [{ text }] }],
  };
  await admin(`${emails}/${id}`, {
    ...{ method: 'PUT', json: { name: 'Hi', content, from: [revision], to } },
  });
  await admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } });
  const { id: contact } = await (
    await admin('/auth/api/contacts', { json: { email: 'ada@example.com' } })
  ).json();
  const send = { json: { email: id, once: to } };
  const answer = await admin(`/auth/api/contacts/${contact}/emails`, send);
  expect(answer.ok, await answer.clone().text()).toBe(true);
  const { events } = await (await admin(`/auth/api/contacts/${contact}/events`)).json();
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: 'email.held',
      details: expect.objectContaining({ problem: 'test-mode' }),
    }),
  );
  // The test of an email says it right away.
  const tried = await admin(`${emails}/${id}/test`, { json: { to: 'ada@example.com' } });
  expect((await tried.json()).code).toBe('test-mode');
  expect(mails).toEqual([]);
});

test('an invitation and a new password always go out', async () => {
  const admin = await (await start()).logInAsAdmin();
  await setTestMode(admin, []);
  mails.length = 0;
  const { id: role } = await db.selectFrom('roles').select('id').limit(1).executeTakeFirstOrThrow();
  const json = { name: 'Eva', email: 'eva@example.com', roleId: role, send: true };
  const answer = await admin('/auth/api/users', { json });
  expect(answer.ok, await answer.clone().text()).toBe(true);
  expect(mails.map(({ to }) => to)).toEqual(['eva@example.com']);
});
