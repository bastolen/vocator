import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { NewContactDetails } from '@vocator/plugin-kit/server';

import { checkSomeContacts, type PluginWays } from './duplicates.ts';
import { mostAlike } from './match-kinds.ts';
import { saveContact } from './save-contact.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const readyRules = await db.selectFrom('duplicateRules').selectAll().orderBy('position').execute();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
const ways: PluginWays = new Map([
  [
    'test:length',
    {
      types: ['text' as const],
      keys: (text: string) => [String(text.length)],
      same: (one: string, other: string) => one.length === other.length,
    },
  ],
]);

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
  await db.deleteFrom('duplicateRules').execute();
  await db
    .deleteFrom('contactFields')
    .where('name', 'not in', ['city', 'birthdate', 'country'])
    .execute();
});

const rules = '/auth/api/duplicates/rules';
const outcome = async (response: Response) => [response.status, (await response.json()).code];
const exact = (...names: string[]) => names.map((name) => ({ name, match: 'exact' }));
const fuzzy = (...names: string[]) =>
  names.map((name) => ({ name, match: name === 'phone' ? 'phone' : 'text' }));

async function rule(fields: object[], action = 'show', send = admin): Promise<string> {
  const response = await send(rules, { json: { fields, action } });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()).id;
}

async function made(json: object): Promise<string> {
  const response = await admin('/auth/api/contacts', { json });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()).id;
}

const change = (id: string, json: object) =>
  admin(`/auth/api/contacts/${id}`, { method: 'PATCH', json });

async function checkAll(country?: string) {
  while (await checkSomeContacts(db, ways, country)) {
    // The condition does the work.
  }
}

async function list(send = admin, json: object = {}) {
  const { pairs, total } = await (await send('/auth/api/duplicates/search', { json })).json();
  return {
    total,
    pairs: pairs.map(({ contacts, reasons }: Json) => [
      ...contacts.map(({ id }: Json) => id).toSorted(),
      ...reasons.map(({ kind }: Json) => kind).toSorted(),
    ]),
  };
}
const pairsOf = async (send = admin) => (await list(send)).pairs;
const pair = (one: string, other: string, ...reasons: string[]) => [
  ...[one, other].toSorted(),
  ...reasons,
];

const save = (details: NewContactDetails) =>
  saveContact(db, details, { fieldTypes: new Map(), ways });
const read = (id: string) =>
  db.selectFrom('contacts').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

async function uniqueField(name: string) {
  const json = { name, title: name, type: 'text', isUnique: true };
  const response = await admin('/auth/api/contact-fields', { json });
  return (await response.json()).id as string;
}

test('a new Vocator has a rule for the phone number, and one for the name with the birthdate', () => {
  expect(
    readyRules.map(({ action, fields }) => [
      action,
      fields.map(({ name, match }) => [name, match]),
    ]),
  ).toEqual([
    ['show', [['phone', 'phone']]],
    [
      'show',
      [
        ['first_name', 'text'],
        ['last_name', 'text'],
        ['birthdate', 'exact'],
      ],
    ],
  ]);
});

test('contacts that are the same by a rule are in the list', async () => {
  await rule(fuzzy('phone'));
  const ada = await made({ email: 'ada@example.com', phone: '+31 6 5550 1234' });
  await made({ email: 'other@example.com', phone: '+31 6 5550 1235' });
  await made({ email: 'none@example.com' });
  const bob = await made({ email: 'bob@example.com', phone: '0031655501234' });
  expect(await pairsOf()).toEqual([pair(ada, bob, 'rule')]);
  // Another number takes them out of it again.
  await change(bob, { phone: '1' });
  expect(await pairsOf()).toEqual([]);
});

