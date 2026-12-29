import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { FieldGroup } from './contact-field-groups.ts';
import { addPluginField } from './contact-fields.ts';
import { contactFieldGroups } from './migrations/0026-contact-field-groups.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const standard = ['first_name', 'last_name', 'email', 'phone', 'external_id'];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let details: string;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  details = sure((await groups())[0]).id;
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  await db.deleteFrom('contactFields').execute();
  for (const [position, name] of standard.entries()) {
    const place = { groupId: details, position };
    await db.updateTable('standardContactFields').set(place).where('name', '=', name).execute();
  }
  await db.deleteFrom('contactFieldGroups').where('id', '!=', details).execute();
  await db.deleteFrom('activity').execute();
});

const address = '/auth/api/contact-fields';
const groups = async (): Promise<FieldGroup[]> => (await (await admin(address)).json()).groups;
const shown = async () => (await groups()).map(({ title, fields }) => [title, ...fields]);
const outcome = async (response: Response) => [response.status, (await response.json()).code];
const saveLayout = (groups: object[]) =>
  admin(`${address}/layout`, { method: 'PUT', json: { groups } });
const written = async () =>
  (await db.selectFrom('activity').select(['kind', 'subjectName']).orderBy('id').execute()).map(
    ({ kind, subjectName }) => [kind, subjectName],
  );

async function add(path: string, json: object): Promise<string> {
  const response = await admin(address + path, { json });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}
const group = (title: string) => add('/groups', { title });
const field = (name: string, groupId?: string) =>
  add('', { name, type: 'text', title: name, groupId });

test('a new field goes to the group that someone chose, and without one to the first', async () => {
  const course = await group('Course');
  await field('level', course);
  await field('city');
  expect(await shown()).toEqual([
    ['', ...standard, 'city'],
    ['Course', 'level'],
  ]);
  // Everyone who works with contacts gets the same groups.
  const { groups: ofContacts, fields } = await (await admin('/auth/api/contacts/about')).json();
  expect(ofContacts).toEqual(await groups());
  expect(fields.map(({ name }: { name: string }) => name)).toEqual(['city', 'level']);
});

test('fields and groups move, also the fields that every contact has', async () => {
  const course = await group('Course');
  await field('level', course);
  const layout = [
    { id: course, fields: ['phone', 'level'] },
    { id: details, fields: standard.filter((name) => name !== 'phone') },
  ];
  await db.deleteFrom('activity').execute();
  expect((await saveLayout(layout)).status).toBe(200);
  expect(await shown()).toEqual([
    ['Course', 'phone', 'level'],
    ['', 'first_name', 'last_name', 'email', 'external_id'],
  ]);
  // Only what changed group, and not every new order.
  expect(await written()).toEqual([['field.moved', 'phone']]);
});

test('a field that someone else just added stays where it is', async () => {
  await field('city');
  await saveLayout([{ id: details, fields: ['email'] }]);
  expect(sure((await groups())[0]).fields.toSorted()).toEqual([...standard, 'city'].toSorted());
});

test('the fields of a deleted group go to the first one, also a deleted field', async () => {
  const course = await group('Course');
  await field('level', course);
  const old = await field('old', course);
  await admin(`${address}/${old}`, { method: 'DELETE' });
  const response = await admin(`${address}/groups/${course}`, { method: 'DELETE' });
  expect(response.status).toBe(200);
  await admin(`${address}/${old}/restore`, { method: 'POST' });
  const [only, ...others] = await shown();
  expect(others).toEqual([]);
  expect(sure(only).toSorted()).toEqual(['', ...standard, 'level', 'old'].toSorted());
});

test('the last group stays', async () => {
  const response = await admin(`${address}/groups/${details}`, { method: 'DELETE' });
  expect(await outcome(response)).toEqual([409, 'last-field-group']);
});

