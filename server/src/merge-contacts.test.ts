import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { NewContactDetails } from '@vocator/plugin-kit/server';

import { contactWasActive } from './contacts.ts';
import { saveContact } from './save-contact.ts';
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
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('segments').execute();
  await db.deleteFrom('contactFields').where('name', '<>', 'city').execute();
});

const contacts = '/auth/api/contacts';
const refusal = async (response: Response) => [response.status, (await response.json()).code];
const idOf = async (send: Send) => (await (await send('/auth/api/session')).json()).user.id;
const save = (details: NewContactDetails) =>
  saveContact(db, details, { fieldTypes: new Map(), ways: new Map() });

async function made(json: object): Promise<string> {
  const response = await admin(contacts, { json });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()).id;
}

async function read(id: string, send = admin) {
  const response = await send(`${contacts}/${id}`);
  expect(response.status).toBe(200);
  return response.json();
}

const change = (id: string, json: object) => admin(`${contacts}/${id}`, { method: 'PATCH', json });

/** As the screen does it, with the contacts as they are now. */
async function merge(one: string, other: string, json: object = {}, send = admin) {
  const seen = await db
    .selectFrom('contacts')
    .select(['id', 'changedAt'])
    .where('id', 'in', [one, other])
    .execute();
  return send(`${contacts}/merge`, { json: { contacts: seen, ...json } });
}

async function merged(one: string, other: string, json: object = {}): Promise<string> {
  const response = await merge(one, other, json);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()).id;
}

async function makeField(json: object) {
  const response = await admin('/auth/api/contact-fields', { json: { type: 'text', ...json } });
  expect(response.status).toBe(201);
  return (await response.json()).id as string;
}

const eventsOf = async (id: string) =>
  (await (await admin(`${contacts}/${id}/events`)).json()).events as Json[];

test('two contacts become one with the chosen values, and what only one has comes along', async () => {
  const one = await made({
    ...{ email: 'ada@example.com', firstName: 'Ada', phone: '1', fields: { city: 'Delft' } },
    addTags: ['Student', 'VIP'],
  });
  const other = await made({
    ...{ email: 'ada@work.example', firstName: 'Ada', lastName: 'Bos', phone: '2' },
    ...{ fields: { city: 'Leiden' }, addTags: ['vip', 'Teacher'] },
  });
  const id = await merged(one, other, {
    main: { email: one, phone: other },
    fields: { city: other },
  });
  expect(id).toBe(one);
  expect(await read(id)).toMatchObject({
    ...{ email: 'ada@example.com', firstName: 'Ada', lastName: 'Bos', phone: '2' },
    ...{ fields: { city: 'Leiden' }, tags: ['Student', 'Teacher', 'VIP'] },
  });
  expect(await db.selectFrom('contacts').select('id').execute()).toEqual([{ id }]);
});

