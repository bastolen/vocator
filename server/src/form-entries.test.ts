import { createHash } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { formAfter, formTexts, type FormBlock, type FormContent } from './form-content.ts';
import { createSpamChecks, createVisits, networkOf, pageOf } from './form-visits.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, testSecret, type Send } from './testing.ts';
import { setContactable } from './unsubscribing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const rights: Permissions = {
  ...{ 'forms.view': 'all', 'forms.edit': 'all', 'forms.delete': 'all' },
  ...{ 'entries.view': 'all', 'entries.edit': 'all', 'entries.delete': 'all' },
  ...{ 'contacts.view': 'all', 'contacts.edit': 'all', 'contacts.delete': 'all' },
};

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});
beforeEach(async () => {
  vi.useRealTimers();
  await db.deleteFrom('formEntries').execute();
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

async function json(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}

const question = <const Block extends object>(block: Block) =>
  ({ id: (block as { name: string }).name, title: 'Question', ...block }) as unknown as FormBlock;
const email = question({
  type: 'email',
  name: 'email',
  title: 'Your email',
  field: 'email',
  required: true,
});
const firstName = question({ type: 'text', name: 'first_name', field: 'first_name' });
const course = question({
  ...{ type: 'dropdown', name: 'course' },
  options: [
    { label: 'Pottery for all', value: 'pottery' },
    { label: 'Drawing', value: 'drawing' },
  ],
});

/** Makes a form that is published, straight in the database. */
async function publish(
  blocks: FormBlock[],
  more: Partial<FormContent> = {},
  name = 'Internal name',
) {
  const content: FormContent = {
    ...{ format: 1, blocks, texts: formTexts.en, after: formAfter.en },
    ...more,
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name, draft: content, published: content, revision: 'a', publishedRevision: 'a' },
      ...{ publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

const visitor = (init: RequestInit = {}): RequestInit => ({ redirect: 'manual', ...init });
const open = async (id: string, query = '', headers: Record<string, string> = {}) =>
  fetch(`${vocator.publicUrl}/e/forms/${id}${query}`, visitor({ headers }));

/** A token as if someone opened the form some time ago. */
function opened(id: string, seconds = 60, referer?: string) {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now - seconds * 1000);
  const visit = createVisits(testSecret).open(id, referer);
  clock.mockRestore();
  return visit;
}

function solve(puzzle: string) {
  for (let number = 0; ; number++) {
    if (createHash('sha256').update(`${puzzle}.${number}`).digest().readUInt16BE() === 0) {
      return String(number);
    }
  }
}

let visitors = 0;
interface Post {
  visit?: { token: string; puzzle: string };
  /** Whether it goes as the script sends it. */
  script?: boolean;
  address?: string;
}
async function post(
  id: string,
  answers: Record<string, string | string[]>,
  { visit = opened(id), script = false, address = `198.51.100.${++visitors % 250}` }: Post = {},
) {
  const body = new URLSearchParams({ _token: visit.token });
  if (script) {
    body.set('_proof', solve(visit.puzzle));
  }
  for (const [name, value] of Object.entries(answers)) {
    for (const one of [value].flat()) {
      body.append(name, one);
    }
  }
  return fetch(
    `${vocator.publicUrl}/e/forms/${id}`,
    visitor({
      ...{ method: 'POST', body },
      headers: { 'X-Forwarded-For': address, ...(script && { 'Vocator-Form': 'script' }) },
    }),
  );
}

const entriesOf = (id: string) =>
  db.selectFrom('formEntries').selectAll().where('formId', '=', id).orderBy('id').execute();
const contact = (address: string) =>
  db.selectFrom('contacts').selectAll().where('email', '=', address).executeTakeFirst();
const eventsOf = async (id: string) =>
  (await json(send(`/auth/api/contacts/${id}/events`))).events as Json[];
const search = (id: string, more = {}, by = send) =>
  json(by(`/auth/api/forms/${id}/entries/search`, { json: more }));

test('visitors only get a published form, and never its internal name', async () => {
  const id = await publish([
    question({ type: 'heading', name: 'h', level: 2, text: 'Sign <up>' }),
    email,
  ]);
  const response = await open(id);
  const html = await response.text();
  expect(response.status).toBe(200);
  expect(html).toContain('<title>Sign &lt;up&gt;</title>');
  expect(html).toContain('<html lang="en" dir="ltr">');
  expect(html).not.toContain('Internal name');
  expect(response.headers.get('Content-Security-Policy')).toContain('frame-ancestors *');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.getSetCookie()).toEqual([]);

  await db
    .updateTable('forms')
    .set({ published: null, publishedRevision: null, publishedAt: null })
    .where('id', '=', id)
    .execute();
  expect((await open(id)).status).toBe(404);
  expect((await open(crypto.randomUUID())).status).toBe(404);
  expect((await open('nothing')).status).toBe(404);
});

test('a website can fill in answers, but cannot give consent', async () => {
  const id = await publish([
    email,
    question({ type: 'hidden', name: 'campaign', default: 'spring' }),
    question({ type: 'consent', name: 'news' }),
  ]);
  const html = await (
    await open(id, '?campaign=%22%3E%3Cscript%3E&news=yes&email=ada@example.com')
  ).text();
  expect(html).toContain('name="campaign" value="&quot;&gt;&lt;script&gt;"');
  expect(html).toContain('value="ada@example.com"');
  expect(html).not.toContain(' checked');
  expect(await (await open(id)).text()).toContain('name="campaign" value="spring"');
});

test('an entry adds a contact, and the next one changes it', async () => {
  const id = await publish([email, firstName, course]);
  const done = await post(id, { email: 'Ada@Example.com', first_name: 'Ada', course: 'pottery' });
  expect(done.status).toBe(200);
  expect(await done.text()).toContain('Thank you. We received your answers.');
  const [entry] = await entriesOf(id);
  expect(entry).toMatchObject({
    answers: { email: 'ada@example.com', first_name: 'Ada', course: 'pottery' },
    ...{ labels: { course: 'Pottery for all' }, spam: null, problem: null },
    address: expect.stringMatching(/^198\.51\.100\./),
  });
  const ada = sure(await contact('ada@example.com'));
  expect(sure(entry).contactId).toBe(ada.id);
  expect(ada).toMatchObject({ firstName: 'Ada', createdBy: null, ownerId: null });
  expect(ada.activeAt).not.toBeNull();

  // An empty answer replaces nothing, and a new one does.
  await post(id, { email: 'ada@example.com', first_name: '' });
  expect(sure(await contact('ada@example.com')).firstName).toBe('Ada');
  await post(id, { email: 'ada@example.com', first_name: 'Augusta' });
  expect(sure(await contact('ada@example.com')).firstName).toBe('Augusta');

  const events = await eventsOf(ada.id);
  expect(events.map(({ kind }) => kind)).toEqual([
    ...['form.sent', 'form.sent', 'form.sent', 'contact.added'],
  ]);
  expect(events[0]).toMatchObject({
    details: { form: { id, name: 'Internal name' }, main: { firstName: ['Ada', 'Augusta'] } },
    ...{ userName: null, answers: [{ name: 'email' }, { name: 'first_name', value: 'Augusta' }] },
  });
  expect(JSON.stringify(events)).not.toContain('198.51.100');
  expect(events[3].details.form.name).toBe('Internal name');

  // Without the permission for entries, the timeline only says which form it was.
  const reader = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const seen = await json(reader(`/auth/api/contacts/${ada.id}/events?only=forms`));
  expect(seen.counts.forms).toBe(3);
  expect(seen.events[0].details.form).toEqual({ name: 'Internal name' });
  expect(seen.events[0].answers).toBeUndefined();
});

test('an answer that is not right comes back with the other answers', async () => {
  const id = await publish([
    { ...email, error: undefined } as FormBlock,
    question({ type: 'number', name: 'people', title: 'How many?', least: 1, most: 12 }),
    question({ type: 'long-text', name: 'message', maxLength: 5 }),
    course,
  ]);
  const wrong = await post(id, { email: 'ada', people: '13', message: 'a\r\nb<', course: 'other' });
  const html = await wrong.text();
  expect(wrong.status).toBe(422);
  expect(html).toContain('Some answers are not right yet:');
  expect(html).toContain('<a href="#q-email">Your email</a>: Fill in an email address');
  expect(html).toContain('Fill in 12 or less.');
  expect(html).toContain('value="13"');
  expect(html).toContain('a\r\nb&lt;');
  expect(html).not.toContain('Use at most');
  expect(await entriesOf(id)).toEqual([]);

  const empty = await (await post(id, {}, { script: true })).json();
  expect(empty.html).toContain('Fill in this question.');
});

test('someone without an email address or ID becomes an anonymous contact', async () => {
  const id = await publish([firstName, course]);
  expect((await post(id, { first_name: 'Nobody', course: 'drawing' })).status).toBe(200);
  const [entry] = await entriesOf(id);
  const contactId = sure(sure(entry).contactId);
  const { entries } = await search(id);
  expect(entries).toMatchObject([{ hasContact: true, contact: { id: contactId, name: 'Nobody' } }]);
  expect((await eventsOf(contactId)).map(({ kind }) => kind)).toEqual([
    ...['form.sent', 'contact.added'],
  ]);
  const read = async () =>
    db.selectFrom('contacts').select('known').where('id', '=', contactId).execute();
  expect(await read()).toEqual([{ known: false }]);

  // It goes together with its entry.
  const path = `/auth/api/forms/${id}/entries/${sure(entry).id}`;
  await json(send(path, { method: 'DELETE' }));
  expect(await read()).toEqual([]);
});

test('an anonymous contact stays after its last entry when a colleague did something with it', async () => {
  const id = await publish([firstName]);
  const names = ['Plain', 'Note', 'Owner', 'Twice'];
  for (const name of names) {
    await post(id, { first_name: name });
  }
  const [, note, owner, twice] = (await entriesOf(id)).map(({ contactId }) => sure(contactId));
  await json(send(`/auth/api/contacts/${note}/notes`, { json: { text: 'Called' } }), 201);
  const { id: userId } = await db.selectFrom('users').select('id').executeTakeFirstOrThrow();
  await db.updateTable('contacts').set({ ownerId: userId }).where('id', '=', sure(owner)).execute();
  // This one also has an entry of another form.
  const other = await publish([firstName]);
  await post(other, { first_name: 'Other' });
  await db
    .updateTable('formEntries')
    .set({ contactId: twice })
    .where('formId', '=', other)
    .execute();
  await json(send(`/auth/api/forms/${id}`, { method: 'DELETE' }));
  await json(send(`/auth/api/bin/form/${id}`, { method: 'DELETE' }));
  const left = await db
    .selectFrom('contacts')
    .select('firstName')
    .where('known', '=', false)
    .where('firstName', 'in', names)
    .orderBy('id')
    .execute();
  expect(left.map(({ firstName }) => firstName)).toEqual(['Note', 'Owner', 'Twice']);
});

test('an answer that the contact field cannot take stays with the entry', async () => {
  await db
    .insertInto('contactFields')
    .values({
      ...{ name: 'level', title: 'Level', type: 'choice', required: true },
      options: JSON.stringify([{ label: 'Pottery', value: 'pottery' }]),
      groupId: (await db.selectFrom('contactFieldGroups').select('id').executeTakeFirstOrThrow())
        .id,
    } as never)
    .execute();
  const id = await publish([email, { ...course, field: 'level' } as FormBlock]);
  await post(id, { email: 'one@example.com', course: 'pottery' });
  await post(id, { email: 'one@example.com', course: 'drawing' });
  expect(sure(await contact('one@example.com')).fields).toEqual({ level: 'pottery' });
  expect((await entriesOf(id)).map(({ notKept }) => notKept)).toEqual([[], ['course']]);
  // A visitor cannot know that colleagues want this field to be filled in.
  await post(id, { email: 'two@example.com' });
  expect(await contact('two@example.com')).toBeDefined();
});

test('consent keeps what someone agreed to', async () => {
  const consent = {
    ...{ type: 'consent', name: 'news', title: 'Send me news', linkText: 'Privacy' },
    ...{ link: 'https://example.com/privacy', checked: true },
  } as const;
  const id = await publish([email, question(consent)]);
  await post(id, { email: 'yes@example.com', news: 'yes' });
  await post(id, { email: 'no@example.com' });
  const [yes, no] = await entriesOf(id);
  expect(sure(yes).consents).toEqual({
    news: {
      ...{ text: 'Send me news', linkText: 'Privacy' },
      ...{ link: 'https://example.com/privacy', checked: true },
    },
  });
  expect([sure(no).answers.news, sure(no).consents]).toEqual([false, {}]);
});

test('the entry says which page it came from, without personal details', async () => {
  const id = await publish([email]);
  const referer = 'https://school.example/open-day?email=ada@example.com&utm_source=news#x';
  await post(id, { email: 'ada@example.com' }, { visit: opened(id, 60, referer) });
  expect(await entriesOf(id)).toMatchObject([
    { page: 'https://school.example/open-day', utm: { utm_source: 'news' } },
  ]);
  expect(pageOf('javascript:alert(1)')).toEqual({ utm: {} });
});

test('suspected spam changes no contact, until someone says that it is not', async () => {
  const id = await publish([email, firstName]);
  const answers = { first_name: 'Bot' };
  const trap = { ...answers, email: 'trap@example.com', 'contact-url': 'https://spam.example' };
  const seen = await post(id, trap);
  // A bot gets the same answer as everyone else.
  expect(await seen.text()).toContain('Thank you');
  await post(id, { ...answers, email: 'fast@example.com' }, { visit: opened(id, 1) });
  await post(id, { ...answers, email: 'slow@example.com' }, { visit: opened(id, 3) });
  await post(
    id,
    { ...answers, email: 'script@example.com' },
    { visit: opened(id, 3), script: true },
  );
  await post(id, { ...answers, email: 'proof@example.com', _proof: 'nothing' });
  expect((await entriesOf(id)).map(({ spam }) => spam)).toEqual([
    ...[['trap'], ['fast'], ['fast'], null, ['puzzle']],
  ]);
  expect(await contact('trap@example.com')).toBeUndefined();
  expect(await contact('script@example.com')).toBeDefined();

  const { entries, counts } = await search(id, { spam: true, down: false });
  expect(counts).toEqual({ entries: 1, spam: 4 });
  const path = `/auth/api/forms/${id}/entries/${entries[0].id}`;
  await json(send(`${path}/not-spam`, { method: 'POST' }));
  expect(await contact('trap@example.com')).toMatchObject({ firstName: 'Bot' });
  expect(await json(send(path))).toMatchObject({ spam: null, contact: { name: 'Bot' } });
  // The second time there is nothing left to do.
  expect((await send(`${path}/not-spam`, { method: 'POST' })).status).toBe(404);
});

test('many entries from one address are suspected, also with IPv6', async () => {
  const id = await publish([email]);
  for (let number = 0; number < 7; number++) {
    await post(id, { email: `${number}@example.com` }, { address: `2001:db8::${number}` });
  }
  await post(id, { email: 'other@example.com' }, { address: '2001:db8:1::1' });
  expect((await entriesOf(id)).map(({ spam }) => spam)).toEqual([
    ...[null, null, null, null, null, ['many'], ['many'], null],
  ]);
  expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
  expect(networkOf('192.0.2.1')).toBe('192.0.2.1');
});

test('sending the same form more than once gives one entry, and another token gives none', async () => {
  const [id, other] = [await publish([email]), await publish([email])];
  const visit = opened(id);
  const answers = { email: 'twice@example.com' };
  const atOnce = Array.from({ length: 8 }, (_, at) =>
    post(id, answers, { visit, script: at % 2 === 0 }),
  );
  const statuses = (await Promise.all(atOnce)).map(({ status }) => status);
  expect(new Set(statuses)).toEqual(new Set([200]));
  expect(await entriesOf(id)).toHaveLength(1);
  // Such as after an answer that never arrived.
  expect((await post(id, answers, { visit })).status).toBe(200);
  // Other answers are not lost without anyone knowing.
  const changed = await post(id, { email: 'changed@example.com' }, { visit });
  expect(changed.status).toBe(409);
  expect(await changed.text()).toContain('value="changed@example.com"');
  expect(await entriesOf(id)).toHaveLength(1);

  const old = opened(id, 25 * 60 * 60);
  for (const visit of [opened(other), old, { token: `${old.token}x`, puzzle: '' }]) {
    const refused = await post(id, answers, { visit });
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain('Sending did not work.');
  }
  expect(await entriesOf(id)).toHaveLength(1);

  // Someone who opens the form again can send the same once more.
  expect((await post(id, answers)).status).toBe(200);
  expect(await entriesOf(id)).toHaveLength(2);
});

test('after sending, a form can go to another page', async () => {
  const after = { type: 'page', text: '', link: 'https://school.example/thanks?a=1' } as const;
  const id = await publish([email], { after });
  const shown = await open(id);
  expect(shown.headers.get('Content-Security-Policy')).toContain(
    "form-action 'self' https://school.example;",
  );
  expect(await shown.text()).toContain('target="_top"');
  const plain = await post(id, { email: 'ada@example.com' });
  expect([plain.status, plain.headers.get('Location')]).toEqual([303, after.link]);
  const script = await post(id, { email: 'ada@example.com' }, { script: true });
  expect(await script.json()).toEqual({ page: after.link });
});

test('people search and filter entries, but not in what they may not see', async () => {
  await db
    .insertInto('contactFields')
    .values({
      ...{ name: 'health', title: 'Health', type: 'text', sensitive: true },
      groupId: (await db.selectFrom('contactFieldGroups').select('id').executeTakeFirstOrThrow())
        .id,
    } as never)
    .execute();
  const id = await publish([
    ...[email, course],
    question({ type: 'text', name: 'needs', field: 'health' }),
  ]);
  await post(id, { email: 'ada@example.com', course: 'pottery', needs: 'wheelchair' });
  await post(id, { email: 'bob@example.com', course: 'drawing' });
  const all = await vocator.logInWithRole({ ...rights, 'contacts.sensitive': 'all' });
  const emails = async (more: object, by = send) =>
    (await search(id, more, by)).entries.map(
      ({ answers }: Json) => answers.find(({ name }: Json) => name === 'email').value,
    );
  expect(await emails({})).toEqual(['bob@example.com', 'ada@example.com']);
  expect(await emails({ query: 'ADA@' })).toEqual(['ada@example.com']);
  expect(await emails({ query: 'pottery for' })).toEqual(['ada@example.com']);
  expect(await emails({ answers: { course: 'drawing' } })).toEqual(['bob@example.com']);
  expect(await emails({ from: '2999-01-01' })).toEqual([]);
  expect(await emails({ query: 'wheel' }, all)).toEqual(['ada@example.com']);
  expect(await emails({ query: 'wheel' })).toEqual([]);
  expect(await emails({ answers: { needs: 'wheelchair' } })).toEqual([]);
  expect(JSON.stringify(await search(id))).not.toContain('wheelchair');
  const ada = sure(await contact('ada@example.com'));
  expect(JSON.stringify(await eventsOf(ada.id))).not.toContain('wheelchair');
  expect(ada.fields).toEqual({ health: 'wheelchair' });
});

test('every route needs its permission, and a form keeps its entries safe', async () => {
  const id = await publish([email]);
  await post(id, { email: 'ada@example.com' });
  const [entry] = await entriesOf(id);
  const path = `/auth/api/forms/${id}/entries/${sure(entry).id}`;
  const builder = await vocator.logInWithRole({
    ...{ 'forms.view': 'all', 'forms.edit': 'all', 'forms.delete': 'all' },
  });
  const reader = await vocator.logInWithRole({ 'forms.view': 'all', 'entries.view': 'all' });
  const status = async (response: Promise<Response>) => (await response).status;
  expect(await status(builder(path))).toBe(403);
  expect(await status(builder(`/auth/api/forms/${id}/entries/search`, { json: {} }))).toBe(403);
  expect(await status(reader(`${path}/not-spam`, { method: 'POST' }))).toBe(403);
  expect(await status(reader(path, { method: 'DELETE' }))).toBe(403);
  // Without the permission for contacts, it only says that there is one.
  expect(await json(reader(path))).toMatchObject({ hasContact: true, contact: null });
  const listed = async (by: Send) =>
    (await json(by('/auth/api/forms'))).find((form: Json) => form.id === id).entries;
  expect([await listed(builder), await listed(reader)]).toEqual([undefined, 1]);

  const refused = await builder(`/auth/api/forms/${id}`, { method: 'DELETE' });
  expect([refused.status, (await refused.json()).code]).toEqual([403, 'form-has-entries']);
  await json(send(path, { method: 'DELETE' }));
  expect(await entriesOf(id)).toEqual([]);
  expect(await contact('ada@example.com')).toBeDefined();
  await json(builder(`/auth/api/forms/${id}`, { method: 'DELETE' }));
});

test('an entry goes along with its contact', async () => {
  const id = await publish([email]);
  await post(id, { email: 'gone@example.com' });
  const gone = sure(await contact('gone@example.com'));
  await json(send(`/auth/api/contacts/${gone.id}`, { method: 'DELETE' }));
  expect(await entriesOf(id)).toEqual([]);
});

test('a spam check of a plugin that fails or waits too long says nothing', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const checks = createSpamChecks(20);
  checks.add('a:yes', () => true);
  checks.add('a:no', async () => false);
  checks.add('a:broken', () => {
    throw new Error('Broken');
  });
  checks.add('a:slow', () => new Promise(() => {}));
  const visit = { form: { id: 'x', name: 'X' }, answers: {}, seconds: 9 };
  expect(await checks.find(visit)).toEqual(['a:yes']);
  vi.restoreAllMocks();
});

test('only a box for marketing emails that someone ticks subscribes them again', async () => {
  const news = { type: 'consent', name: 'news', title: 'Send me news' } as const;
  const id = await publish([email, question({ ...news, marketing: true })]);
  const other = await publish([email, question(news)]);
  const ticked = await publish([email, question({ ...news, marketing: true, checked: true })]);
  const address = 'back@example.com';
  await post(id, { email: address });
  const { id: contactId } = sure(await contact(address));
  await setContactable(db, contactId, 'unsubscribed');
  await post(id, { email: address });
  await post(other, { email: address, news: 'yes' });
  await post(ticked, { email: address, news: 'yes' });
  expect(sure(await contact(address)).unsubscribedAt).toBeInstanceOf(Date);
  await post(id, { email: address, news: 'yes' });
  expect(sure(await contact(address)).unsubscribedAt).toBe(null);
  const event = await db
    .selectFrom('contactEvents')
    .select('details')
    .where('contactId', '=', contactId)
    .where('kind', '=', 'contact.subscribed')
    .executeTakeFirstOrThrow();
  expect(event.details).toMatchObject({ why: 'Send me news', form: { id } });
});