test('all fields of a rule have to be the same, and empty fields only when someone chose that', async () => {
  const birthdate = '1990-05-01';
  const [ada, second, third] = [
    await made({ email: 'a@example.com', firstName: 'Ada', fields: { birthdate } }),
    await made({ email: 'b@example.com', firstName: ' Ada ', fields: { birthdate } }),
    await made({ email: 'c@example.com', firstName: 'Ada', fields: { birthdate: '1990-05-02' } }),
  ];
  const fourth = await made({ email: 'd@example.com', firstName: 'Ada' });
  const fifth = await made({ email: 'e@example.com', firstName: 'Ada' });
  const id = await rule(exact('first_name', 'birthdate'));
  // The rule is newer than the contacts. There are only a few, so they are compared right away.
  expect(await pairsOf()).toEqual([pair(sure(ada), sure(second), 'rule')]);
  expect(third).toBeTruthy();

  const fields = [
    { name: 'first_name', match: 'exact' },
    { name: 'birthdate', match: 'exact', emptyIsSame: true },
  ];
  await admin(`${rules}/${id}`, { method: 'PATCH', json: { fields, action: 'show' } });
  await checkAll();
  const pairs = await pairsOf();
  expect(pairs).toHaveLength(2);
  expect(pairs).toContainEqual(pair(sure(ada), sure(second), 'rule'));
  expect(pairs).toContainEqual(pair(fourth, fifth, 'rule'));

  await admin(`${rules}/${id}`, { method: 'DELETE' });
  expect(await pairsOf()).toEqual([]);
});

test('exact looks at every character, and fuzzy only at letters and digits', async () => {
  const names = { firstName: 'José-María', lastName: 'van den Berg' };
  const one = await made({ email: 'a@example.com', ...names });
  const same = await made({ email: 'b@example.com', ...names });
  const other = await made({
    ...{ email: 'c@example.com', firstName: 'jose maria', lastName: 'Van den Berg' },
  });
  await made({ email: 'd@example.com', firstName: 'Jose', lastName: 'van den Berg' });
  const id = await rule(exact('first_name', 'last_name'));
  await checkAll();
  expect(await pairsOf()).toEqual([pair(one, same, 'rule')]);
  await admin(`${rules}/${id}`, {
    ...{ method: 'PATCH', json: { action: 'show', fields: fuzzy('first_name', 'last_name') } },
  });
  await checkAll();
  const pairs = await pairsOf();
  expect(pairs).toHaveLength(3);
  expect(pairs).toContainEqual(pair(same, other, 'rule'));
});

test('a phone number without a country code gets the one of the contact, or the default', async () => {
  await rule(fuzzy('phone'));
  const full = await made({ email: 'a@example.com', phone: '+31 6 5550 1234' });
  const dutch = await made({
    ...{ email: 'b@example.com', phone: '06-55501234', fields: { country: 'NL' } },
  });
  await made({ email: 'c@example.com', phone: '06 55501234', fields: { country: 'BE' } });
  const unknown = await made({ email: 'd@example.com', phone: '0655501234' });
  await checkAll();
  expect(await pairsOf()).toEqual([pair(full, dutch, 'rule')]);
  // Everyone is compared again with another default country.
  await checkAll('NL');
  const pairs = await pairsOf();
  expect(pairs).toHaveLength(3);
  expect(pairs).toContainEqual(pair(full, unknown, 'rule'));
  await checkAll();
  expect(await pairsOf()).toEqual([pair(full, dutch, 'rule')]);
});

test('a rule that cannot work is refused', async () => {
  const refuse = async (json: object) => outcome(await admin(rules, { json }));
  const show = (fields: object[]) => refuse({ action: 'show', fields });
  expect(await show([{ name: 'nothing', match: 'exact' }])).toEqual([400, 'duplicate-field']);
  expect(await show([{ name: 'birthdate', match: 'text' }])).toEqual([400, 'duplicate-field']);
  expect(await show([{ name: 'phone', match: 'exact', emptyIsSame: true }])).toEqual([
    ...[400, 'duplicate-all-empty'],
  ]);
  expect(await show([...exact('phone'), ...exact('phone')])).toEqual([400, 'check-input']);
  expect(await show([])).toEqual([400, 'check-input']);
  expect(await refuse({ action: 'update', fields: [{ name: 'phone', match: 'phone' }] })).toEqual([
    400,
    'duplicate-fuzzy-update',
  ]);
});

