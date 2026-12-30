import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, makeTestApp, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  for (const table of ['sentEmails', 'broadcasts', 'segments', 'contacts', 'emails'] as const) {
    await db.deleteFrom(table).execute();
  }
});

const day = 24 * 60 * 60_000;
const inDays = (days: number) => new Date(Date.now() + days * day);

let count = 0;
async function person(more = {}) {
  const email = `person${++count}@example.com`;
  const { id } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', email, fields: '{}', ...more })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
async function segment(members: string[], rules: object[] = []) {
  const { id } = await db
    .insertInto('segments')
    .values({
      ...{ name: `Readers ${++count}`, updatedAt: new Date() },
      rules: JSON.stringify({ match: 'all', rules }),
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  if (members.length) {
    await db
      .insertInto('segmentMembers')
      .values(members.map((contactId) => ({ segmentId: id, contactId })))
      .execute();
  }
  return id;
}
async function plan(segments: string[], { without = [] as string[], ...more }: Json = {}) {
  const response = await admin('/auth/api/emails', { json: { name: 'News', kind: 'marketing' } });
  const { id: emailId } = await response.json();
  const { id: userId } = await db
    .selectFrom('users')
    .select('id')
    .orderBy('createdAt')
    .executeTakeFirstOrThrow();
  const named = (ids: string[]) => JSON.stringify(ids.map((id) => ({ id, name: 'Readers' })));
  const id = crypto.randomUUID();
  await db
    .insertInto('broadcasts')
    .values({
      ...{ id, emailId, name: 'News', segments: named(segments), without: named(without) },
      ...{ again: false, way: 'background', startAt: inDays(3), userId, userName: 'Admin' },
      ...more,
    } as never)
    .execute();
  return { id, emailId: emailId as string };
}
async function planned(contact: string, from = admin): Promise<Json[]> {
  const response = await from(`/auth/api/contacts/${contact}/planned`);
  expect(response.status).toBe(200);
  return response.json();
}

test('a broadcast is planned for who is in one of its segments and in none that it leaves out', async () => {
  const [ada, left, other] = await Promise.all([person(), person(), person()]);
  const readers = await segment([ada, left]);
  const { id, emailId } = await plan([await segment([]), readers], {
    without: [await segment([left])],
  });
  const items = await planned(ada);
  expect(items).toMatchObject([
    {
      ...{ type: 'broadcast', id, email: { id: emailId, name: 'News' }, state: 'planned' },
      ...{ paused: false, hasStarted: false },
    },
  ]);
  expect(Math.round((Date.parse(sure(items[0]).at) - Date.now()) / day)).toBe(3);
  expect(await planned(left)).toEqual([]);
  expect(await planned(other)).toEqual([]);
});

test('who cannot get the email has no line', async () => {
  const people = await Promise.all([
    person({ unsubscribedAt: new Date() }),
    person({ blockedAt: new Date() }),
    person({ bouncedAt: new Date(), bouncedAddress: 'gone@example.com' }),
    person({ email: null, phone: '+31612345678' }),
  ]);
  await plan([await segment(people)]);
  for (const contact of people) {
    expect(await planned(contact)).toEqual([]);
  }
});

test('says when it is paused, and ends with the broadcast', async () => {
  const ada = await person();
  await plan([await segment([ada])]);
  const change = (set: object) => db.updateTable('broadcasts').set(set).execute();
  await change({ status: 'paused' });
  expect(await planned(ada)).toMatchObject([{ state: 'paused', paused: true, at: null }]);
  await change({ status: 'stopped', endedAt: new Date() });
  expect(await planned(ada)).toEqual([]);
});

test('after the start, only who still waits for the email has a line', async () => {
  const [ada, late] = await Promise.all([person(), person()]);
  const { id, emailId } = await plan([await segment([ada, late])], {
    ...{ status: 'sending', startedAt: new Date(), startAt: new Date() },
  });
  await db
    .insertInto('sentEmails')
    .values({
      ...{ contactId: ada, emailId, name: 'News', code: 'a'.repeat(32), broadcastId: id },
      source: JSON.stringify({ type: 'broadcast', id, userId: null }),
    } as never)
    .execute();
  expect(await planned(ada)).toMatchObject([{ state: 'planned', hasStarted: true }]);
  expect(await planned(late)).toEqual([]);
  await db.updateTable('sentEmails').set({ status: 'sent' }).execute();
  expect(await planned(ada)).toEqual([]);
});

test('only for who may see emails, and never with a segment on a sensitive field', async () => {
  const ada = await person();
  await plan([await segment([ada])]);
  const role = { 'contacts.view': 'all', 'campaigns.view': 'all' } as const;
  expect(await planned(ada, await vocator.logInWithRole(role))).toEqual([]);
  const reader = await vocator.logInWithRole({ 'contacts.view': 'all', 'emails.view': 'all' });
  expect(await planned(ada, reader)).toHaveLength(1);

  const field = { title: 'Diet', name: 'diet', type: 'text', sensitive: true };
  expect((await admin('/auth/api/contact-fields', { json: field })).ok).toBe(true);
  const rule = { on: 'contact:diet', is: 'is', value: 'no nuts' };
  await plan([await segment([ada], [rule])]);
  expect(await planned(ada)).toHaveLength(2);
  expect(await planned(ada, reader)).toHaveLength(1);
});

test('an app gets broadcasts when it may see emails', async () => {
  const ada = await person();
  const { id, emailId } = await plan([await segment([ada])]);
  const rights = ['contacts.view', 'campaigns.view'];
  const read = async (name: string, rights: string[]) => {
    const app = await makeTestApp({ db, publicUrl: vocator.publicUrl }, name, rights);
    return ((await app('GET', `/contacts/${ada}/planned`)).json as Json).data;
  };
  expect(await read('Desk', rights)).toEqual([]);
  expect(await read('Mail desk', [...rights, 'emails.view'])).toEqual([
    {
      ...{ type: 'broadcast', broadcast: { id, email: { id: emailId, name: 'News' } } },
      ...{ run: null, campaign: null, step: null, failingSince: null },
      ...{ status: 'planned', paused: false, at: expect.any(String) },
    },
  ]);
});
