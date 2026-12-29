import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { eraseOldFields } from './contact-fields.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const atFirst = await db.selectFrom('contactFields').selectAll().orderBy('position').execute();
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
  await db.deleteFrom('contactFields').execute();
});

const address = '/auth/api/contact-fields';
const post = (json: object, send = admin) => send(address, { json });
const change = (id: string, json: object) => admin(`${address}/${id}`, { method: 'PATCH', json });
const remove = (path: string) => admin(`${address}/${path}`, { method: 'DELETE' });
const outcome = async (response: Response) => [response.status, (await response.json()).code];

async function field(name: string, type = 'text', more: object = {}): Promise<string> {
  const response = await post({ name, type, title: name, ...more });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

let number = 0;
async function contact(fields: object): Promise<string> {
  const json = { externalId: String(++number), fields };
  const response = await admin('/auth/api/contacts', { json });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}
const save = (id: string, fields: object) =>
  admin(`/auth/api/contacts/${id}`, { method: 'PATCH', json: { fields } });
const valuesOf = async (id: string) =>
  (await (await admin(`/auth/api/contacts/${id}`)).json()).fields;
const find = async (query: string) =>
  (await (await admin('/auth/api/contacts/search', { json: { query } })).json()).total;

const countries = [
  { label: 'Netherlands', value: 'NL' },
  { label: 'Belgium', value: 'BE' },
  { label: 'Germany', value: 'DE' },
];

test('a new Vocator starts with a few fields that people can delete', () => {
  const names = ['city', 'country', 'language', 'birthdate', 'time_zone'];
  expect(atFirst.map(({ name }) => name)).toEqual(names);
  expect(sure(atFirst[1]).options).toContainEqual({ label: 'Netherlands', value: 'NL' });
});

test('a value of a unique field that is already used gives a warning, and can be saved', async () => {
  await field('customer', 'text', { isUnique: true });
  await field('course');
  const ada = await contact({ customer: 'C-1', course: 'Ceramics' });
  const used = async (json: object) =>
    (await (await admin('/auth/api/contacts/similar', { json })).json()).used;
  expect(await used({ fields: { customer: ' C-1 ', course: 'Ceramics' } })).toEqual(['customer']);
  expect(await used({ fields: { customer: 'C-2' } })).toEqual([]);
  expect(await used({ fields: { customer: null } })).toEqual([]);
  // Their own value is not a duplicate.
  expect(await used({ id: ada, fields: { customer: 'C-1' } })).toEqual([]);
  const bob = await contact({ customer: 'C-1' });
  expect(await used({ id: bob, fields: { customer: 'C-1' } })).toEqual(['customer']);
});

test('a contact keeps the values of its fields, and a change leaves the others', async () => {
  await field('course');
  await field('visits', 'number');
  const id = await contact({ course: ' Ceramics ', visits: 0 });
  expect(await valuesOf(id)).toEqual({ course: 'Ceramics', visits: 0 });
  await save(id, { course: '' });
  expect(await valuesOf(id)).toEqual({ visits: 0 });
  expect(await outcome(await save(id, { nothing: 'x' }))).toEqual([400, 'no-field']);
  expect(await outcome(await save(id, { visits: 'many' }))).toEqual([400, 'field-value']);
});

test('a name is taken once, also by what contacts already have', async () => {
  await field('course');
  for (const name of ['course', 'email', 'first_name']) {
    const response = await post({ name, type: 'text', title: 'Again' });
    expect(await outcome(response), name).toEqual([409, 'field-name-taken']);
  }
  const id = await field('other');
  await change(id, { title: 'New title', name: 'renamed', type: 'number' });
  const { fields } = await (await admin(address)).json();
  expect(fields[1]).toMatchObject({ name: 'other', type: 'text', title: 'New title' });
});

test('a required field counts for new contacts and for a change of that field', async () => {
  await field('visits', 'number');
  const old = await contact({});
  await field('course', 'text', { required: true });
  const without = await admin('/auth/api/contacts', { json: { externalId: 'new' } });
  expect(await outcome(without)).toEqual([400, 'field-required']);
  expect((await save(old, { visits: 1 })).status).toBe(200);
  expect(await outcome(await save(old, { course: '' }))).toEqual([400, 'field-required']);
});

test('the search box only looks in fields that are searchable', async () => {
  const course = await field('course');
  await field('country', 'choice', { options: countries, searchable: true });
  await contact({ course: 'Ceramics', country: 'NL' });
  expect(await find('ceram')).toBe(0);
  expect(await find('netherl')).toBe(1);
  await change(course, { searchable: true });
  expect(await find('ceram')).toBe(1);
  await change(course, { searchable: false, sensitive: true });
  expect(await find('ceram')).toBe(0);
  const both = await change(course, { searchable: true });
  expect(await outcome(both)).toEqual([400, 'field-sensitive-search']);
});

test('an option in use only goes away with something in its place', async () => {
  const one = await field('country', 'choice', { options: countries });
  const more = await field('visited', 'choices', { options: countries });
  const id = await contact({ country: 'BE', visited: ['BE', 'DE', 'NL'] });
  const options = countries.filter(({ value }) => value !== 'BE');
  expect(await outcome(await change(one, { options }))).toEqual([409, 'option-in-use']);
  expect((await change(one, { options, replace: { BE: 'NL' } })).status).toBe(200);
  expect((await change(more, { options, replace: { BE: 'NL' } })).status).toBe(200);
  expect(await valuesOf(id)).toEqual({ country: 'NL', visited: ['NL', 'DE'] });
  const german = options.filter(({ value }) => value !== 'NL');
  expect((await change(one, { options: german, replace: { NL: null } })).status).toBe(200);
  expect((await change(more, { options: german, replace: { NL: null } })).status).toBe(200);
  expect(await valuesOf(id)).toEqual({ visited: ['DE'] });
});

test('a deleted field comes back with its values, until those are erased', async () => {
  const id = await field('course', 'text', { searchable: true });
  const person = await contact({ course: 'Ceramics' });
  expect(await outcome(await remove(`${id}/values`))).toEqual([404, 'no-field']);
  await remove(id);
  expect(await valuesOf(person)).toEqual({});
  expect(await find('ceramics')).toBe(0);
  await admin(`${address}/${id}/restore`, { method: 'POST' });
  expect(await valuesOf(person)).toEqual({ course: 'Ceramics' });
  expect(await find('ceramics')).toBe(1);

  await remove(id);
  await eraseOldFields(db);
  expect((await (await admin(address)).json()).deleted).toHaveLength(1);
  await sql`update contact_fields set deleted_at = now() - interval '31 days'`.execute(db);
  await eraseOldFields(db);
  // The name is free again, and the new field starts empty.
  await field('course');
  expect(await valuesOf(person)).toEqual({});
});

test('a sensitive value never reaches someone without the permission', async () => {
  const id = await field('allergy', 'text', { sensitive: true, required: true });
  const person = await contact({ allergy: 'Nuts' });
  const send = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'contacts.edit': 'all' },
    ...{ 'fields.view': 'all', 'fields.edit': 'all' },
  });
  const seen = await send(`/auth/api/contacts/${person}`);
  expect((await seen.json()).fields).toEqual({});
  const list = await send('/auth/api/contacts/search', { json: {} });
  expect(await list.text()).not.toContain('Nuts');
  const patch = (path: string, json: object) => send(path, { method: 'PATCH', json });
  const guess = await patch(`/auth/api/contacts/${person}`, { fields: { allergy: 'x' } });
  expect(guess.status).toBe(403);
  const open = await patch(`${address}/${id}`, { sensitive: false });
  expect(open.status).toBe(403);
  // They cannot fill it in, so it does not stop them.
  const added = await send('/auth/api/contacts', { json: { externalId: 'without' } });
  expect(added.status).toBe(201);
  expect(await valuesOf(person)).toEqual({ allergy: 'Nuts' });
});

test('only someone with the permission changes or deletes fields', async () => {
  const id = await field('course');
  const reader = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await reader(address)).status).toBe(200);
  expect((await post({ name: 'a', type: 'text', title: 'A' }, reader)).status).toBe(403);
  expect((await reader(`${address}/${id}`, { method: 'DELETE' })).status).toBe(403);
  const outsider = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect((await outsider(address)).status).toBe(403);
});