test('a value that many contacts share says nothing', async () => {
  await rule(exact('phone'));
  for (let n = 0; n <= mostAlike; n++) {
    await made({ email: `n${n}@example.com`, phone: '000' });
  }
  expect((await list()).total).toBe((mostAlike * (mostAlike + 1)) / 2);
  const [last, extra] = [
    await made({ email: 'last@example.com', phone: '000' }),
    await made({ email: 'extra@example.com', phone: '000' }),
  ];
  expect((await list()).total).toBe(0);
  // The others come back once few enough have it, whether one changed or was deleted.
  await change(last, { phone: '111' });
  await checkAll();
  expect((await list()).total).toBe(0);
  await admin(`/auth/api/contacts/${extra}`, { method: 'DELETE' });
  await checkAll();
  expect((await list()).total).toBe((mostAlike * (mostAlike + 1)) / 2);
  await db.deleteFrom('contacts').execute();
  expect(await db.selectFrom('contactsToCheck').selectAll().execute()).toEqual([]);
});

test('someone can say that two contacts are different, and that stays', async () => {
  await rule(exact('phone'));
  const one = await made({ email: 'a@example.com', phone: '12345' });
  const other = await made({ email: 'b@example.com', phone: '12345' });
  const decide = (different: boolean, send = admin) =>
    send('/auth/api/duplicates/different', {
      method: 'PUT',
      json: { ids: [other, one], different },
    });
  expect((await decide(true)).status).toBe(200);
  expect(await pairsOf()).toEqual([]);
  await change(one, { firstName: 'Ada' });
  expect(await pairsOf()).toEqual([]);
  await decide(false);
  expect(await pairsOf()).toEqual([pair(one, other, 'rule')]);
});

test('a contact only shows its duplicates to people who may see both', async () => {
  await rule(exact('phone'));
  const one = await made({ email: 'a@example.com', phone: '12345' });
  const other = await made({ email: 'b@example.com', phone: '12345' });
  const third = await made({ email: 'c@example.com', phone: '12345' });
  const someone = await vocator.logInWithRole({ 'contacts.view': 'own', 'contacts.edit': 'own' });
  const { user } = await (await someone('/auth/api/session')).json();
  await change(one, { ownerId: user.id });
  expect(await list(someone)).toEqual({ total: 0, pairs: [] });
  const json = { ids: [one, other], different: true };
  const refused = await someone('/auth/api/duplicates/different', { method: 'PUT', json });
  expect(await outcome(refused)).toEqual([404, 'no-duplicate-pair']);
  await change(other, { ownerId: user.id });
  expect(await pairsOf(someone)).toEqual([pair(one, other, 'rule')]);
  expect((await list(admin, { contactId: third })).total).toBe(2);
  // The form says that there are more, but not who.
  const similar = await someone('/auth/api/contacts/similar', { json: { phone: '12345' } });
  const { contacts, total } = await similar.json();
  expect([contacts.length, total]).toEqual([2, 3]);
  expect((await someone(rules)).status).toBe(403);
});

test('a match by a sensitive field is only for people who may see it', async () => {
  const field = {
    name: 'passport',
    title: 'Passport',
    type: 'text',
    sensitive: true,
    isUnique: true,
  };
  await admin('/auth/api/contact-fields', { json: field });
  await rule(exact('passport'));
  const one = await made({ email: 'a@example.com', phone: '1', fields: { passport: 'X1' } });
  const other = await made({ email: 'b@example.com', phone: '1', fields: { passport: 'X1' } });
  expect(await pairsOf()).toEqual([pair(one, other, 'rule', 'unique')]);
  const someone = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'contacts.edit': 'all', 'duplicates.view': 'all' },
    'duplicates.edit': 'all',
  });
  expect(await pairsOf(someone)).toEqual([]);
  expect(
    (await someone(rules, { json: { action: 'show', fields: exact('passport') } })).status,
  ).toBe(403);
  await rule(exact('phone'));
  await checkAll();
  expect(await pairsOf(someone)).toEqual([pair(one, other, 'rule')]);
});

