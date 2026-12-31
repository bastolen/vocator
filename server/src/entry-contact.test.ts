import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { NewContactDetails } from '@vocator/plugin-kit/server';

import { formAfter, formTexts, type FormBlock, type FormContent } from './form-content.ts';
import { saveContact } from './save-contact.ts';
import { sure } from './sure.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

/** Which contact an entry goes to. The API says it right away. */

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  app = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Website', [
    ...['entries.send', 'entries.view', 'forms.view'],
  ]);
});
beforeEach(async () => {
  await sql`truncate forms, contacts, tags cascade`.execute(db);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

const question = (name: string, field: string, more = {}) =>
  ({ ...{ id: name, type: 'text', title: name, name, field }, ...more }) as unknown as FormBlock;
const blocks = [
  question('who', 'vocatorId', { type: 'hidden' }),
  question('number', 'external_id'),
  question('email', 'email', { type: 'email' }),
  question('first', 'first_name'),
  question('phone', 'phone', { type: 'phone' }),
  { id: 'news', type: 'consent', title: 'News', name: 'news', marketing: true } as FormBlock,
];

async function publish() {
  const content: FormContent = { format: 1, blocks, texts: formTexts.en, after: formAfter.en };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Contact', draft: content, published: content },
      ...{ revision: 'a', publishedRevision: 'a', publishedAt: new Date() },
      ...{ createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** Sends the form, and gives the ID of the contact. */
async function send(form: string, answers: object) {
  const { status, json } = await app('POST', `/forms/${form}/entries`, { answers });
  expect(status, JSON.stringify(json)).toBe(201);
  const { contactId, problem, whyNotKept } = await db
    .selectFrom('formEntries')
    .select(['contactId', 'problem', 'whyNotKept'])
    .where('id', '=', json.id)
    .executeTakeFirstOrThrow();
  expect([contactId, problem]).toEqual([json.contactId, null]);
  return { id: sure(contactId), entry: json.id as string, why: whyNotKept };
}
const add = async (details: NewContactDetails) =>
  sure((await saveContact(db, details, { fieldTypes: new Map(), ways: new Map() })).id);
const read = (id: string) =>
  db.selectFrom('contacts').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const count = async () => (await db.selectFrom('contacts').select('id').execute()).length;
const eventsOf = (contactId: string) =>
  db
    .selectFrom('contactEvents')
    .select(['kind', 'details'])
    .where('contactId', '=', contactId)
    .orderBy('at')
    .execute();
const pairs = () =>
  db.selectFrom('possibleDuplicates').select(['contactId', 'otherId', 'reasons']).execute();

test('without anything that says who it is, every entry adds an anonymous contact', async () => {
  const form = await publish();
  const one = await send(form, { first: 'Robin', phone: '010 123', news: true });
  const other = await send(form, { first: 'Robin', phone: '010 123' });
  expect(other.id).not.toBe(one.id);
  expect(await read(one.id)).toMatchObject({ known: false, firstName: 'Robin', phone: '010 123' });
  // The consent stays with the entry.
  expect((await eventsOf(one.id)).map(({ kind }) => kind)).toEqual(['contact.added', 'form.sent']);
});

test('the Vocator ID decides before everything else', async () => {
  const form = await publish();
  const eva = await add({ email: 'eva@example.com', firstName: 'Eva' });
  const sent = await send(form, { who: eva.toUpperCase(), email: 'New@example.com', first: 'E.' });
  expect(sent).toMatchObject({ id: eva, why: {} });
  expect(await read(eva)).toMatchObject({ email: 'new@example.com', firstName: 'E.' });
  expect((await eventsOf(eva)).at(-1)).toMatchObject({
    ...{ kind: 'form.sent', details: { match: { by: 'id' } } },
  });
});

test('nobody gets the email address or external ID of someone else', async () => {
  const form = await publish();
  const eva = await add({ email: 'eva@example.com' });
  const tom = await add({ email: 'tom@example.com', externalId: '7' });
  const byEmail = await send(form, { who: eva, email: 'tom@example.com', first: 'Eva' });
  expect(byEmail).toMatchObject({ id: eva, why: { email: 'other-contact' } });
  const byNumber = await send(form, { who: eva, number: '7' });
  expect(byNumber).toMatchObject({ id: eva, why: { number: 'other-contact' } });
  expect(await read(eva)).toMatchObject({
    ...{ email: 'eva@example.com', externalId: null, firstName: 'Eva' },
  });
  expect(await read(tom)).toMatchObject({ email: 'tom@example.com', externalId: '7' });
  const [contactId, otherId] = [eva, tom].sort();
  expect(await pairs()).toMatchObject([{ contactId, otherId, reasons: ['received'] }]);

  const path = `/auth/api/forms/${form}/entries/${byEmail.entry}`;
  const { answers } = await (await admin(path)).json();
  expect(answers.find(({ name }: { name: string }) => name === 'email')).toMatchObject({
    ...{ notKept: true, whyNotKept: 'other-contact' },
  });
});

test('the external ID decides before the email address', async () => {
  const form = await publish();
  const eva = await add({ externalId: '1' });
  await add({ email: 'tom@example.com' });
  const sent = await send(form, { number: '1', email: 'tom@example.com' });
  expect(sent).toMatchObject({ id: eva, why: { email: 'other-contact' } });
  expect(await pairs()).toHaveLength(1);
});

test('an ID that nobody has counts as not filled in', async () => {
  const form = await publish();
  const eva = await add({ email: 'eva@example.com' });
  for (const who of [crypto.randomUUID(), 'nonsense']) {
    expect(await send(form, { who, email: 'eva@example.com' })).toMatchObject({
      ...{ id: eva, why: { who: 'unknown' } },
    });
  }
  const { id, why } = await send(form, { who: crypto.randomUUID() });
  expect([why, (await read(id)).known]).toEqual([{ who: 'unknown' }, false]);
});

test('an external ID that two contacts share says nothing', async () => {
  const form = await publish();
  const values = { externalId: '9', sharedExternalId: '9' };
  await db.insertInto('contacts').values([values, values]).execute();
  const eva = await add({ email: 'eva@example.com' });
  expect(await send(form, { number: '9', email: 'eva@example.com' })).toMatchObject({
    ...{ id: eva, why: { number: 'shared' } },
  });
  const { id, why } = await send(form, { number: '9' });
  expect([why, (await read(id)).known]).toEqual([{ number: 'shared' }, false]);
});

test('an anonymous contact becomes normal with an email address', async () => {
  const form = await publish();
  const { id } = await send(form, { first: 'Robin' });
  expect((await send(form, { who: id, phone: '010 123' })).id).toBe(id);
  expect(await read(id)).toMatchObject({ known: false, firstName: 'Robin', phone: '010 123' });
  expect((await send(form, { who: id, email: 'robin@example.com' })).id).toBe(id);
  expect(await read(id)).toMatchObject({ known: true, email: 'robin@example.com' });
  expect(await count()).toBe(1);
});

test('an anonymous contact becomes part of who has the email address', async () => {
  const form = await publish();
  const tom = await add({ email: 'tom@example.com', firstName: 'Tom' });
  const first = await send(form, { first: 'Tommy', phone: '010 123' });
  await db
    .updateTable('contacts')
    .set({ blockedAt: new Date(), blockedReason: 'Asked for it' })
    .where('id', '=', first.id)
    .execute();
  const second = await send(form, { who: first.id, email: 'tom@example.com' });
  expect(second.id).toBe(tom);
  // What he had already stays, and the rest comes along.
  expect(await read(tom)).toMatchObject({
    ...{ firstName: 'Tom', phone: '010 123', blockedReason: 'Asked for it' },
  });
  const entries = await db.selectFrom('formEntries').select('contactId').execute();
  expect(entries).toEqual([{ contactId: tom }, { contactId: tom }]);
  const events = await eventsOf(tom);
  expect(events.filter(({ kind }) => kind === 'contact.added')).toHaveLength(1);
  expect(events.at(-1)).toMatchObject({
    kind: 'contact.merged',
    details: {
      ...{ wasAnonymous: true, form: { name: 'Contact' }, main: { phone: [null, '010 123'] } },
      notKept: { main: { firstName: 'Tommy' } },
    },
  });
  // Another system can go on with the ID that it has.
  expect((await send(form, { who: first.id, first: 'T.' })).id).toBe(tom);
  expect(await count()).toBe(1);
});

test('an app always gets the ID, but not the contact', async () => {
  const form = await publish();
  const { id, entry } = await send(form, { first: 'Robin' });
  const { json } = await app('GET', `/forms/${form}/entries/${entry}`);
  expect(json.contactId).toBe(id);
  expect((await app('GET', `/contacts/${id}`)).status).toBe(403);
});

test('the list of the API only has anonymous contacts when an app asks for them', async () => {
  const reader = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Reader', [
    'contacts.view',
  ]);
  await add({ email: 'eva@example.com' });
  const { id } = await send(await publish(), { first: 'Robin' });
  expect((await reader('GET', '/contacts')).json.data).toMatchObject([{ anonymous: false }]);
  expect((await reader('GET', '/contacts?anonymous=true')).json.data).toMatchObject([
    { anonymous: false },
    { id, anonymous: true },
  ]);
});