test('two groups never have the same name', async () => {
  const course = await group('Course');
  const again = await admin(`${address}/groups`, { json: { title: ' course ' } });
  expect(await outcome(again)).toEqual([409, 'field-group-taken']);
  const rename = (title: string) =>
    admin(`${address}/groups/${course}`, { method: 'PATCH', json: { title } });
  expect((await rename('COURSE')).status).toBe(200);
  expect((await rename('Lessons')).status).toBe(200);
  expect(sure((await groups())[1]).title).toBe('Lessons');
});

test('a group that is gone gives a clear answer', async () => {
  const gone = await group('Course');
  await admin(`${address}/groups/${gone}`, { method: 'DELETE' });
  expect(await outcome(await saveLayout([{ id: gone, fields: [] }]))).toEqual([
    404,
    'no-field-group',
  ]);
  const json = { name: 'level', type: 'text', title: 'Level', groupId: gone };
  expect(await outcome(await admin(address, { json }))).toEqual([404, 'no-field-group']);
});

test('changes of groups are in the activity log', async () => {
  const course = await group('Course');
  await admin(`${address}/groups/${course}`, { method: 'PATCH', json: { title: 'Lessons' } });
  await admin(`${address}/groups/${course}`, { method: 'DELETE' });
  expect(await written()).toEqual([
    ['field-group.made', 'Course'],
    ['field-group.renamed', 'Lessons'],
    ['field-group.deleted', 'Lessons'],
  ]);
});

test('someone without the permission cannot change a group', async () => {
  const viewer = await vocator.logInWithRole({ 'fields.view': 'all' });
  const json = { title: 'Course' };
  expect((await viewer(`${address}/groups`, { json })).status).toBe(403);
  expect((await viewer(`${address}/groups/${details}`, { method: 'PATCH', json })).status).toBe(
    403,
  );
  expect((await viewer(`${address}/groups/${details}`, { method: 'DELETE' })).status).toBe(403);
  const layout = { groups: [{ id: details, fields: [] }] };
  expect((await viewer(`${address}/layout`, { method: 'PUT', json: layout })).status).toBe(403);
});

test('a plugin puts its field in a group, and adds the group when it is not there', async () => {
  const plugin = { id: 'webshop', title: 'Webshop', types: [] };
  const given = { type: 'text' as const, group: 'Orders' };
  await addPluginField(db, plugin, { ...given, name: 'webshop_last', title: 'Last order' });
  await addPluginField(db, plugin, { ...given, name: 'webshop_total', title: 'Total' });
  expect(await shown()).toEqual([
    ['', ...standard],
    ['Orders', 'webshop_last', 'webshop_total'],
  ]);
});

test('the headings from before become groups in the same order', async () => {
  await db.transaction().execute(async (transaction) => {
    await sql`drop table standard_contact_fields`.execute(transaction);
    await sql`alter table contact_fields drop column group_id`.execute(transaction);
    await sql`drop table contact_field_groups`.execute(transaction);
    await sql`alter table contact_fields add column section text not null default ''`.execute(
      transaction,
    );
    await sql`
      insert into contact_fields (name, title, type, section, position, deleted_at) values
        ('level', 'Level', 'text', 'Course', 1, null), ('city', 'City', 'text', '', 2, null),
        ('vat', 'VAT', 'text', 'Billing', 3, null),
        ('teacher', 'Teacher', 'text', 'Course', 4, null),
        ('old', 'Old', 'text', 'Gone', 5, now())`.execute(transaction);
    await contactFieldGroups(transaction as unknown as Kysely<unknown>);
  });
  expect(await shown()).toEqual([
    ['', ...standard, 'city'],
    ['Course', 'level', 'teacher'],
    ['Billing', 'vat'],
  ]);
  details = sure((await groups())[0]).id;
  const old = await db
    .selectFrom('contactFields')
    .select('groupId')
    .where('name', '=', 'old')
    .executeTakeFirstOrThrow();
  expect(old.groupId).toBe(details);
});