test('the form warns about people who may be the same, once', async () => {
  await rule(fuzzy('phone'));
  const similar = async (json: object) =>
    (await admin('/auth/api/contacts/similar', { json })).json();
  const ada = await made({ email: 'a@example.com', firstName: 'Ada', phone: '+31655501234' });
  const found = await similar({ phone: '+31 6 5550 1234' });
  expect(found).toMatchObject({ total: 1, contacts: [{ id: ada, firstName: 'Ada' }] });
  const bob = await made({ email: 'b@example.com', phone: '9' });
  expect((await similar({ id: bob, firstName: 'Bob' })).total).toBe(0);
  expect((await similar({ id: bob, phone: '0031655501234' })).total).toBe(1);
  await change(bob, { phone: '0031655501234' });
  // They are in the list now.
  expect((await similar({ id: bob, phone: '+31655501234' })).total).toBe(0);
});

test('trying a rule counts who match and changes nothing', async () => {
  const one = await made({ email: 'a@example.com', lastName: 'Jansen' });
  const other = await made({ email: 'b@example.com', lastName: 'JANSEN' });
  await made({ email: 'c@example.com', lastName: 'Bakker' });
  const json = { action: 'show', fields: [{ name: 'last_name', match: 'text' }] };
  const answer = await (await admin(`${rules}/try`, { json })).json();
  expect(answer).toMatchObject({ matches: 2, leftOut: 0, tried: 3, total: 3 });
  expect(
    answer.examples
      .flat()
      .map(({ id }: Json) => id)
      .toSorted(),
  ).toEqual([one, other].toSorted());
  expect((await list()).total).toBe(0);
});

test('a unique field shows duplicates, also when it becomes unique later', async () => {
  const id = await uniqueField('customer');
  const patch = (json: object) =>
    admin(`/auth/api/contact-fields/${id}`, { method: 'PATCH', json });
  const one = await made({ email: 'a@example.com', fields: { customer: 'C1' } });
  const other = await made({ email: 'b@example.com', fields: { customer: 'C1' } });
  expect(await pairsOf()).toEqual([pair(one, other, 'unique')]);
  await patch({ isUnique: false });
  await checkAll();
  expect(await pairsOf()).toEqual([]);
  await patch({ isUnique: true });
  await checkAll();
  expect(await pairsOf()).toEqual([pair(one, other, 'unique')]);
});

test('a change that a plugin makes itself is noticed too', async () => {
  await rule(exact('phone'));
  const one = await made({ email: 'a@example.com', phone: '12345' });
  const other = await made({ email: 'b@example.com' });
  await db.updateTable('contacts').set({ phone: '12345' }).where('id', '=', other).execute();
  await checkAll();
  expect(await pairsOf()).toEqual([pair(one, other, 'rule')]);
});

test('a field cannot be deleted while a rule uses it', async () => {
  const id = await uniqueField('customer');
  const ruleId = await rule(exact('customer'));
  const remove = () => admin(`/auth/api/contact-fields/${id}`, { method: 'DELETE' });
  const use = await (await admin(`/auth/api/contact-fields/${id}/use`)).json();
  expect(use).toMatchObject({ rules: 1, total: 1 });
  expect(await outcome(await remove())).toEqual([409, 'field-in-use']);
  await admin(`${rules}/${ruleId}`, { method: 'DELETE' });
  expect((await remove()).status).toBe(200);
});