test('an anonymous contact becomes part of a normal one, and never the other way around', async () => {
  const insert = async (firstName: string) =>
    (
      await db
        .insertInto('contacts')
        .values({ firstName, phone: '5' })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
  const [one, two] = [await insert('Robin'), await insert('Sam')];
  // It is newer, and has nothing but an external ID.
  const tom = await made({ externalId: '7', firstName: 'Tom' });
  const main = { firstName: one };
  expect(await refusal(await merge(one, two, { main }))).toEqual([400, 'contact-not-known']);
  expect(await merged(one, tom, { main })).toBe(tom);
  expect(await read(tom)).toMatchObject({ firstName: 'Robin', phone: '5', externalId: '7' });
  expect((await eventsOf(tom))[0]).toMatchObject({
    ...{ kind: 'contact.merged', details: { merged: 'Robin', wasAnonymous: true } },
  });
});

test('nothing gets lost without a choice', async () => {
  const one = await made({ email: 'ada@example.com', fields: { city: 'Delft' } });
  const other = await made({ email: 'ada@work.example', fields: { city: 'Leiden' } });
  const third = await made({ email: 'third@example.com' });
  const main = { email: one };
  expect(await refusal(await merge(one, other))).toEqual([400, 'merge-choice']);
  expect(await refusal(await merge(one, other, { main }))).toEqual([400, 'merge-choice']);
  const fields = { city: third };
  expect(await refusal(await merge(one, other, { main, fields }))).toEqual([404, 'no-contact']);
  expect((await merge(one, one, { main })).status).toBe(400);
  expect(await db.selectFrom('contacts').select('id').execute()).toHaveLength(3);
});

test('someone who chose from old values has to look again', async () => {
  const one = await made({ email: 'ada@example.com', phone: '1' });
  const other = await made({ externalId: '7' });
  const seen = await Promise.all([one, other].map((id) => read(id)));
  const json = { contacts: seen.map(({ id, changedAt }) => ({ id, changedAt })) };
  await change(one, { phone: '2' });
  expect(await refusal(await admin(`${contacts}/merge`, { json }))).toEqual([409, 'merge-changed']);
});

test('the timelines and notes come together, and show what did not stay', async () => {
  await makeField({ name: 'health', title: 'Health', sensitive: true });
  const ownerId = await idOf(admin);
  const one = await made({
    email: 'ada@example.com',
    fields: { city: 'Delft', health: 'secret one' },
  });
  const other = await made({
    ...{ email: 'ada@work.example', ownerId, externalId: '7', addTags: ['Teacher'] },
    fields: { city: 'Leiden', health: 'secret two' },
  });
  for (const id of [one, other]) {
    await admin(`${contacts}/${id}/notes`, { json: { text: `Note of ${id}` } });
  }
  const id = await merged(one, other, {
    main: { email: one },
    fields: { city: other, health: one },
  });
  const events = await eventsOf(id);
  expect(events.map(({ kind }) => kind).toSorted()).toEqual([
    ...['contact.added', 'contact.added', 'contact.merged', 'note', 'note'],
  ]);
  expect(events.find(({ kind }) => kind === 'contact.merged')).toMatchObject({
    userName: 'Admin',
    details: {
      merged: 'ada@work.example',
      // What the contact that stays got from the other one.
      main: { externalId: [null, '7'] },
      owner: [null, 'Admin'],
      ...{ fields: { city: ['Delft', 'Leiden'] }, addedTags: ['Teacher'] },
      notKept: { main: { email: 'ada@work.example' }, fields: { health: null } },
    },
  });
  const stored = await db.selectFrom('contactEvents').selectAll().execute();
  expect(JSON.stringify(stored)).not.toContain('secret');
});

test('a value that did not stay is hidden and erased like all others', async () => {
  const field = await makeField({ name: 'shoe', title: 'Shoe size' });
  const one = await made({ email: 'one@example.com', fields: { shoe: 'size 38' } });
  const two = await made({ email: 'two@example.com', fields: { shoe: 'size 40' } });
  await merged(one, two, { main: { email: one }, fields: { shoe: one } });
  const merging = async () => (await eventsOf(one)).find(({ kind }) => kind === 'contact.merged');
  expect((await merging()).details.notKept.fields).toEqual({ shoe: 'size 40' });
  const path = `/auth/api/contact-fields/${field}`;
  const json = { title: 'Shoe size', sensitive: true };
  expect((await admin(path, { method: 'PATCH', json })).status).toBe(200);
  expect((await merging()).details.notKept.fields).toEqual({ shoe: null });
  const stored = await db.selectFrom('contactEvents').selectAll().execute();
  expect(JSON.stringify(stored)).not.toContain('size 40');
});

test('the old id leads to the contact, also after merging again', async () => {
  const one = await made({ email: 'one@example.com' });
  const two = await made({ email: 'two@example.com' });
  const three = await made({ email: 'three@example.com' });
  expect(await merged(one, two, { main: { email: two } })).toBe(two);
  expect(await merged(two, three, { main: { email: three } })).toBe(three);
  for (const old of [one, two]) {
    expect(await read(old)).toMatchObject({ id: three, email: 'three@example.com' });
    expect((await eventsOf(old)).length).toBe(5);
  }
  expect((await change(one, { firstName: 'Ada' })).status).toBe(200);
  const note = await admin(`${contacts}/${one}/notes`, { json: { text: 'Hi' } });
  expect(note.status).toBe(201);
  const path = `${contacts}/${two}/notes/${(await note.json()).id}`;
  expect((await admin(path, { method: 'DELETE' })).status).toBe(200);
  await contactWasActive(db, one);
  expect(await read(three)).toMatchObject({ firstName: 'Ada', activeAt: expect.any(String) });

  // Someone with an old page open does not delete more than they see there.
  const remove = { method: 'DELETE' };
  expect((await admin(`${contacts}/${one}`, remove)).status).toBe(404);
  expect((await admin(`${contacts}/${three}`, remove)).status).toBe(200);
  expect(await db.selectFrom('mergedContacts').selectAll().execute()).toEqual([]);
  expect((await admin(`${contacts}/${one}`)).status).toBe(404);
});

test('an old external ID still means the contact, and an old email address does not', async () => {
  const one = await made({ email: 'ada@example.com', externalId: '1' });
  const two = await made({ email: 'ada@work.example', externalId: '2' });
  const id = await merged(one, two, { main: { email: one, externalId: two } });
  expect(await save({ externalId: '1', firstName: 'Ada' })).toMatchObject({
    status: 'updated',
    id,
  });
  expect(await read(id)).toMatchObject({ externalId: '2', firstName: 'Ada' });
  expect(await save({ externalId: '2', lastName: 'Bos' })).toMatchObject({ status: 'updated', id });

  // Nobody else can get it.
  const json = { externalId: '1' };
  expect(await refusal(await admin(contacts, { json }))).toEqual([409, 'external-id-taken']);
  const third = await made({ email: 'third@example.com' });
  expect(await refusal(await change(third, json))).toEqual([409, 'external-id-taken']);

  expect(await save({ email: 'ada@work.example' })).toMatchObject({ status: 'added' });

  // After merging again, all of the old ones count.
  const last = await merged(id, third, { main: { email: third } });
  expect(await save({ externalId: '1' })).toMatchObject({ status: 'updated', id: last });
  await admin(`${contacts}/${last}`, { method: 'DELETE' });
  expect(await save({ externalId: '1' })).toMatchObject({ status: 'added' });
});

test('a contact can get its own old external ID back', async () => {
  const one = await made({ externalId: '1' });
  const two = await made({ externalId: '2' });
  const id = await merged(one, two, { main: { externalId: two } });
  expect((await change(id, { externalId: '1' })).status).toBe(200);
  expect(await save({ externalId: '1' })).toMatchObject({ status: 'updated', id });
});

test('contacts with the same shared email address can be merged', async () => {
  const one = await made({ email: 'family@example.com', externalId: '1' });
  const two = await made({ email: 'family@example.com', externalId: '2' });
  // It is not clear who this is, so Vocator adds one that shares the address without an external ID.
  const { id: unclear } = await save({ email: 'family@example.com', firstName: 'Ada' });
  expect(await merged(one, sure(unclear))).toBe(one);
  expect(await read(one)).toMatchObject({ firstName: 'Ada', externalId: '1' });
  expect(await merged(one, two, { main: { externalId: one } })).toBe(one);
});

test('the one whose address stays may still share it', async () => {
  const old = await made({ email: 'ada@example.com' });
  await made({ email: 'family@example.com', externalId: '1' });
  await made({ email: 'family@example.com', externalId: '2' });
  const { id: unclear } = await save({ email: 'family@example.com' });
  expect(await merged(old, sure(unclear), { main: { email: unclear } })).toBe(unclear);
});

test('it was added when the first one was, and was active when the last one was', async () => {
  const one = await made({ email: 'one@example.com' });
  const two = await made({ email: 'two@example.com' });
  const [early, late] = [new Date('2020-01-01'), new Date('2021-01-01')];
  await db.updateTable('contacts').set({ createdAt: early }).where('id', '=', one).execute();
  await contactWasActive(db, one, late);
  await contactWasActive(db, two, early);
  const id = await merged(one, two, { main: { email: two } });
  expect(id).toBe(two);
  expect(await read(id)).toMatchObject({
    ...{ createdAt: early.toISOString(), activeAt: late.toISOString() },
  });
});

test('the pair leaves the possible duplicates, and who is different stays different', async () => {
  const phone = '+31 6 5550 1234';
  const one = await made({ email: 'one@example.com', phone });
  const two = await made({ email: 'two@example.com', phone });
  const three = await made({ email: 'three@example.com', phone });
  const search = async () =>
    (await (await admin('/auth/api/duplicates/search', { json: {} })).json()).pairs;
  expect(await search()).toHaveLength(3);
  expect((await search())[0].contacts[0]).toMatchObject({ mayEdit: true, mayDelete: true });
  await admin('/auth/api/duplicates/different', {
    ...{ method: 'PUT', json: { ids: [two, three], different: true } },
  });
  await merged(one, two, { main: { email: one } });
  expect(await search()).toEqual([]);
});

test('someone needs to be allowed to edit and delete both', async () => {
  const all = { 'contacts.view': 'all', 'contacts.edit': 'all' } as const;
  const editor = await vocator.logInWithRole(all);
  const own = await vocator.logInWithRole({ ...all, 'contacts.delete': 'own' });
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const one = await made({ email: 'one@example.com', ownerId: await idOf(own) });
  const two = await made({ externalId: '2' });
  expect(await refusal(await merge(one, two, {}, editor))).toEqual([404, 'no-contact']);
  expect(await refusal(await merge(one, two, {}, own))).toEqual([404, 'no-contact']);
  expect((await merge(one, two, {}, viewer)).status).toBe(403);
  await change(two, { ownerId: await idOf(own) });
  expect((await merge(one, two, {}, own)).status).toBe(200);
});

test('without seeing sensitive fields, someone cannot lose one of two values', async () => {
  await makeField({ name: 'health', title: 'Health', sensitive: true });
  const all = { 'contacts.view': 'all', 'contacts.edit': 'all', 'contacts.delete': 'all' } as const;
  const send = await vocator.logInWithRole(all);
  const one = await made({ email: 'one@example.com', fields: { health: 'a' } });
  const two = await made({ externalId: '2', fields: { health: 'b' } });
  expect(await refusal(await merge(one, two, {}, send))).toEqual([403, 'merge-sensitive']);
  const fields = { health: one };
  expect((await merge(one, two, { fields }, send)).status).toBe(403);
  await change(two, { fields: { health: null } });
  expect((await merge(one, two, {}, send)).status).toBe(200);
  expect((await read(one)).fields).toEqual({ health: 'a' });
});

test('the values of a deleted field come along for when it comes back', async () => {
  const field = await makeField({ name: 'course', title: 'Course' });
  const one = await made({ email: 'one@example.com' });
  const two = await made({ externalId: '2', fields: { course: 'Ceramics' } });
  const path = `/auth/api/contact-fields/${field}`;
  await admin(path, { method: 'DELETE' });
  await merged(one, two);
  await admin(`${path}/restore`, { method: 'POST' });
  expect((await read(one)).fields).toEqual({ course: 'Ceramics' });
});

test('the activity log says who merged, and nothing about the contacts', async () => {
  const one = await made({ email: 'one@example.com' });
  const two = await made({ externalId: '2' });
  await merged(one, two);
  const { entries } = await (await admin('/auth/api/activity?kind=contact.merged')).json();
  expect(entries[0]).toMatchObject({ kind: 'contact.merged', userName: 'Admin', details: {} });
  expect(JSON.stringify(entries[0])).not.toMatch(/one@example|"2"/);
});

test('two people who merge the same contacts at the same time do it once', async () => {
  const one = await made({ email: 'one@example.com' });
  const two = await made({ externalId: '2' });
  const answers = await Promise.all([merge(one, two), merge(two, one)]);
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 404]);
});

