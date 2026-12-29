import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** Apps that may do more and more. */
let writer: App;
let reader: App;
let full: App;
let trusted: App;

type App = TestApp;
const makeApp = (name: string, permissions: string[]) =>
  makeTestApp({ db, publicUrl: vocator.publicUrl }, name, permissions);

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  writer = await makeApp('Website', ['contacts.edit']);
  reader = await makeApp('Report', ['contacts.view']);
  const most = ['contacts.view', 'contacts.edit', 'contacts.delete'];
  full = await makeApp('Webshop', most);
  trusted = await makeApp('Care', [...most, 'contacts.sensitive', 'segments.view']);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  for (const table of [
    'contacts',
    'contactFields',
    'tags',
    'activity',
    'duplicateRules',
  ] as const) {
    await db.deleteFrom(table).execute();
  }
});

const save = async (app: App, ...contacts: unknown[]) => {
  const { status, json } = await app('POST', '/contacts', { contacts });
  expect(status, JSON.stringify(json)).toBe(200);
  return json.results as Json[];
};
const add = async (contact: object, app = full) => {
  const [result] = await save(app, contact);
  expect(result).toMatchObject({ status: 'added' });
  return sure(result).id as string;
};
const get = async (id: string, app = full) => (await app('GET', `/contacts/${id}`)).json;
const timeline = async (id: string, app = full) =>
  (await app('GET', `/contacts/${id}/timeline`)).json.data as Json[];