test('nothing about a deleted contact stays', async () => {
  await rule(exact('phone'));
  const one = await made({ email: 'a@example.com', phone: '12345' });
  await made({ email: 'b@example.com', phone: '12345' });
  await admin(`/auth/api/contacts/${one}`, { method: 'DELETE' });
  for (const table of ['possibleDuplicates', 'contactMatchKeys'] as const) {
    const left = await db.selectFrom(table).selectAll().where('contactId', '=', one).execute();
    expect(left, table).toEqual([]);
  }
  expect((await list()).total).toBe(0);
});

test('new details change the contact with the same external ID or email address', async () => {
  const first = await save({ email: 'Ada@example.com', firstName: 'Ada', phone: '1' });
  expect(first).toMatchObject({ status: 'added', possibleDuplicates: [] });
  // What is left out stays, and nothing empties a field.
  const second = await save({ email: 'ada@example.com', firstName: 'Ada L.', phone: '' });
  expect(second).toMatchObject({ status: 'updated', id: first.id });
  expect(await read(sure(first.id))).toMatchObject({ firstName: 'Ada L.', phone: null });
  // Without an external ID yet, the contact gets this one.
  const third = await save({ email: 'ada@example.com', externalId: '7' });
  expect(third).toMatchObject({ status: 'updated', id: first.id });
  const fourth = await save({ externalId: '7', email: 'new@example.com', addTags: ['VIP'] });
  expect(fourth).toMatchObject({ status: 'updated', id: first.id });
  expect(await read(sure(first.id))).toMatchObject({ externalId: '7', email: 'new@example.com' });
  // Another external ID is another contact, who can share the address.
  const fifth = await save({ externalId: '8', email: 'new@example.com' });
  expect(fifth).toMatchObject({ status: 'added', possibleDuplicates: [] });
});

test('the timeline shows what new details changed', async () => {
  const { id } = await save({ email: 'ada@example.com', firstName: 'Ada', addTags: ['VIP'] });
  await save({ email: 'ada@example.com', firstName: 'Ada', addTags: ['vip'] });
  const fields = { city: 'Delft' };
  await save({ email: 'ada@example.com', firstName: 'Eva', removeTags: ['VIP'], fields });
  const events = await db
    .selectFrom('contactEvents')
    .select(['kind', 'userName', 'details'])
    .where('contactId', '=', sure(id))
    .orderBy('id')
    .execute();
  // Saving the same details again is nothing that happened.
  expect(events).toEqual([
    { kind: 'contact.added', userName: null, details: {} },
    {
      ...{ kind: 'contact.changed', userName: null },
      details: {
        main: { firstName: ['Ada', 'Eva'] },
        fields: { city: [null, 'Delft'] },
        ...{ addedTags: [], removedTags: ['VIP'], match: { by: 'email' } },
      },
    },
  ]);
});

test('the timeline says why it was this contact, or why another one was added', async () => {
  const rule = {
    action: 'update',
    fields: [{ name: 'phone', match: 'exact', emptyIsSame: false }],
  };
  expect((await admin('/auth/api/duplicates/rules', { json: rule })).status).toBe(201);
  const details = async (id?: string) =>
    (
      await db
        .selectFrom('contactEvents')
        .select('details')
        .where('contactId', '=', sure(id))
        .orderBy('id', 'desc')
        .executeTakeFirstOrThrow()
    ).details;
  const one = await save({ externalId: '1', phone: '1' });
  expect(await details(one.id)).toEqual({});
  await save({ externalId: '1', firstName: 'Ada' });
  expect(await details(one.id)).toMatchObject({ match: { by: 'externalId' } });
  const match = { by: 'rule', fields: ['phone'] };
  expect(await save({ email: 'ada@example.com', phone: '1' })).toMatchObject({ id: one.id });
  expect(await details(one.id)).toMatchObject({
    main: { email: [null, 'ada@example.com'] },
    match,
  });
  // The external ID says that this is someone else, so a person has to look.
  const two = await save({ externalId: '2', phone: '1' });
  expect(two).toMatchObject({ status: 'added', possibleDuplicates: [one.id] });
  expect(await details(two.id)).toEqual({ match });
});

