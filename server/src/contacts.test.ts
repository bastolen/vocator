import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { contactWasActive } from './contacts.ts';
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
  await db.deleteFrom('activity').execute();
});

const address = '/auth/api/contacts';
const add = (json: object, send = admin) => send(address, { json });
const change = (id: string, json: object, send = admin) =>
  send(`${address}/${id}`, { method: 'PATCH', json });
const remove = (id: string, send = admin) => send(`${address}/${id}`, { method: 'DELETE' });
const read = async (id: string, send = admin) => (await send(`${address}/${id}`)).json();

async function made(json: object, send = admin): Promise<string> {
  const response = await add(json, send);
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

async function search(json: object = {}, send = admin) {
  const { contacts, total } = await (await send(`${address}/search`, { json })).json();
  return { total, who: contacts.map((contact: Json) => contact.firstName ?? contact.email) };
}

async function refusal(response: Response) {
  return [response.status, (await response.json()).code];
}

const idOf = async (send: Send) => (await (await send('/auth/api/session')).json()).user.id;

test('a contact has only what someone filled in', async () => {
  const id = await made({ email: ' Anna@Example.com ', firstName: ' Anna ', lastName: '  ' });
  expect(await read(id)).toMatchObject({
    ...{ email: 'anna@example.com', firstName: 'Anna', lastName: null, phone: null },
    ...{ externalId: null, owner: null, tags: [], createdBy: 'Admin' },
    ...{ mayEdit: true, mayDelete: true },
  });
});

test('a change leaves the rest as it is, and nothing empties a field', async () => {
  const id = await made({ email: 'anna@example.com', firstName: 'Anna', phone: '0' });
  await change(id, { firstName: '' });
  expect(await read(id)).toMatchObject({ firstName: null, phone: '0', email: 'anna@example.com' });
  await change(id, { phone: null });
  expect(await read(id)).toMatchObject({ phone: null });
});

test('a contact needs an email address or an external ID', async () => {
  const refused = [400, 'contact-not-known'];
  expect(await refusal(await add({ firstName: 'Anna' }))).toEqual(refused);
  const id = await made({ email: 'anna@example.com', externalId: '7' });
  expect((await change(id, { email: '' })).status).toBe(200);
  expect(await refusal(await change(id, { externalId: '' }))).toEqual(refused);
  expect(await read(id)).toMatchObject({ externalId: '7' });
});

test.each([
  { email: 'no address' },
  { email: 'anna@example.com', phone: 'none' },
  { email: 'anna@example.com', firstName: 'a'.repeat(201) },
  { email: 'anna@example.com', addTags: [' '] },
])('refuses %j', async (json) => {
  expect(await refusal(await add(json))).toEqual([400, 'check-input']);
});

test('sharing an email address needs an external ID for each', async () => {
  const taken = [409, 'contact-email-taken'];
  const email = 'family@example.com';
  const anna = await made({ email, externalId: '10482' });
  const tom = await made({ email, externalId: '10483' });
  expect(await refusal(await add({ email }))).toEqual(taken);
  expect(await refusal(await add({ email, externalId: '10482' }))).toEqual([
    409,
    'external-id-taken',
  ]);
  expect(await refusal(await change(tom, { externalId: null }))).toEqual(taken);
  await remove(anna);
  expect((await change(tom, { externalId: null })).status).toBe(200);
  expect(await refusal(await add({ email: 'FAMILY@example.com' }))).toEqual(taken);
  expect(await refusal(await add({ email, externalId: '1' }))).toEqual(taken);
});

test('two people who add the same person at the same time make one contact', async () => {
  const answers = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      add({ email: 'anna@example.com', ...(index % 2 && { externalId: `${index}` }) }),
    ),
  );
  const contacts = await db.selectFrom('contacts').select('externalId').execute();
  expect(contacts).toHaveLength(answers.filter(({ ok }) => ok).length);
  // Either one without an external ID, or only ones that have one.
  expect(contacts.length === 1 || contacts.every(({ externalId }) => externalId)).toBe(true);
});

