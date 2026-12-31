import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { runBackground } from './background-commands.ts';
import { createBulkChanges, forgetBulkChanges, type ContactActions } from './bulk-changes.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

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
  for (const table of ['bulkChanges', 'contacts', 'segments', 'tags', 'activity'] as const) {
    await db.deleteFrom(table).execute();
  }
});

const address = '/auth/api/contacts';
const bulk = `${address}/bulk`;
const everyone = {};

async function answer(response: Response | Promise<Response>) {
  const { ok, status } = await response;
  const body = await (await response).json();
  if (!ok) {
    throw new Error(`${status} ${body.code}`);
  }
  return body;
}
const refusal = async (response: Promise<Response>) => {
  const { status } = await response;
  return [status, (await (await response).json()).code];
};
const idOf = async (send: Send) => (await answer(send('/auth/api/session'))).user.id as string;
const contact = async (name: string, json: object = {}): Promise<string> =>
  (
    await answer(
      admin(address, { json: { email: `${name}@example.com`, firstName: name, ...json } }),
    )
  ).id;
const read = async (id: string) => answer(admin(`${address}/${id}`));
const start = (target: object, change: object, send = admin) =>
  answer(send(bulk, { json: { target, change } }));
/** The newest line in the timeline. */
const newest = async (id: string) =>
  (await answer(admin(`${address}/${id}/events`))).events[0] as Record<string, Json>;

/** Many at once, without the time that a request for each takes. */
const many = async (count: number, ownerId: string | null = null) =>
  (
    await db
      .insertInto('contacts')
      .values(
        Array.from({ length: count }, (_, n) => ({ email: `person${n}@example.com`, ownerId })),
      )
      .returning('id')
      .execute()
  ).map(({ id }) => id);

test('adds and removes tags, and only says so to who is different now', async () => {
  const anna = await contact('Anna', { addTags: ['Old'] });
  const ben = await contact('Ben', { addTags: ['newsletter', 'Student'] });
  const cor = await contact('Cor');
  const change = { kind: 'tags', add: ['Newsletter', 'Student'], remove: ['old'] };
  const status = await start({ ids: [anna, ben] }, change);
  expect(status).toMatchObject({ total: 2, done: 2, changed: 1, ended: true, problem: null });
  expect((await read(anna)).tags).toEqual(['newsletter', 'Student']);
  expect((await read(ben)).tags).toEqual(['newsletter', 'Student']);
  expect((await read(cor)).tags).toEqual([]);
  expect(await newest(anna)).toMatchObject({
    ...{ kind: 'contact.changed', userName: 'Admin' },
    details: { addedTags: ['newsletter', 'Student'], removedTags: ['Old'], bulk: 2 },
  });
  expect((await newest(ben)).kind).toBe('contact.added');
});

test('a large change waits for the command, for everyone who matches the filter', async () => {
  const ids = await many(1201);
  const other = await contact('Other');
  const rules = {
    match: 'all',
    rules: [{ on: 'contact:email', is: 'starts', value: 'person' }],
  };
  const owner = await idOf(admin);
  const status = await start({ rules }, { kind: 'owner', ownerId: owner });
  expect(status).toMatchObject({ total: 1201, done: 0, ended: false, waiting: true });
  const { id } = status;
  const { log } = await run();
  expect(log).toEqual(['1201 of 1201 contacts changed']);
  expect(await answer(admin(`${bulk}/${id}`))).toMatchObject({
    ...{ done: 1201, changed: 1201, ended: true, waiting: false },
  });
  expect(await answer(admin(bulk))).toEqual([]);
  expect((await read(sure(ids.at(-1)))).ownerId).toBe(owner);
  expect((await read(other)).ownerId).toBeNull();
  expect((await newest(sure(ids[0]))).details).toMatchObject({
    owner: [null, 'Admin'],
    bulk: 1201,
  });
});

test('the search and the anonymous contacts decide who is in it', async () => {
  await contact('Anna');
  await contact('Ben');
  await db.insertInto('contacts').values({ firstName: 'Anna' }).execute();
  const count = async (target: object) =>
    (await answer(admin(`${bulk}/count`, { json: { target, kind: 'tags' } }))).total;
  expect(await count(everyone)).toBe(2);
  expect(await count({ query: 'anna' })).toBe(1);
  expect(await count({ query: 'anna', anonymous: true })).toBe(2);
  const json = { target: { query: 'nobody' }, change: { kind: 'owner', ownerId: null } };
  expect(await refusal(admin(bulk, { json }))).toEqual([404, 'no-contact']);
});