test('both timelines say that someone called two contacts different', async () => {
  const one = await save({ externalId: '1', firstName: 'Ada', lastName: 'Bos' });
  const two = await save({ externalId: '2', firstName: 'Eva' });
  const ids = [sure(one.id), sure(two.id)].toSorted();
  await db
    .insertInto('possibleDuplicates')
    .values({ contactId: sure(ids[0]), otherId: sure(ids[1]), reasons: ['received'] })
    .execute();
  const decide = (different: boolean) =>
    admin('/auth/api/duplicates/different', { method: 'PUT', json: { ids, different } });
  // Saying the same twice is nothing that happened.
  for (const different of [true, true, false]) {
    expect((await decide(different)).status).toBe(200);
  }
  for (const [id, other] of [
    [one.id, 'Eva'],
    [two.id, 'Ada Bos'],
  ]) {
    const { events } = await (await admin(`/auth/api/contacts/${id}/events`)).json();
    const kind = 'contact.different';
    expect(events.slice(0, -1)).toMatchObject([
      { kind, other, userName: 'Admin', details: { different: false } },
      { kind, other, userName: 'Admin', details: { different: true } },
    ]);
  }
});

test('when several contacts share an address, one new contact is for whoever has no ID', async () => {
  const karin = await save({ externalId: '1', email: 'family@example.com' });
  const tom = await save({ externalId: '2', email: 'family@example.com' });
  const unclear = await save({ email: 'family@example.com', firstName: 'Lisa' });
  expect(unclear.status).toBe('added');
  expect(unclear.possibleDuplicates.toSorted()).toEqual([sure(karin.id), sure(tom.id)].toSorted());
  const again = await save({ email: 'family@example.com', firstName: 'Liesbeth' });
  expect(again).toMatchObject({ status: 'updated', id: unclear.id });
  // By hand it is still not possible, and an exception does not go along to another address.
  const byHand = await admin('/auth/api/contacts', { json: { email: 'family@example.com' } });
  expect(await outcome(byHand)).toEqual([409, 'contact-email-taken']);
  await made({ email: 'taken@example.com' });
  expect(await outcome(await change(sure(unclear.id), { email: 'taken@example.com' }))).toEqual([
    ...[409, 'contact-email-taken'],
  ]);
});

test('the ID of one contact with the email address of another changes nothing', async () => {
  const ada = await save({ externalId: '1', email: 'ada@example.com' });
  const bob = await save({ email: 'bob@example.com' });
  const refused = await save({ externalId: '1', email: 'bob@example.com', firstName: 'Bob' });
  expect(refused).toEqual({
    ...{ status: 'refused', problem: 'contact-email-taken', field: 'email' },
    ...{ id: ada.id, possibleDuplicates: [bob.id] },
  });
  expect(await read(sure(ada.id))).toMatchObject({ email: 'ada@example.com', firstName: null });
  // It stays in the list after another change, until someone decides.
  await change(sure(ada.id), { firstName: 'Ada' });
  expect(await pairsOf()).toEqual([pair(sure(ada.id), sure(bob.id), 'received')]);
});

test('a unique field finds one contact, and does not guess between more', async () => {
  await uniqueField('customer');
  const fields = { customer: 'C1' };
  const ada = await save({ email: 'ada@example.com', fields });
  const updated = await save({ firstName: 'Ada', fields });
  expect(updated).toMatchObject({ status: 'updated', id: ada.id });
  const bob = await made({ email: 'bob@example.com', fields });
  const added = await save({ email: 'new@example.com', fields });
  expect(added.status).toBe('added');
  expect(added.possibleDuplicates.toSorted()).toEqual([sure(ada.id), bob].toSorted());
  // The address says who is meant now.
  const again = await save({ email: 'new@example.com', fields });
  expect(again).toMatchObject({ status: 'updated', id: added.id });
  // Without an address or an ID, nobody can be added.
  const refused = await save({ firstName: 'Eve', fields });
  expect(refused).toMatchObject({ status: 'refused', problem: 'contact-not-known' });
  expect(refused.possibleDuplicates).toHaveLength(3);
});

