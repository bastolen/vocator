import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { formAfter, formTexts, type FormBlock, type FormContent } from './form-content.ts';
import { sure } from './sure.ts';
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
/** One for each thing that an app can do with forms. */
let website: TestApp;
let builder: TestApp;
let report: TestApp;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  const at = { db, publicUrl: vocator.publicUrl };
  website = await makeTestApp(at, 'Website', ['entries.send']);
  builder = await makeTestApp(at, 'Builder', ['forms.view']);
  report = await makeTestApp(at, 'Report', ['forms.view', 'entries.view', 'contacts.view']);
});
beforeEach(async () => {
  await sql`truncate forms, contacts, tags cascade`.execute(db);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

const question = (block: object) =>
  ({ id: (block as { name: string }).name, title: 'Question', ...block }) as unknown as FormBlock;
const options = [
  { label: 'Pottery', value: 'pottery' },
  { label: 'Painting', value: 'painting' },
];
const email = question({ type: 'email', name: 'email', required: true, field: 'email' });
const course = question({ type: 'radio', name: 'course', options });
const level = question({
  ...{ type: 'text', name: 'level', required: true },
  showIf: { match: 'all', rules: [{ on: 'course', is: 'any', value: ['pottery'] }] },
});
const terms = question({ type: 'consent', name: 'terms', title: 'I agree', checked: true });

async function publish(blocks: FormBlock[], more: Partial<FormContent> = {}) {
  const content: FormContent = {
    ...{ format: 1, blocks, texts: formTexts.en, after: formAfter.en, ...more },
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Brochure', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
const send = (id: string, answers: object, more = {}, headers = {}) =>
  website('POST', `/forms/${id}/entries`, { answers, ...more }, headers);
const entriesOf = (id: string) =>
  db.selectFrom('formEntries').selectAll().where('formId', '=', id).orderBy('id').execute();

test('gives a published form with its steps, conditions and texts', async () => {
  const step = { id: 'next', type: 'step' } as FormBlock;
  const group = { id: 'more', type: 'section', blocks: [terms] } as unknown as FormBlock;
  const id = await publish([email, course, step, level, group], {
    sending: { text: 'Please wait' },
    actions: [{ id: 'a', type: 'tags', add: ['Secret plan'], remove: [] }],
  });
  const { status, json } = await builder('GET', `/forms/${id}`);
  expect(status, JSON.stringify(json)).toBe(200);
  expect(json).toMatchObject({
    ...{ id, name: 'Brochure', language: 'en', texts: { submit: 'Send' } },
    after: { type: 'message', text: formAfter.en.text, link: null },
    sending: { text: 'Please wait' },
    steps: [
      {
        blocks: [
          { type: 'email', name: 'email', required: true, answer: 'text' },
          { type: 'radio', name: 'course', required: false, answer: 'text', options },
        ],
      },
      {
        blocks: [
          {
            ...{ name: 'level', maxLength: 500 },
            showIf: {
              match: 'all',
              rules: [{ name: 'course', kind: 'choice', is: 'any', value: ['pottery'] }],
            },
          },
          { type: 'group', blocks: [{ name: 'terms', answer: 'boolean', checked: true }] },
        ],
      },
    ],
  });
  // What happens after sending, and where answers go, is only for colleagues.
  expect(JSON.stringify(json)).not.toMatch(/Secret plan|"field"/);
});

test('only gives forms that are published', async () => {
  const id = await publish([email]);
  const draft = await publish([email]);
  await db
    .updateTable('forms')
    .set({ published: null, publishedRevision: null, publishedAt: null })
    .where('id', '=', draft)
    .execute();
  const { json } = await builder('GET', '/forms');
  expect(json.data.map((form: { id: string }) => form.id)).toEqual([id]);
  for (const sent of [builder('GET', `/forms/${draft}`), send(draft, {})]) {
    expect(await sent).toMatchObject({ status: 404, json: { code: 'no-form' } });
  }
});

test('an entry goes to a contact, and the timeline names the app', async () => {
  const id = await publish([email, course, terms], {
    actions: [{ id: 'a', type: 'tags', add: ['Brochure'], remove: [] }],
  });
  const answers = { email: 'eva@example.com', course: 'pottery', terms: true };
  const page = 'https://www.example.com/courses?utm_source=news&name=Eva';
  const { status, json } = await send(id, answers, { address: '203.0.113.7', page });
  expect(status, JSON.stringify(json)).toBe(201);
  expect(json.after).toEqual({ type: 'message', text: formAfter.en.text, link: null });
  const [entry] = await entriesOf(id);
  expect(entry).toMatchObject({
    ...{ id: json.id, answers, labels: { course: 'Pottery' }, spam: null, address: '203.0.113.7' },
    ...{ page: 'https://www.example.com/courses', utm: { utm_source: 'news' } },
    app: { name: 'Website' },
  });
  const { contactId } = sure(entry);
  expect(contactId).not.toBeNull();
  const events = await db.selectFrom('contactEvents').selectAll().execute();
  expect(events.find(({ kind }) => kind === 'form.sent')).toMatchObject({
    contactId,
    details: { form: { entry: json.id }, app: { name: 'Website' } },
  });
  const tags = await db.selectFrom('contactTags').selectAll().execute();
  expect(tags).toHaveLength(1);
  const counted = await db.selectFrom('formCounts').selectAll().execute();
  expect(counted).toMatchObject([{ sent: 1, seen: 1, started: 1 }]);
  const shown = await (await admin(`/auth/api/forms/${id}/entries/${json.id}`)).json();
  expect(shown.app.name).toBe('Website');
});

test('an app cannot fill in a contact field more than the form does', async () => {
  const id = await publish([email]);
  const { status } = await send(
    id,
    { email: 'eva@example.com' },
    { fields: { first_name: 'Eva' } },
  );
  expect(status).toBe(422);
});

test('without the address of the visitor, the entry has the one of the server', async () => {
  const id = await publish([email]);
  await send(id, { email: 'eva@example.com' });
  expect(sure((await entriesOf(id))[0]).address).toMatch(/127\.0\.0\.1|::1/);
  expect((await send(id, { email: 'eva@example.com' }, { address: 'home' })).status).toBe(422);
});

test('an error says which question it is about, and saves nothing', async () => {
  const count = question({ type: 'number', name: 'count' });
  const id = await publish([email, course, level, terms, count]);
  const errorsOf = async (answers: object) => {
    const { status, json } = await send(id, answers);
    expect([status, json.code]).toEqual([422, 'check-input']);
    return Object.fromEntries(
      json.errors.map(({ field, message }: Record<string, string>) => [field, message]),
    );
  };
  expect(await errorsOf({ email: 'eva', course: 'pottery' })).toEqual({
    'answers.email': formTexts.en.email,
    'answers.level': formTexts.en.required,
  });
  // What a browser never sends.
  expect(
    await errorsOf({
      email: 'eva@example.com',
      course: 'dance',
      terms: 'false',
      count: [1],
      age: 3,
    }),
  ).toMatchObject({ 'answers.count': expect.anything() });
  expect(
    await errorsOf({ email: 'eva@example.com', course: 'dance', terms: 'false', age: 3 }),
  ).toEqual({
    'answers.course': 'This is not one of the options.',
    'answers.terms': 'Send true or false.',
    'answers.age': 'The published form has no question with this name.',
  });
  expect(await entriesOf(id)).toEqual([]);
  // A question that is not there because of its condition needs no answer.
  expect((await send(id, { email: 'eva@example.com', course: 'painting' })).status).toBe(201);
});

test('the same Idempotency-Key makes one entry, and without one there are two', async () => {
  const id = await publish([email]);
  const answers = { email: 'eva@example.com' };
  const headers = { 'Idempotency-Key': crypto.randomUUID() };
  const [first, second] = [
    await send(id, answers, {}, headers),
    await send(id, answers, {}, headers),
  ];
  expect(second.json).toEqual(first.json);
  expect(await entriesOf(id)).toHaveLength(1);
  await send(id, answers);
  await send(id, answers);
  expect(await entriesOf(id)).toHaveLength(3);
});

test('many entries do not count for the limit of the app, and are no spam', async () => {
  const id = await publish([email]);
  await db.updateTable('apps').set({ perMinute: 2 }).where('name', '=', 'Website').execute();
  for (let at = 0; at < 8; at++) {
    expect((await send(id, { email: `eva${at}@example.com` })).status).toBe(201);
  }
  expect((await entriesOf(id)).every(({ spam }) => spam === null)).toBe(true);
  await db.updateTable('apps').set({ perMinute: 6000 }).where('name', '=', 'Website').execute();
});

test('sending and reading each need their own permission', async () => {
  const id = await publish([email]);
  const refused = { status: 403, json: { code: 'not-allowed' } };
  expect(await website('GET', `/forms/${id}/entries`)).toMatchObject(refused);
  expect(await website('GET', `/forms/${id}`)).toMatchObject(refused);
  expect(await builder('GET', `/forms/${id}/entries`)).toMatchObject(refused);
  expect(await report('POST', `/forms/${id}/entries`, { answers: {} })).toMatchObject(refused);
});

test('gives entries with the address, and hides answers for sensitive fields', async () => {
  const field = { title: 'Diet', name: 'diet', type: 'text', sensitive: true };
  expect((await admin('/auth/api/contact-fields', { json: field })).status).toBe(201);
  const diet = question({ type: 'text', name: 'diet', field: 'diet' });
  const id = await publish([email, course, diet]);
  const answers = { email: 'eva@example.com', course: 'pottery', diet: 'No nuts' };
  const { json: sent } = await send(id, answers, { address: '203.0.113.7' });
  await db
    .insertInto('formEntries')
    .values({
      ...{ formId: id, visit: 'spam', answers: { email: 'a@example.com' }, labels: {} },
      ...{ consents: {}, fields: {}, utm: {}, spam: ['trap'] },
    } as never)
    .execute();
  const { json } = await report('GET', `/forms/${id}/entries`);
  expect(json.data).toMatchObject([
    {
      ...{ id: sent.id, labels: { course: 'Pottery' }, hiddenAnswers: ['diet'], spam: false },
      ...{ address: '203.0.113.7', app: { name: 'Website' }, contactId: expect.any(String) },
    },
  ]);
  expect(json.data[0].answers).toEqual({ email: 'eva@example.com', course: 'pottery' });
  expect((await report('GET', `/forms/${id}/entries?spam=true`)).json.data).toMatchObject([
    { spam: true, app: null },
  ]);
  const later = new Date(Date.now() + 60_000).toISOString();
  expect((await report('GET', `/forms/${id}/entries?since=${later}`)).json.data).toEqual([]);
  expect((await report('GET', `/forms/${id}/entries/${sent.id}`)).json).toEqual(json.data[0]);
  expect(await report('GET', `/forms/${id}/entries/${crypto.randomUUID()}`)).toMatchObject({
    ...{ status: 404, json: { code: 'no-entry' } },
  });
});

test('a box for marketing emails subscribes someone again, also through an app', async () => {
  const news = question({
    type: 'consent',
    name: 'news',
    title: 'Keep me posted',
    marketing: true,
  });
  const id = await publish([email, news]);
  await send(id, { email: 'eva@example.com' });
  await db.updateTable('contacts').set({ unsubscribedAt: new Date() }).execute();
  const { status, json } = await send(id, { email: 'eva@example.com', news: true });
  expect(status, JSON.stringify(json)).toBe(201);
  const contact = await db
    .selectFrom('contacts')
    .select('unsubscribedAt')
    .executeTakeFirstOrThrow();
  expect(contact.unsubscribedAt).toBeNull();
  const event = await db
    .selectFrom('contactEvents')
    .select('details')
    .where('kind', '=', 'contact.subscribed')
    .executeTakeFirstOrThrow();
  expect(event.details).toMatchObject({ why: 'Keep me posted', app: { name: 'Website' } });
  const { json: read } = await report('GET', `/forms/${id}/entries/${json.id}`);
  expect(read.consents.news).toEqual({ text: 'Keep me posted', checked: false, marketing: true });
});