const refusal = ({ status, json }: { status: number; json: Json }) => [status, json.code];
async function makeField(json: object) {
  const response = await admin('/auth/api/contact-fields', { json: { type: 'text', ...json } });
  expect(response.status).toBe(201);
}
const merge = async (one: string, other: string, main: object) => {
  const contacts = await Promise.all(
    [one, other].map(async (id) => {
      const { changedAt } = await (await admin(`/auth/api/contacts/${id}`)).json();
      return { id, changedAt };
    }),
  );
  const response = await admin('/auth/api/contacts/merge', {
    json: { contacts, main, fields: {} },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()).id as string;
};

test('adds, updates and refuses in one request, each on its own', async () => {
  const id = await add({ email: 'eva@example.com', firstName: 'Eva', phone: '0612345678' });
  const results = await save(
    full,
    { email: 'EVA@example.com', lastName: 'Jansen', phone: '' },
    { firstName: 'Nobody' },
    { email: 'not an address' },
    { email: 'sam@example.com', nickname: 'Sam' },
    { email: 'sam@example.com', fields: { age: 3 } },
    { id: crypto.randomUUID(), firstName: 'Gone' },
    { externalId: 'new-1' },
    { externalId: 'new-1', firstName: 'Twice' },
  );
  expect(results.map(({ status, problem, field }) => [status, problem, field])).toEqual([
    ['updated', undefined, undefined],
    ['refused', 'contact-not-known', undefined],
    ['refused', 'check-input', 'email'],
    ['refused', 'check-input', 'nickname'],
    ['refused', 'no-field', 'fields.age'],
    ['refused', 'no-contact', 'id'],
    ['added', undefined, undefined],
    ['updated', undefined, undefined],
  ]);
  expect(sure(results[1]).detail).toContain('external ID');
  expect(sure(results[7]).id).toBe(sure(results[6]).id);
  expect(await get(id)).toMatchObject({ firstName: 'Eva', lastName: 'Jansen', phone: null });
  expect(await db.selectFrom('contacts').select('id').execute()).toHaveLength(2);
});

test('takes 1 to 100 contacts', async () => {
  const many = (count: number) => ({
    contacts: Array.from({ length: count }, (_, n) => ({ externalId: `n${n}` })),
  });
  expect(refusal(await full('POST', '/contacts', many(0)))).toEqual([422, 'check-input']);
  expect(refusal(await full('POST', '/contacts', many(101)))).toEqual([422, 'check-input']);
  const { status, json } = await full('POST', '/contacts', many(100));
  expect([status, json.results.length]).toEqual([200, 100]);
});

test('the same request twice with one code adds nobody twice', async () => {
  const headers = { 'Idempotency-Key': crypto.randomUUID() };
  const body = { contacts: [{ email: 'once@example.com' }] };
  const first = await full('POST', '/contacts', body, headers);
  const second = await full('POST', '/contacts', body, headers);
  expect(first.json.results[0].status).toBe('added');
  expect(second).toEqual(first);
});

test('an app that may only edit learns nothing but the result and the ID', async () => {
  const [result] = await save(writer, { email: 'eva@example.com', firstName: 'Eva' });
  expect(result).toEqual({ status: 'added', id: expect.any(String) });
  const changed = await writer('PATCH', `/contacts/${sure(result).id}`, { lastName: 'Jansen' });
  expect(changed).toEqual({ status: 200, json: { id: sure(result).id } });
  for (const [method, path, body] of [
    ['GET', '/contacts'],
    ['GET', `/contacts/${sure(result).id}`],
    ['POST', '/contacts/find', { email: 'eva@example.com' }],
    ['GET', `/contacts/${sure(result).id}/timeline`],
    ['GET', `/contacts/${sure(result).id}/notes`],
    ['GET', `/contacts/${sure(result).id}/possible-duplicates`],
    ['GET', '/tags'],
    ['DELETE', `/contacts/${sure(result).id}`],
  ] as const) {
    expect(refusal(await writer(method, path, body)), path).toEqual([403, 'not-allowed']);
  }
  expect(refusal(await reader('POST', '/contacts', { contacts: [] }))).toEqual([
    403,
    'not-allowed',
  ]);
  expect(refusal(await reader('PATCH', `/contacts/${sure(result).id}`, {}))).toEqual([
    403,
    'not-allowed',
  ]);
});

test('sensitive fields have a name but no value, and only a trusted app can fill them in', async () => {
  await makeField({ name: 'health', title: 'Health', sensitive: true });
  await makeField({ name: 'city', title: 'City' });
  const given = { email: 'eva@example.com', fields: { health: 'secret', city: 'Utrecht' } };
  const [refused] = await save(full, given);
  expect(refused).toMatchObject({ status: 'refused', problem: 'not-allowed' });
  const id = await add(given, trusted);
  expect(await get(id)).toMatchObject({ fields: { city: 'Utrecht' }, hiddenFields: ['health'] });
  expect(await get(id, trusted)).toMatchObject({ fields: given.fields, hiddenFields: [] });
  const change = { fields: { health: 'other' } };
  expect(refusal(await full('PATCH', `/contacts/${id}`, change))).toEqual([403, 'not-allowed']);
  expect((await trusted('PATCH', `/contacts/${id}`, change)).status).toBe(200);
  // The timeline never has it, for no app.
  const [event] = await timeline(id, trusted);
  expect(sure(event).changes).toEqual([
    { field: 'fields.health', from: null, to: null, hidden: true },
  ]);
  const stored = await db.selectFrom('contactEvents').selectAll().execute();
  expect(JSON.stringify(stored)).not.toMatch(/secret|other"/);
});

test('a sensitive rule does not tell who may be the same person', async () => {
  await makeField({ name: 'number', title: 'Number', sensitive: true });
  const fields = [{ name: 'number', match: 'exact', emptyIsSame: false }];
  const rule = await admin('/auth/api/duplicates/rules', { json: { action: 'show', fields } });
  expect(rule.status, await rule.clone().text()).toBe(201);
  const one = await add({ externalId: 'a', fields: { number: '77' } }, trusted);
  const other = await add({ externalId: 'b', fields: { number: '77' } }, trusted);
  const list = async (app: App) =>
    (await app('GET', `/contacts/${one}/possible-duplicates`)).json.data.map(({ id }: Json) => id);
  expect(await list(trusted)).toEqual([other]);
  expect(await list(full)).toEqual([]);
  const [hidden] = await save(full, { id: one, firstName: 'Eva' });
  expect(sure(hidden).possibleDuplicates).toEqual([]);
  const [shown] = await save(trusted, { id: one, firstName: 'Eva' });
  expect(sure(shown).possibleDuplicates).toEqual([other]);
});

test('goes through all contacts in pages, and none is skipped or there twice', async () => {
  // All at the same moment, as after an import.
  await sql`
    insert into contacts (external_id, changed_at)
    select 'n' || n, '2027-01-01T10:00:00.123456Z' from generate_series(1, 205) n`.execute(db);
  await sql`insert into contacts (first_name) values ('Visitor')`.execute(db);
  const seen: string[] = [];
  const sizes: number[] = [];
  for (let next = '/contacts?changedSince=2027-01-01T11:00:00%2B01:00'; next;) {
    const { status, json } = await reader('GET', next);
    expect(status).toBe(200);
    sizes.push(json.data.length);
    seen.push(...json.data.map(({ externalId }: Json) => externalId));
    next = json.next;
  }
  expect(sizes).toEqual([100, 100, 5]);
  expect(new Set(seen).size).toBe(205);
  const later = await reader('GET', '/contacts?changedSince=2027-01-01T10:00:01Z');
  expect(later.json).toEqual({ data: [], next: null });
  expect(refusal(await reader('GET', '/contacts?after=nonsense'))).toEqual([422, 'check-input']);
  expect(refusal(await reader('GET', '/contacts?changedSince=today'))).toEqual([
    422,
    'check-input',
  ]);
});

test('only a real change counts as changed', async () => {
  const details = { email: 'eva@example.com', firstName: 'Eva', addTags: ['Customer'] };
  const id = await add(details);
  const { changedAt } = await get(id);
  await save(full, details);
  await full('PATCH', `/contacts/${id}`, { firstName: 'Eva', addTags: ['customer'] });
  expect((await get(id)).changedAt).toBe(changedAt);
  expect(await timeline(id)).toHaveLength(1);
  await full('PATCH', `/contacts/${id}`, { addTags: ['New'] });
  expect((await get(id)).changedAt > changedAt).toBe(true);
});

test('a new owner of nobody, and a replaced option, count as changed too', async () => {
  const options = [
    { label: 'A', value: 'a' },
    { label: 'B', value: 'b' },
  ];
  await makeField({ name: 'choice', title: 'Choice', type: 'choice', options });
  await vocator.logInWithRole({ 'contacts.view': 'all' });
  const owner = await db
    .selectFrom('users')
    .select(['id', 'name'])
    .orderBy('id', 'desc')
    .executeTakeFirstOrThrow();
  const id = await add({ email: 'eva@example.com', fields: { choice: 'a' } });
  const given = await full('PATCH', `/contacts/${id}`, { ownerId: owner.id });
  expect(given.status).toBe(200);
  const first = await get(id);
  expect(first.owner).toEqual(owner);
  expect((await admin(`/auth/api/users/${owner.id}`, { method: 'DELETE' })).status).toBe(200);
  const second = await get(id);
  expect(second.owner).toBeNull();
  expect(second.changedAt > first.changedAt).toBe(true);
  const { id: field } = await db.selectFrom('contactFields').select('id').executeTakeFirstOrThrow();
  const json = { options: options.slice(1), replace: { a: 'b' } };
  const replaced = await admin(`/auth/api/contact-fields/${field}`, { method: 'PATCH', json });
  expect(replaced.status, await replaced.clone().text()).toBe(200);
  const third = await get(id);
  expect(third.fields).toEqual({ choice: 'b' });
  expect(third.changedAt > second.changedAt).toBe(true);
});

test('finds a contact by one thing, without it being in the address', async () => {
  const id = await add({ email: 'eva@example.com', externalId: '10442' });
  const find = async (body: object) => full('POST', '/contacts/find', body);
  for (const body of [{ id }, { email: 'Eva@Example.com' }, { externalId: '10442' }]) {
    const { status, json } = await find(body);
    expect([status, json.data.map((one: Json) => one.id)]).toEqual([200, [id]]);
  }
  expect((await find({ email: 'nobody@example.com' })).json).toEqual({ data: [] });
  expect((await find({ externalId: 'nothing' })).json).toEqual({ data: [] });
  expect(refusal(await find({}))).toEqual([422, 'check-input']);
  expect(refusal(await find({ id, email: 'eva@example.com' }))).toEqual([422, 'check-input']);
});

test('an ID that was merged leads to who stayed, but never deletes them', async () => {
  const one = await add({ email: 'eva@example.com', externalId: 'old' });
  const other = await add({ email: 'eva@work.example', externalId: 'new' });
  const stays = await merge(one, other, { email: one, externalId: other });
  const gone = stays === one ? other : one;
  expect((await get(gone)).id).toBe(stays);
  expect((await full('POST', '/contacts/find', { externalId: 'old' })).json.data[0].id).toBe(stays);
  expect((await full('PATCH', `/contacts/${gone}`, { firstName: 'Eva' })).json.id).toBe(stays);
  expect(refusal(await full('DELETE', `/contacts/${gone}`))).toEqual([404, 'no-contact']);
  expect((await get(stays)).firstName).toBe('Eva');
});

test('a change says which field is not right', async () => {
  await makeField({ name: 'age', title: 'Age', type: 'number', most: 120 });
  const id = await add({ email: 'eva@example.com' });
  await add({ email: 'sam@example.com' });
  const change = (body: object) => full('PATCH', `/contacts/${id}`, body);
  const wrong = await change({ fields: { age: 300 } });
  expect(refusal(wrong)).toEqual([400, 'field-value']);
  expect(wrong.json).toMatchObject({
    type: 'https://docs.vocator.app/api/errors/#field-value',
    errors: [{ field: 'fields.age' }],
  });
  expect((await change({ fields: { size: 1 } })).json).toMatchObject({
    ...{ code: 'no-field', errors: [{ field: 'fields.size' }] },
  });
  expect(refusal(await change({ email: 'sam@example.com' }))).toEqual([409, 'contact-email-taken']);
  expect(refusal(await change({ email: null }))).toEqual([400, 'contact-not-known']);
  expect(refusal(await change({ email: 'nothing' }))).toEqual([422, 'check-input']);
  expect(refusal(await change({ nickname: 'E' }))).toEqual([422, 'check-input']);
  expect(refusal(await change({ ownerId: crypto.randomUUID() }))).toEqual([400, 'no-owner']);
  expect(refusal(await full('PATCH', `/contacts/${crypto.randomUUID()}`, {}))).toEqual([
    ...[404, 'no-contact'],
  ]);
  expect(await timeline(id)).toHaveLength(1);
});

test('the timeline names the app, also after it is deleted', async () => {
  const shop = await makeApp('Old shop', ['contacts.view', 'contacts.edit']);
  const id = await add({ email: 'eva@example.com' }, shop);
  await shop('PATCH', `/contacts/${id}`, { email: 'eva@new.example', addTags: ['Customer'] });
  await db.deleteFrom('apps').where('name', '=', 'Old shop').execute();
  const by = { type: 'app', name: 'Old shop' };
  expect(await timeline(id)).toMatchObject([
    {
      ...{ kind: 'contact.changed', by, addedTags: ['Customer'], removedTags: [] },
      changes: [{ field: 'email', from: 'eva@example.com', to: 'eva@new.example', hidden: false }],
    },
    { kind: 'contact.added', by, changes: [] },
  ]);
  const { events } = await (await admin(`/auth/api/contacts/${id}/events`)).json();
  expect(events[0]).toMatchObject({ userName: null, details: { app: { name: 'Old shop' } } });
});

test('segments are only in the timeline of an app that may see segments', async () => {
  const id = await add({ email: 'eva@example.com' });
  const details = { segmentId: crypto.randomUUID(), segment: 'Regulars', cause: 'rules' };
  await db
    .insertInto('contactEvents')
    .values({
      contactId: id,
      kind: 'segment.joined',
      details,
      note: null,
      userId: null,
      userName: null,
    })
    .execute();
  expect(await timeline(id)).toHaveLength(1);
  expect((await timeline(id, trusted))[0]).toMatchObject({
    ...{ by: null, segment: { id: details.segmentId, name: 'Regulars' } },
  });
});

test('website visits are not in the timeline of an app', async () => {
  const id = await add({ email: 'eva@example.com' });
  const details = { website: 'example.com', visit: crypto.randomUUID() };
  await db
    .insertInto('contactEvents')
    .values({ contactId: id, kind: 'visitor.visited', details })
    .execute();
  expect((await timeline(id, trusted)).map(({ kind }) => kind)).toEqual(['contact.added']);
});

test('an app with the permission reads the website visits of a contact', async () => {
  const id = await add({ email: 'eva@example.com' });
  const other = await add({ email: 'ben@example.com' });
  const path = `/contacts/${id}/visits`;
  expect(refusal(await trusted('GET', path))).toEqual([403, 'not-allowed']);
  const visitor = await makeApp('Shop', ['contacts.view', 'contacts.visits']);
  expect((await visitor('GET', path)).json).toEqual({ data: [], next: null });

  const at = (minute: number) => new Date(Date.UTC(2027, 0, 14, 9, minute));
  const visitOf = (contactId: string, minute: number) => ({
    ...{ contactId, website: 'example.com', startedAt: at(minute), lastViewAt: at(minute + 1) },
  });
  const { id: visitId } = await db
    .insertInto('websiteVisits')
    .values(visitOf(id, 50))
    .returning('id')
    .executeTakeFirstOrThrow();
  const page = { address: 'example.com/mugs', title: 'Mugs' };
  const utm = { campaign: 'spring' };
  await db
    .insertInto('websiteVisitPages')
    .values({ ...page, visitId, at: at(50), utm })
    .execute();
  const event = { kind: 'event', name: 'Added to cart', details: { mug: 'Blue' } } as const;
  await db
    .insertInto('websiteVisitEvents')
    .values({ ...event, visitId, address: page.address, at: at(51) })
    .execute();
  await db.insertInto('websiteVisits').values(visitOf(other, 55)).execute();
  expect((await visitor('GET', path)).json.data).toEqual([
    {
      ...{ id: visitId, website: 'example.com' },
      ...{ startedAt: at(50).toISOString(), lastViewAt: at(51).toISOString() },
      ...{ pages: [{ ...page, at: at(50).toISOString() }], pageCount: 1 },
      ...{ events: [{ ...event, at: at(51).toISOString() }], eventCount: 1 },
      ...{ source: null, utm, email: null, device: null },
    },
  ]);

  // The next page goes on where the last one stopped, also for visits that started together.
  await db
    .insertInto('websiteVisits')
    .values(Array.from({ length: 101 }, () => visitOf(id, 10)))
    .execute();
  const first = (await visitor('GET', path)).json;
  expect(first.data).toHaveLength(100);
  const { pathname, search } = new URL(first.next);
  const second = (await visitor('GET', `${pathname.replace('/api/v1', '')}${search}`)).json;
  expect(second).toMatchObject({ data: { length: 2 }, next: null });
  const ids = [...first.data, ...second.data].map((visit: Json) => visit.id);
  expect(new Set(ids).size).toBe(102);
  const gone = `/contacts/${crypto.randomUUID()}/visits`;
  expect(refusal(await visitor('GET', gone))).toEqual([404, 'no-contact']);
});

test('an app writes notes, and only changes its own', async () => {
  const id = await add({ email: 'eva@example.com' });
  const path = `/contacts/${id}/notes`;
  const made = await full('POST', path, { text: ' Called. ' });
  expect(made).toMatchObject({
    status: 201,
    json: { text: 'Called.', by: { type: 'app', name: 'Webshop' }, changedAt: null },
  });
  const own = `${path}/${made.json.id}`;
  const changed = await full('PATCH', own, { text: 'Called twice.' });
  expect(changed.json).toMatchObject({ text: 'Called twice.', changedAt: expect.any(String) });
  const response = await admin(`/auth/api/contacts/${id}/notes`, { json: { text: 'By a user' } });
  const others = `${path}/${(await response.json()).id}`;
  for (const [app, note] of [
    [full, others],
    [trusted, own],
  ] as const) {
    expect(refusal(await app('PATCH', note, { text: 'No' }))).toEqual([404, 'no-note']);
    expect(refusal(await app('DELETE', note))).toEqual([404, 'no-note']);
  }
  const list = async () => (await reader('GET', path)).json.data.map(({ text }: Json) => text);
  expect(await list()).toEqual(['By a user', 'Called twice.']);
  expect((await full('DELETE', own)).status).toBe(204);
  expect(await list()).toEqual(['By a user']);
  expect(refusal(await full('POST', path, { text: '  ' }))).toEqual([422, 'check-input']);
  const nobody = `/contacts/${crypto.randomUUID()}/notes`;
  expect(refusal(await full('POST', nobody, { text: 'Hi' }))).toEqual([404, 'no-contact']);
  expect(refusal(await full('GET', nobody))).toEqual([404, 'no-contact']);
});

test('deletes one contact, and the activity log says which app did it', async () => {
  const id = await add({ email: 'eva@example.com' });
  expect((await full('DELETE', `/contacts/${id}`)).status).toBe(204);
  expect(refusal(await full('GET', `/contacts/${id}`))).toEqual([404, 'no-contact']);
  expect(await db.selectFrom('activity').selectAll().execute()).toMatchObject([
    {
      ...{ kind: 'contact.deleted', userName: null, subjectName: null },
      details: { contacts: 1, app: 'Webshop' },
    },
  ]);
});

test('lists the tags that contacts have', async () => {
  await add({ email: 'eva@example.com', addTags: ['newsletter', 'Customer'] });
  await sql`insert into tags (name) values ('Unused')`.execute(db);
  expect((await reader('GET', '/tags')).json).toEqual({
    data: ['Customer', 'newsletter'].map((name) => ({ id: expect.any(String), name })),
    next: null,
  });
});

test('the description has the contact fields of this Vocator', async () => {
  const options = [{ label: 'Red', value: 'red' }];
  await makeField({ name: 'color', title: 'Color', type: 'choice', options });
  const { json } = await reader('GET', '/openapi.json');
  expect(json.components.schemas.ContactFields.properties).toEqual({
    color: { type: ['string', 'null'], title: 'Color', enum: ['red', null] },
  });
  const ref = { $ref: '#/components/schemas/ContactFields' };
  const { post } = json.paths['/contacts'];
  const { schema } = post.requestBody.content['application/json'];
  expect(schema.properties.contacts.items.properties.fields).toMatchObject(ref);
  expect(JSON.stringify(json)).not.toContain('x-contact-fields');
  // A search changes nothing, so it has no code against doing it twice.
  expect(json.paths['/contacts/find'].post.parameters).toEqual([]);
  expect(Object.keys(json.paths['/contacts/find'].post.responses)).toContain('200');
});