test('the first rule that matches decides', async () => {
  const update = await rule(exact('phone'), 'update');
  const show = await rule(exact('first_name'));
  const ada = await save({ email: 'ada@example.com', firstName: 'Ada', phone: '12345' });
  const same = { email: 'new@example.com', firstName: 'Ada', phone: '12345' };
  const order = (ids: string[]) => admin(`${rules}/order`, { method: 'PUT', json: { ids } });
  await order([show, update]);
  const added = await save(same);
  expect(added).toMatchObject({ status: 'added', possibleDuplicates: [ada.id] });
  await db.deleteFrom('contacts').where('id', '=', sure(added.id)).execute();
  await order([update, show]);
  expect(await save(same)).toMatchObject({ status: 'updated', id: ada.id });
  expect(await read(sure(ada.id))).toMatchObject({ email: 'new@example.com' });
  // Two external IDs are always two contacts.
  await save({ externalId: '1', email: 'new@example.com' });
  const other = await save({ externalId: '2', phone: '12345' });
  expect(other).toMatchObject({ status: 'added', possibleDuplicates: [ada.id] });
});

test('details that do not fit are refused and change nothing', async () => {
  const field = { title: 'Diet', name: 'diet', type: 'text', sensitive: true };
  await admin('/auth/api/contact-fields', { json: field });
  const problem = async (details: object) => {
    const { status, problem, field } = await save(details);
    return [status, problem, field];
  };
  expect(await problem({ email: 'no' })).toEqual(['refused', 'check-input', 'email']);
  expect(await problem({ firstName: 'Ada' })).toEqual(['refused', 'contact-not-known', undefined]);
  const email = 'a@example.com';
  expect(await problem({ email, fields: { birthdate: 'May' } })).toEqual([
    ...['refused', 'field-value', 'birthdate'],
  ]);
  expect(await problem({ email, fields: { diet: 'x' } })).toEqual([
    ...['refused', 'not-allowed', undefined],
  ]);
  const { total } = await db
    .selectFrom('contacts')
    .select(sql<string>`count(*)`.as('total'))
    .executeTakeFirstOrThrow();
  expect(total).toBe('0');
  await save({ email });
  expect(await problem({ email, externalId: 'x' })).toEqual(['updated', undefined, undefined]);
});

test('two systems that send the same person at once add one contact', async () => {
  await rule(exact('phone'), 'update');
  const results = await Promise.all(
    Array.from({ length: 5 }, (_, n) => save({ email: `n${n}@example.com`, phone: '12345' })),
  );
  expect(results.map(({ status }) => status).toSorted()).toEqual([
    ...['added', 'updated', 'updated', 'updated', 'updated'],
  ]);
});

test('a plugin can compare, and its rule waits while the plugin is gone', async () => {
  await db
    .insertInto('duplicateRules')
    .values({
      ...{ action: 'show', position: 1, checkedUntil: null },
      fields: JSON.stringify([{ name: 'city', match: 'test:length', emptyIsSame: false }]),
    })
    .execute();
  const one = await save({ email: 'a@example.com', fields: { city: 'Delft' } });
  const other = await save({ email: 'b@example.com', fields: { city: 'Breda' } });
  expect(other.possibleDuplicates).toEqual([one.id]);
  // The Vocator of this test does not have the plugin.
  const { rules: saved } = await (await admin(rules)).json();
  expect(saved).toMatchObject([{ works: false }]);
});