const segments = '/auth/api/segments';
const addSegment = async (name: string, rules: object[] = []) => {
  const response = await admin(segments, { json: { name, rules: { match: 'all', rules } } });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()).id as string;
};
const byHand = async (segment: string, contactId: string, choice: 'in' | 'out') =>
  expect(
    (await admin(`${segments}/${segment}/by-hand`, { json: { contactId, choice } })).status,
  ).toBe(200);
const membersOf = async (segmentId: string) =>
  (
    await db
      .selectFrom('segmentMembers')
      .select('contactId')
      .where('segmentId', '=', segmentId)
      .execute()
  ).map(({ contactId }) => contactId);
const choicesOf = (segmentId: string) =>
  db
    .selectFrom('segmentChoices')
    .select(['contactId', 'included'])
    .where('segmentId', '=', segmentId)
    .execute();
const peopleOf = async (id: string) =>
  (await db.selectFrom('segments').select('people').where('id', '=', id).executeTakeFirstOrThrow())
    .people;

/** What the merge itself said about segments, so not what happened before it. */
const movesOf = async (id: string) =>
  (await eventsOf(id))
    .filter(({ details }) => details.cause === 'merge')
    .map(({ kind, details, userName }) => [kind, details.segment, Boolean(userName)]);

test('who someone added or removed by hand stays that way for the contact that stays', async () => {
  const one = await made({ email: 'ada@example.com', phone: '1' });
  const other = await made({ externalId: '7' });
  const [added, removed, both] = [
    await addSegment('Added'),
    await addSegment('Removed'),
    await addSegment('Both added'),
  ];
  await byHand(added, other, 'in');
  await byHand(removed, other, 'out');
  await byHand(both, one, 'in');
  await byHand(both, other, 'in');
  expect(await peopleOf(both)).toBe(2);
  expect(await merged(one, other)).toBe(one);
  expect(await choicesOf(added)).toEqual([{ contactId: one, included: true }]);
  expect(await choicesOf(removed)).toEqual([{ contactId: one, included: false }]);
  expect(await choicesOf(both)).toEqual([{ contactId: one, included: true }]);
  expect(await Promise.all([added, removed, both].map(membersOf))).toEqual([[one], [], [one]]);
  expect(await Promise.all([added, removed, both].map(peopleOf))).toEqual([1, 0, 1]);
  expect(await movesOf(one)).toEqual([['segment.joined', 'Added', true]]);
});