test('nobody changes or deletes more than their role allows', async () => {
  const role = {
    'contacts.view': 'all',
    'contacts.edit': 'own',
    'contacts.delete': 'own',
  } as const;
  const send = await vocator.logInWithRole(role);
  const [mine] = await many(1, await idOf(send));
  const theirs = await contact('Theirs');
  const target = { ids: [mine, theirs] };
  const { total } = await answer(send(`${bulk}/count`, { json: { target, kind: 'delete' } }));
  expect(total).toBe(1);
  const status = await start(target, { kind: 'tags', add: ['Mine'] }, send);
  expect(status).toMatchObject({ total: 1, changed: 1 });
  expect((await read(theirs)).tags).toEqual([]);
  await answer(send(`${bulk}/delete`, { json: { target, expected: 1 } }));
  expect((await db.selectFrom('contacts').select('id').execute()).map(({ id }) => id)).toEqual([
    theirs,
  ]);

  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const refused = [403, 'not-allowed'];
  const tags = { kind: 'tags', add: ['No'] };
  expect(await refusal(viewer(bulk, { json: { target: everyone, change: tags } }))).toEqual(
    refused,
  );
  const json = { target: everyone, expected: 1 };
  expect(await refusal(viewer(`${bulk}/delete`, { json }))).toEqual(refused);
  // Nobody sees what a colleague started.
  expect(await refusal(viewer(`${bulk}/${status.id}`))).toEqual([404, 'no-bulk-change']);
  expect(await refusal(viewer(`${bulk}/${status.id}/stop`, { json: {} }))).toEqual([
    404,
    'no-bulk-change',
  ]);
});

test('deleting asks for the password and the right number, and only leaves how many', async () => {
  const ids = await many(3);
  const change = { kind: 'delete' };
  expect(await refusal(admin(bulk, { json: { target: { ids }, change } }))).toEqual([
    403,
    'not-allowed',
  ]);
  const json = (expected: number) => ({ json: { target: everyone, expected } });
  expect(await refusal(admin(`${bulk}/delete`, json(2)))).toEqual([409, 'bulk-changed']);
  await db
    .updateTable('userSessions')
    .set({ confirmedAt: new Date(0) })
    .execute();
  expect(await refusal(admin(`${bulk}/delete`, json(3)))).toEqual([403, 'confirm-password']);
  await db.updateTable('userSessions').set({ confirmedAt: new Date() }).execute();

  const segment = await answer(admin('/auth/api/segments', { json: { name: 'All' } }));
  for (const contactId of ids.slice(0, 2)) {
    await answer(
      admin(`/auth/api/segments/${segment.id}/by-hand`, { json: { contactId, choice: 'in' } }),
    );
  }
  expect(await answer(admin(`${bulk}/delete`, json(3)))).toMatchObject({ changed: 3, ended: true });
  expect(await db.selectFrom('contacts').select('id').execute()).toEqual([]);
  const counts = ['people', 'withEmail'] as const;
  expect(await db.selectFrom('segments').select(counts).execute()).toEqual([
    { people: 0, withEmail: 0 },
  ]);
  const log = await db
    .selectFrom('activity')
    .select(['kind', 'userName', 'subjectName', 'details'])
    .where('kind', '=', 'contact.deleted')
    .execute();
  expect(log).toEqual([
    { kind: 'contact.deleted', userName: 'Admin', subjectName: null, details: { contacts: 3 } },
  ]);
});