test('search does not look at accents, however a letter is written', async () => {
  await made({ firstName: 'Jos\u00e9', lastName: '\u0141ukasz', externalId: '1' });
  await made({ firstName: 'Zoe\u0308', lastName: 'Gro\u00df', externalId: '2' });
  const field = { name: 'street', title: 'Street', type: 'text', searchable: true };
  expect((await admin('/auth/api/contact-fields', { json: field })).status).toBe(201);
  await made({ externalId: '3', firstName: 'Third', fields: { street: 'Caf\u00e9laan' } });
  const found = async (query: string) => (await search({ query })).who;
  for (const query of ['jose', 'JOS\u00c9', 'jose\u0301', 'lukasz jos']) {
    expect(await found(query)).toEqual(['Jos\u00e9']);
  }
  for (const query of ['zoe', 'zo\u00eb', 'gross']) {
    expect(await found(query)).toEqual(['Zoe\u0308']);
  }
  expect(await found('cafelaan')).toEqual(['Third']);
});

test('search finds a part of every main field, with the words in any order', async () => {
  await made({ firstName: 'Sanne', lastName: 'de Wit', email: 'sanne@wit.example' });
  await made({ firstName: 'Omar', phone: '+31 6 5550 0142', externalId: 'KL-77_a' });
  await made({ firstName: 'Zoë', email: 'z@example.com' });
  const found = async (query: string) => (await search({ query })).who;
  expect(await found('wit san')).toEqual(['Sanne']);
  expect(await found('WIT.EXAMPLE')).toEqual(['Sanne']);
  expect(await found('555001')).toEqual(['Omar']);
  expect(await found('6-5550 01')).toEqual(['Omar']);
  expect(await found('kl-77_')).toEqual(['Omar']);
  expect(await found('ZOË')).toEqual(['Zoë']);
  // These mean something to PostgreSQL.
  expect(await found('%')).toEqual([]);
  expect(await found('k_-')).toEqual([]);
  expect(await found("'; drop table contacts; --")).toEqual([]);
});