test('removed by hand counts more than added, whichever contact stays', async () => {
  const one = await made({ email: 'ada@example.com' });
  const other = await made({ externalId: '7' });
  const [first, second] = [await addSegment('First'), await addSegment('Second')];
  await byHand(first, one, 'in');
  await byHand(first, other, 'out');
  await byHand(second, one, 'out');
  await byHand(second, other, 'in');
  expect(await merged(one, other)).toBe(one);
  for (const id of [first, second]) {
    expect(await choicesOf(id)).toEqual([{ contactId: one, included: false }]);
    expect(await membersOf(id)).toEqual([]);
    expect(await peopleOf(id)).toBe(0);
  }
  expect((await movesOf(one)).sort()).toEqual([
    ['segment.left', 'First', true],
    ['segment.left', 'Second', true],
  ]);
});

test('without a choice by hand, the contact is in the segments of both until the next update', async () => {
  const one = await made({ email: 'ada@example.com' });
  const other = await made({ externalId: '7', fields: { city: 'Delft' } });
  const id = await addSegment('Delft', [{ on: 'contact:city', is: 'is', value: 'Delft' }]);
  await db.insertInto('segmentMembers').values({ segmentId: id, contactId: other }).execute();
  await db.updateTable('segments').set({ people: 1 }).where('id', '=', id).execute();
  expect(await merged(one, other)).toBe(one);
  expect(await membersOf(id)).toEqual([one]);
  expect(await choicesOf(id)).toEqual([]);
  expect(await peopleOf(id)).toBe(1);
  expect(await movesOf(one)).toEqual([['segment.joined', 'Delft', true]]);
});

