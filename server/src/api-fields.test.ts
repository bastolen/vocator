import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { Json } from './testing-json.ts';
import { createTestDatabase, makeTestApp, startVocator, type TestApp } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let full: TestApp;
let trusted: TestApp;
let reader: TestApp;
beforeAll(async () => {
  vocator = await startVocator({ db });
  await vocator.logInAsAdmin();
  const at = { db, publicUrl: vocator.publicUrl };
  const parts = ['fields', 'duplicates', 'contacts'];
  const most = parts.flatMap((part) => ['view', 'edit', 'delete'].map((what) => `${part}.${what}`));
  full = await makeTestApp(at, 'Setup', most);
  trusted = await makeTestApp(at, 'Care', [...most, 'contacts.sensitive']);
  reader = await makeTestApp(at, 'Report', ['fields.view', 'duplicates.view']);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  for (const table of ['contacts', 'contactFields', 'activity', 'duplicateRules'] as const) {
    await db.deleteFrom(table).execute();
  }
});

async function ok(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  expect(status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}
async function refusal(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  return [status, json.code, ...(json.errors ?? []).map(({ field }: Json) => field)];
}
const field = (json: object, app = full) =>
  ok(app('POST', '/contact-fields', { type: 'text', title: 'A field', ...json }));
const contact = async (json: object) =>
  (await ok(full('POST', '/contacts', { contacts: [json] }))).results[0].id as string;
const told = async () =>
  (
    await db.selectFrom('activity').select(['kind', 'details', 'userName']).orderBy('at').execute()
  ).map(({ kind, details, userName }) => [kind, details.app, userName]);

test('makes, changes and deletes a contact field, with the name of the app in the log', async () => {
  const made = await field({ name: 'age', title: 'Age', type: 'number', minimum: 0, unique: true });
  expect(made).toMatchObject({ name: 'age', minimum: 0, maximum: null, unique: true, options: [] });
  const path = `/contact-fields/${made.id}`;
  expect(await ok(full('PATCH', path, { maximum: 120, unique: false }))).toMatchObject({
    ...{ title: 'Age', minimum: 0, maximum: 120, unique: false },
  });
  expect(await ok(reader('GET', path))).toMatchObject({ maximum: 120 });
  expect(await refusal(full('PATCH', path, { minimum: 200 }))).toEqual([400, 'field-range']);
  expect(await refusal(full('PATCH', path, { name: 'years' }))).toEqual([422, 'check-input', '']);
  expect((await full('DELETE', path)).status).toBe(204);
  expect(await refusal(full('GET', path))).toEqual([404, 'not-found']);
  expect(await refusal(full('PATCH', path, { title: 'Gone' }))).toEqual([404, 'not-found']);
  expect(
    await refusal(full('POST', '/contact-fields', { name: 'age', title: 'Age', type: 'text' })),
  ).toEqual([409, 'field-name-taken']);
  expect(await told()).toEqual([
    ['field.made', 'Setup', null],
    ['field.changed', 'Setup', null],
    ['field.deleted', 'Setup', null],
  ]);
});

test('an app that may only see fields changes nothing', async () => {
  const { id } = await field({ name: 'age' });
  expect(
    await refusal(reader('POST', '/contact-fields', { name: 'b', title: 'B', type: 'text' })),
  ).toEqual([403, 'not-allowed']);
  expect(await refusal(reader('DELETE', `/contact-fields/${id}`))).toEqual([403, 'not-allowed']);
  expect(await refusal(reader('PUT', '/duplicate-rules/order', { ids: [] }))).toEqual([
    ...[403, 'not-allowed'],
  ]);
});

test('contacts keep no option that is gone, and their timeline names the app', async () => {
  const options = ['a', 'b'].map((value) => ({ label: value.toUpperCase(), value }));
  const { id } = await field({ name: 'course', type: 'choice', options });
  const eva = await contact({ externalId: '1', fields: { course: 'b' } });
  const path = `/contact-fields/${id}`;
  const less = { options: options.slice(0, 1) };
  expect(await refusal(full('PATCH', path, less))).toEqual([409, 'option-in-use']);
  await ok(full('PATCH', path, { ...less, replace: { b: 'a' } }));
  expect((await ok(full('GET', `/contacts/${eva}`))).fields).toEqual({ course: 'a' });
  const [event] = (await ok(full('GET', `/contacts/${eva}/timeline`))).data;
  expect(event).toMatchObject({
    by: { type: 'app', name: 'Setup' },
    changes: [{ field: 'fields.course', from: 'b', to: 'a' }],
  });
});

test('only an app that may see sensitive fields opens one', async () => {
  const { id } = await field({ name: 'health', sensitive: true });
  const path = `/contact-fields/${id}`;
  expect(await refusal(full('PATCH', path, { sensitive: false }))).toEqual([403, 'not-allowed']);
  expect(await ok(trusted('PATCH', path, { sensitive: false }))).toMatchObject({
    sensitive: false,
  });
});

test('gives fields in pages of 100', async () => {
  for (let n = 0; n < 101; n++) {
    await field({ name: `f${String(n).padStart(3, '0')}` });
  }
  const first = await ok(full('GET', '/contact-fields'));
  const second = await ok(full('GET', first.next));
  expect([first.data.length, second.data.length, second.next]).toEqual([100, 1, null]);
  expect(second.data[0].name).toBe('f100');
});

test('arranges fields in groups', async () => {
  await field({ name: 'age' });
  const [first] = (await ok(full('GET', '/contact-field-groups'))).data;
  expect(first.fields).toEqual([
    'firstName',
    'lastName',
    'email',
    'phone',
    'externalId',
    'fields.age',
  ]);
  const group = await ok(full('POST', '/contact-field-groups', { title: 'About' }));
  expect(await refusal(full('POST', '/contact-field-groups', { title: 'about' }))).toEqual([
    ...[409, 'field-group-taken'],
  ]);
  const own = { id: group.id, fields: ['fields.age', 'phone'] };
  const rest = { id: first.id, fields: ['email', 'firstName', 'lastName', 'externalId'] };
  const wrong = { groups: [rest, { ...own, fields: ['fields.age', 'fields.nothing'] }] };
  expect(await refusal(full('PUT', '/contact-field-groups', wrong))).toEqual([
    ...[400, 'no-field', 'groups.1.fields.1'],
  ]);
  const { groups } = await ok(full('PUT', '/contact-field-groups', { groups: [own, rest] }));
  expect(groups).toEqual([
    { ...own, title: 'About' },
    { ...rest, title: first.title },
  ]);
  expect((await ok(full('GET', '/contact-field-groups'))).data).toEqual(groups);
  const path = `/contact-field-groups/${group.id}`;
  expect((await ok(full('PATCH', path, { title: 'Person' }))).title).toBe('Person');
  expect((await full('DELETE', path)).status).toBe(204);
  expect(await refusal(full('DELETE', path))).toEqual([404, 'no-field-group']);
  expect(await refusal(full('DELETE', `/contact-field-groups/${first.id}`))).toEqual([
    ...[409, 'last-field-group'],
  ]);
});

const rule = (fields: object[], action = 'show', app = full) =>
  app('POST', '/duplicate-rules', { fields, action });

test('a new rule finds the contacts that are there already', async () => {
  const eva = await contact({ externalId: '1', lastName: 'Jansen' });
  const other = await contact({ externalId: '2', lastName: 'jansen' });
  const made = await ok(rule([{ field: 'lastName', match: 'text' }]));
  expect(made).toMatchObject({
    fields: [{ field: 'lastName', match: 'text', emptyIsSame: false }],
    ...{ action: 'show', works: true },
  });
  const duplicates = await ok(full('GET', `/contacts/${eva}/possible-duplicates`));
  expect(duplicates.data.map(({ id }: Json) => id)).toEqual([other]);
  expect(await ok(reader('GET', `/duplicate-rules/${made.id}`))).toMatchObject({ checked: true });
  await ok(
    full('PATCH', `/duplicate-rules/${made.id}`, {
      fields: [{ field: 'lastName', match: 'exact' }],
    }),
  );
  expect((await ok(full('GET', `/contacts/${eva}/possible-duplicates`))).data).toEqual([]);
  expect((await full('DELETE', `/duplicate-rules/${made.id}`)).status).toBe(204);
  expect(await refusal(full('GET', `/duplicate-rules/${made.id}`))).toEqual([
    404,
    'no-duplicate-rule',
  ]);
  expect((await told()).map(([kind, app]) => [kind, app])).toEqual([
    ['duplicates.made', 'Setup'],
    ['duplicates.changed', 'Setup'],
    ['duplicates.deleted', 'Setup'],
  ]);
});

test('refuses a rule that cannot work', async () => {
  await field({ name: 'health', sensitive: true }, trusted);
  const exact = (field: string, more = {}) => ({ field, match: 'exact', ...more });
  expect(await refusal(rule([exact('nothing')]))).toEqual([400, 'no-field', 'fields.0.field']);
  expect(await refusal(rule([exact('fields.nothing')]))).toEqual([400, 'duplicate-field']);
  expect(await refusal(rule([exact('email'), exact('email')]))).toEqual([
    422,
    'check-input',
    'fields',
  ]);
  expect(await refusal(rule([exact('phone', { emptyIsSame: true })]))).toEqual([
    ...[400, 'duplicate-all-empty'],
  ]);
  expect(await refusal(rule([{ field: 'phone', match: 'phone' }], 'update'))).toEqual([
    ...[400, 'duplicate-fuzzy-update'],
  ]);
  expect(await refusal(rule([exact('fields.health')]))).toEqual([403, 'not-allowed']);
  expect((await rule([exact('fields.health')], 'show', trusted)).status).toBe(201);
});

test('orders all rules at once', async () => {
  const ids: string[] = [];
  for (const field of ['phone', 'email', 'lastName']) {
    ids.push((await ok(rule([{ field, match: 'exact' }]))).id);
  }
  expect(await refusal(full('PUT', '/duplicate-rules/order', { ids: ids.slice(1) }))).toEqual([
    ...[422, 'check-input', 'ids'],
  ]);
  await ok(full('PUT', '/duplicate-rules/order', { ids: ids.toReversed() }));
  const { data } = await ok(full('GET', '/duplicate-rules'));
  expect(data.map(({ id }: Json) => id)).toEqual(ids.toReversed());
});