test('the list has pages, and sorts by name or by when someone was added', async () => {
  for (const firstName of ['bram', 'Anna', 'Cor']) {
    await made({ firstName, externalId: firstName });
  }
  await made({ email: 'aa@example.com' });
  expect((await search()).who).toEqual(['aa@example.com', 'Cor', 'Anna', 'bram']);
  expect((await search({ sort: 'added' })).who).toEqual(['aa@example.com', 'Cor', 'Anna', 'bram']);
  expect((await search({ sort: 'added', down: false })).who[0]).toBe('bram');
  expect((await search({ sort: 'name', down: false })).who).toEqual([
    'aa@example.com',
    'Anna',
    'bram',
    'Cor',
  ]);

  await sql`insert into contacts (external_id) select n::text from generate_series(1, 60) n`.execute(
    db,
  );
  const seen = new Set<string>();
  for (const page of [1, 2]) {
    const answer = await admin(`${address}/search`, { json: { page, sort: 'name' } });
    const { contacts, total } = await answer.json();
    expect(total).toBe(64);
    for (const { id } of contacts) {
      seen.add(id);
    }
  }
  expect(seen.size).toBe(64);
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const lastActivity = async (id: string) => (await read(id)).activeAt;

test('who did something last is first, and then who was added last', async () => {
  const ids: Record<string, string> = {};
  for (const firstName of ['Anna', 'Bram', 'Cor', 'Dina']) {
    ids[firstName] = await made({ firstName, externalId: firstName });
  }
  await contactWasActive(db, sure(ids.Bram), ago(5));
  await contactWasActive(db, sure(ids.Anna), ago(50));
  expect((await search()).who).toEqual(['Bram', 'Anna', 'Dina', 'Cor']);
  expect((await search({ down: false })).who).toEqual(['Cor', 'Dina', 'Anna', 'Bram']);

  // Every contact is on one page only, also when many did something at the same moment.
  await sql`
    insert into contacts (external_id, active_at)
    select n::text, case when n > 40 then now() - interval '1 day' end
    from generate_series(1, 120) n`.execute(db);
  const seen: string[] = [];
  for (const page of [1, 2, 3]) {
    const { contacts } = await (await admin(`${address}/search`, { json: { page } })).json();
    seen.push(...contacts.map((contact: { id: string }) => contact.id));
  }
  expect(seen).toHaveLength(124);
  expect(new Set(seen).size).toBe(124);
});

test('the last activity only goes forward, and only by what the contact does', async () => {
  const id = await made({ email: 'anna@example.com' });
  await change(id, { firstName: 'Anna', activeAt: ago(1) });
  expect(await lastActivity(id)).toBe(null);
  const [newest, older] = [ago(10), ago(60)];
  await Promise.all([older, newest, ago(90)].map((at) => contactWasActive(db, id, at)));
  expect(await lastActivity(id)).toBe(newest.toISOString());
  // Also for what does not go through that one function.
  await db.updateTable('contacts').set({ activeAt: older }).execute();
  expect(await lastActivity(id)).toBe(newest.toISOString());
  await sql`update contacts set active_at = null`.execute(db);
  expect(await lastActivity(id)).toBe(newest.toISOString());
  // Within a minute it stays.
  await contactWasActive(db, id, new Date(newest.getTime() + 30_000));
  expect(await lastActivity(id)).toBe(newest.toISOString());
  // From a clock that is wrong.
  await contactWasActive(db, id, ago(-60 * 24));
  expect(new Date(await lastActivity(id)).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
});

test('anonymous visitors are not in the list until someone asks for them', async () => {
  await made({ firstName: 'Anna', email: 'anna@example.com' });
  expect((await (await admin(`${address}/about`)).json()).hasAnonymous).toBe(false);
  const { id } = await db
    .insertInto('contacts')
    .values({ email: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  expect((await search()).total).toBe(1);
  expect((await search({ anonymous: true })).total).toBe(2);
  expect((await search({ anonymous: true, query: 'anna' })).total).toBe(1);
  expect((await (await admin(`${address}/about`)).json()).hasAnonymous).toBe(true);
  // Without one of the two, it stays a visit and not a person.
  const refused = [400, 'contact-not-known'];
  for (const json of [
    { firstName: 'Robin' },
    { phone: '1' },
    { email: '' },
    { fields: { a: 1 } },
  ]) {
    expect(await refusal(await change(id, json))).toEqual(refused);
  }
  expect((await change(id, { addTags: ['Fair'] })).status).toBe(200);
  await change(id, { firstName: 'Robin', externalId: '8' });
  expect((await search()).total).toBe(2);
});

test('filters with the same rules as segments, together with the search', async () => {
  const add = async (json: object) =>
    (await (await admin('/auth/api/contacts', { json })).json()).id as string;
  await add({ email: 'filter-one@example.com', firstName: 'Filter', lastName: 'One' });
  await add({ email: 'filter-two@example.com', firstName: 'Filter', lastName: 'Two' });
  await add({ email: 'someone-else@example.com' });
  const find = async (rules: object[], json: object = {}, send = admin) => {
    const all = { rules: { match: 'all', rules }, ...json };
    return send('/auth/api/contacts/search', { json: all });
  };
  const first = { on: 'contact:first_name', is: 'is', value: 'filter' };
  const last = { on: 'contact:last_name', is: 'is', value: 'two', not: true };
  const answer = await (await find([first])).json();
  expect(answer.total).toBe(2);
  expect((await (await find([first, last])).json()).contacts).toMatchObject([{ lastName: 'One' }]);
  expect((await (await find([first], { query: 'two' })).json()).total).toBe(1);

  // Nobody gets around their role with a filter.
  const own = await vocator.logInWithRole({ 'contacts.view': 'own' });
  expect((await (await find([first], {}, own)).json()).total).toBe(0);
  const code = async (rules: object[], send = admin) => {
    const refused = await find(rules, {}, send);
    return [refused.status, (await refused.json()).code];
  };
  expect(await code([{ on: 'contact:gone', is: 'filled' }])).toEqual([400, 'segment-rules']);
  const field = { name: 'faith', title: 'Faith', type: 'text', sensitive: true };
  await admin('/auth/api/contact-fields', { json: field });
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await code([{ on: 'contact:faith', is: 'filled' }], viewer))[0]).toBe(403);
  expect(
    (await code([{ on: 'segment', is: 'any', value: [crypto.randomUUID()] }], viewer))[0],
  ).toBe(403);
  const { subjects } = await (await viewer('/auth/api/contacts/filters')).json();
  const known = subjects.map(({ on }: { on: string }) => on);
  expect(known).toContain('contact:email');
  expect(known).not.toContain('contact:faith');
  expect(known).not.toContain('segment');
});

test('tags are the same with other capitals, and only the difference changes', async () => {
  const id = await made({ externalId: '1', addTags: ['Ceramics', 'ceramics', 'Student'] });
  const other = await made({ externalId: '2', addTags: ['CERAMICS'] });
  const [first] = (await read(id)).tags;
  expect((await read(id)).tags).toHaveLength(2);
  expect((await read(other)).tags).toEqual([first]);
  await Promise.all([change(id, { addTags: ['A'] }), change(id, { addTags: ['b'] })]);
  await change(id, { removeTags: ['cerAMICS'] });
  expect((await read(id)).tags).toEqual(['A', 'b', 'Student']);
  await remove(id);
  // Tags that nobody has are not a suggestion.
  expect((await (await admin(`${address}/about`)).json()).tags).toEqual([first]);
});

test('an owner is someone who can sign in and see contacts', async () => {
  const colleague = await idOf(await vocator.logInWithRole({ 'contacts.view': 'all' }));
  const outsider = await idOf(await vocator.logInWithRole({ 'emails.view': 'all' }));
  const id = await made({ externalId: '1', ownerId: colleague });
  expect(await read(id)).toMatchObject({ ownerId: colleague, owner: 'Someone' });
  expect(await refusal(await change(id, { ownerId: outsider }))).toEqual([400, 'no-owner']);
  const { owners } = await (await admin(`${address}/about`)).json();
  const ids = owners.map((owner: { id: string }) => owner.id);
  expect(ids).toContain(colleague);
  expect(ids).not.toContain(outsider);
  await change(id, { ownerId: null });
  expect(await read(id)).toMatchObject({ ownerId: null });
});

test('a role can be only for the contacts of its owner', async () => {
  const own = await vocator.logInWithRole({ 'contacts.view': 'own', 'contacts.edit': 'own' });
  const theirs = await made({ externalId: '1', firstName: 'Theirs' });
  const mine = await made({ externalId: '2', firstName: 'Mine' }, own);
  expect(await search({}, own)).toEqual({ total: 1, who: ['Mine'] });
  const gone = [404, 'no-contact'];
  expect(await refusal(await own(`${address}/${theirs}`))).toEqual(gone);
  expect(await refusal(await change(theirs, { firstName: 'x' }, own))).toEqual(gone);
  expect(await refusal(await remove(mine, own))).toEqual([403, 'not-allowed']);
  expect(await read(mine, own)).toMatchObject({ mayEdit: true, mayDelete: false });
  // Giving it away means not seeing it any more.
  const given = await change(mine, { ownerId: await idOf(admin) }, own);
  expect(await given.json()).toEqual({ id: mine, visible: false });
});

test('without the permission there is nothing to see or change', async () => {
  const id = await made({ externalId: '1' });
  const reader = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const outsider = await vocator.logInWithRole({ 'emails.view': 'all' });
  const refused = [403, 'not-allowed'];
  expect(await refusal(await add({ externalId: '2' }, reader))).toEqual(refused);
  expect(await refusal(await change(id, { firstName: 'x' }, reader))).toEqual(refused);
  expect(await refusal(await remove(id, reader))).toEqual(refused);
  expect(await refusal(await outsider(`${address}/search`, { json: {} }))).toEqual(refused);
  expect(await refusal(await outsider(`${address}/about`))).toEqual(refused);
  expect((await vocator.visitor(`${address}/search`, { json: {} })).status).toBe(401);
});

test('everyone chooses their own columns', async () => {
  const other = await vocator.logInWithRole({ 'contacts.view': 'all' });
  await admin(`${address}/columns`, { method: 'PUT', json: { columns: ['phone'] } });
  await admin(`${address}/columns`, { method: 'PUT', json: { columns: ['tags', 'owner'] } });
  const columns = async (send: Send) => (await (await send(`${address}/about`)).json()).columns;
  expect(await columns(admin)).toEqual(['tags', 'owner']);
  expect(await columns(other)).toBe(null);
});

test('nothing about a deleted contact stays', async () => {
  const id = await made({ email: 'anna@example.com', firstName: 'Anna', addTags: ['Student'] });
  expect((await remove(id)).status).toBe(200);
  expect(await refusal(await remove(id))).toEqual([404, 'no-contact']);
  expect(await db.selectFrom('contactTags').selectAll().execute()).toEqual([]);
  const entries = await db.selectFrom('activity').selectAll().execute();
  expect(entries).toMatchObject([
    { kind: 'contact.deleted', subjectId: null, subjectName: null, details: { contacts: 1 } },
  ]);
  expect(JSON.stringify(entries)).not.toMatch(/anna/i);
});