test('someone who wants no email from one of the two gets none for both', async () => {
  const one = await made({ email: 'quiet@example.com' });
  const other = await made({ email: 'quiet2@example.com' });
  const stop = (id: string, way: string, reason: string) =>
    admin(`${contacts}/${id}/contactable`, { json: { way, reason } });
  expect((await stop(one, 'blocked', 'Legal case')).status).toBe(200);
  expect((await stop(other, 'unsubscribed', 'Too many')).status).toBe(200);
  const id = await merged(one, other, { main: { email: other } });
  expect(await read(id)).toMatchObject({
    ...{ unsubscribedAt: expect.any(String), unsubscribedReason: 'Too many' },
    ...{ blockedAt: expect.any(String), blockedReason: 'Legal case' },
  });
});

test('an address that does not work only counts when it stays', async () => {
  const bounced = async (email: string) => {
    const id = await made({ email });
    const at = new Date();
    await db
      .updateTable('contacts')
      .set({ unsubscribedAt: at, unsubscribedCause: 'bounce' })
      .set({ bouncedAt: at, bouncedAddress: email, bouncedReason: 'no-mailbox' })
      .where('id', '=', id)
      .execute();
    return id;
  };
  const works = { unsubscribedAt: null, unsubscribedCause: null, bouncedAt: null };
  const both = async () =>
    [await made({ email: 'works@example.com' }), await bounced('gone@example.com')] as const;
  const [one, other] = await both();
  const id = await merged(one, other, { main: { email: one } });
  expect(await read(id)).toMatchObject(works);
  await admin(`${contacts}/${id}`, { method: 'DELETE' });
  const [third, fourth] = await both();
  expect(await read(await merged(third, fourth, { main: { email: fourth } }))).toMatchObject({
    ...{ unsubscribedCause: 'bounce', bouncedReason: 'no-mailbox', email: 'gone@example.com' },
  });
  const [fifth, sixth] = [
    await bounced('gone5@example.com'),
    await made({ email: 'new5@example.com' }),
  ];
  expect(await read(await merged(fifth, sixth, { main: { email: sixth } }))).toMatchObject(works);
});