/** A change that waits, as after a restart. */
async function waiting(change: object, ids: string[], userId: string | null) {
  const { id } = await db
    .insertInto('bulkChanges')
    .values({ userId, change: JSON.stringify(change) as never, total: ids.length })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('bulkChangeContacts')
    .values(ids.map((contactId) => ({ changeId: id, contactId })))
    .execute();
  return id;
}
/** The command `bulk-change:run`. Gives what it writes, and whether everything went well. */
async function run(actions?: ContactActions, signal = new AbortController().signal) {
  const log: string[] = [];
  const write = (line: string) => void log.push(line);
  const good = await runBackground('bulk-change:run', {
    ...{ db, signal, activityDays: 31, log: { log: write, error: write } },
    openApp: async () => ({ bulk: another(actions) }) as never,
  });
  return { log, good };
}
function another(actions: ContactActions = new Map()) {
  const allow = () => () => {};
  const confirmChanges = () => {};
  const timeZone = async () => 'UTC';
  return createBulkChanges({
    ...{ db, allow: allow as never, confirmChanges, rules: new Map(), timeZone, actions },
    ...{ checkFew: async () => {}, addToCampaign: async () => 0, country: async () => undefined },
  });
}
const statusOf = (id: string) =>
  db
    .selectFrom('bulkChanges')
    .select(['changed', 'problem', 'endedAt'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();

test('of two commands at the same time, one does the work and the other one stops', async () => {
  const ids = await many(1100);
  const id = await waiting({ kind: 'tags', add: ['Again'], remove: [] }, ids, await idOf(admin));
  const runs = await Promise.all([run(), run()]);
  expect(runs.map(({ log }) => log).toSorted()).toEqual([
    ['1100 of 1100 contacts changed'],
    ['bulk-change:run is busy already, so this one stops.'],
  ]);
  expect(await statusOf(id)).toMatchObject({ changed: 1100, problem: null });
  expect(await db.selectFrom('contactEvents').select('id').execute()).toHaveLength(1100);
  expect((await run()).log).toEqual(['There was nothing to change.']);
});

test('goes on where it was after an interruption, and a small change does not wait for a large one', async () => {
  const ids = await many(1100);
  const userId = await idOf(admin);
  const large = await waiting({ kind: 'tags', add: ['Large'], remove: [] }, ids, userId);
  const small = await waiting(
    { kind: 'tags', add: ['Small'], remove: [] },
    ids.slice(0, 2),
    userId,
  );
  const stop = new AbortController();
  const going = run(undefined, stop.signal);
  await vi.waitFor(async () => expect((await statusOf(small)).endedAt).not.toBeNull(), 10_000);
  stop.abort();
  await going;
  // The first part of the large one came before the small one.
  const before = (await statusOf(large)).changed;
  expect(before).toBeGreaterThanOrEqual(500);
  await run();
  expect(await statusOf(large)).toMatchObject({ changed: 1100, problem: null });
  const events = await db.selectFrom('contactEvents').select('id').execute();
  expect(events).toHaveLength(1102);
});

test('stops when someone wants that, and what is done stays', async () => {
  const ids = await many(3);
  const id = await waiting({ kind: 'delete' }, ids, await idOf(admin));
  expect(await answer(admin(bulk))).toMatchObject([{ id, kind: 'delete', total: 3, done: 0 }]);
  const status = await answer(admin(`${bulk}/${id}/stop`, { json: {} }));
  expect(status).toMatchObject({ ended: true, problem: 'stopped', changed: 0 });
  expect(await db.selectFrom('bulkChangeContacts').selectAll().execute()).toEqual([]);
  await run();
  expect(await db.selectFrom('contacts').select('id').execute()).toHaveLength(3);
});

test('stops when the colleague is gone or cannot sign in any more', async () => {
  const ids = await many(2);
  const gone = await waiting({ kind: 'delete' }, ids, null);
  const send = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.delete': 'all' });
  const off = await idOf(send);
  await db.updateTable('users').set({ active: false }).where('id', '=', off).execute();
  const blocked = await waiting({ kind: 'delete' }, ids, off);
  await run();
  for (const id of [gone, blocked]) {
    expect((await statusOf(id)).problem).toBe('stopped');
  }
  expect(await db.selectFrom('contacts').select('id').execute()).toHaveLength(2);
});

test('an error of a plugin undoes that part and stops the change', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const ids = await many(2);
  const breaks = async (transaction: typeof db) => {
    await transaction.updateTable('contacts').set({ phone: '1' }).execute();
    throw new Error('Broken');
  };
  const actions: ContactActions = new Map([['shop:break', { run: breaks }]]);
  const id = await waiting({ kind: 'plugin', action: 'shop:break' }, ids, await idOf(admin));
  const { log, good } = await run(actions);
  expect(good).toBe(false);
  expect(log).toEqual(['0 of 2 contacts changed, and then it failed']);
  expect((await statusOf(id)).problem).toBe('failed');
  quiet.mockRestore();
  const phones = await db.selectFrom('contacts').select('phone').execute();
  expect(phones).toEqual([{ phone: null }, { phone: null }]);
});

test('forgets a change a day after it ended', async () => {
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  const add = (endedAt: Date | null) =>
    db
      .insertInto('bulkChanges')
      .values({ change: { kind: 'delete' }, endedAt })
      .execute();
  for (const endedAt of [old, new Date(), null]) {
    await add(endedAt);
  }
  await forgetBulkChanges(db);
  expect(await db.selectFrom('bulkChanges').select('id').execute()).toHaveLength(2);
});

test('the timeline says it when an option is replaced, and when the owner is deleted', async () => {
  const options = ['a', 'b', 'c'].map((value) => ({ label: value.toUpperCase(), value }));
  const field = { name: 'kind', title: 'Kind', type: 'choice', options };
  const { id } = await answer(admin('/auth/api/contact-fields', { json: field }));
  const send = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const ownerId = await idOf(send);
  const anna = await contact('Anna', { ownerId, fields: { kind: 'a' } });
  const ben = await contact('Ben', { fields: { kind: 'b' } });
  const json = { options: options.slice(1), replace: { a: 'c' } };
  await answer(admin(`/auth/api/contact-fields/${id}`, { method: 'PATCH', json }));
  expect(await newest(anna)).toMatchObject({
    ...{ kind: 'contact.changed', userName: 'Admin' },
    details: { fields: { kind: ['a', 'c'] }, reason: 'option' },
  });
  expect((await newest(ben)).kind).toBe('contact.added');
  await answer(admin(`/auth/api/users/${ownerId}`, { method: 'DELETE' }));
  expect((await newest(anna)).details).toMatchObject({
    owner: ['Someone', null],
    reason: 'owner-deleted',
  });
});
