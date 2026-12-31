import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { runBackground } from './background-commands.ts';
import { newContent, type Content } from './email-content.ts';
import {
  formAfter,
  formTexts,
  type FormAction,
  type FormBlock,
  type FormContent,
} from './form-content.ts';
import { createVisits } from './form-visits.ts';
import { addPlugin } from './plugins.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, setTestMode, startVocator, testSecret, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const dir = mkdtempSync(join(tmpdir(), 'vocator-form-actions-'));
const pluginsDir = join(dir, 'plugins');
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
const sent: { to: string; subject: string; text: string; html: string }[] = [];
/** Makes the mail server refuse, as long as it is on. */
let isDown = false;

beforeAll(async () => {
  const source = join(dir, 'fair');
  mkdirSync(join(source, 'dist'), { recursive: true });
  const plugin = {
    ...{ id: 'fair', title: 'Fair', contactEvents: [{ key: 'met', title: 'Met at a fair' }] },
    formActions: [{ key: 'meet', title: 'Meet', needsContact: true, fields: [] }],
  };
  const about = { name: 'fair', version: '1.0.0', type: 'module', vocator: plugin };
  writeFileSync(join(source, 'package.json'), JSON.stringify(about));
  writeFileSync(
    join(source, 'dist/server.js'),
    `export default ({ addFormAction, addContactEvent }) => {
      addFormAction('meet', (db, { contactId, settings, answers }) =>
        addContactEvent(db, { contactId, kind: 'met', detail: settings.note + answers.course }))
    }`,
  );
  addPlugin(pluginsDir, source);
  vocator = await startVocator({
    ...{ db, pluginsDir },
    sendMail: async (mail) => {
      if (isDown) {
        throw new Error('The mail server is down.');
      }
      sent.push(mail as unknown as (typeof sent)[number]);
    },
  });
  admin = await vocator.logInAsAdmin();
});
beforeEach(async () => {
  isDown = false;
  sent.length = 0;
  await sql`truncate forms, contacts, segments, tags, activity, emails cascade`.execute(db);
});
afterAll(async () => {
  vocator.stop();
  await drop();
  rmSync(dir, { recursive: true });
});

async function json(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return body ? JSON.parse(body) : undefined;
}

const question = (block: object) =>
  ({ id: (block as { name: string }).name, title: 'Question', ...block }) as unknown as FormBlock;
const email = question({ type: 'email', name: 'email', title: 'Your email', field: 'email' });
const course = question({ type: 'text', name: 'course', title: 'Which course?' });

async function publish(actions: FormAction[], blocks = [email, course]) {
  const content: FormContent = {
    ...{ format: 1, blocks, texts: formTexts.en, after: formAfter.en, actions },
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

let visitors = 0;
/** Sends the form as a browser does. With `seconds` it is that long after opening it. */
async function post(form: string, answers: Record<string, string>, seconds = 60) {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now - seconds * 1000);
  const { token } = createVisits(testSecret).open(form);
  clock.mockRestore();
  const response = await fetch(`${vocator.publicUrl}/e/forms/${form}`, {
    ...{ method: 'POST', redirect: 'manual' },
    body: new URLSearchParams({ _token: token, ...answers }),
    headers: { 'X-Forwarded-For': `198.51.100.${++visitors % 250}` },
  });
  expect(response.status).toBe(200);
  const { id } = await db
    .selectFrom('formEntries')
    .select('id')
    .where('formId', '=', form)
    .orderBy('id', 'desc')
    .executeTakeFirstOrThrow();
  return id;
}

const statusesOf = async (entry: string) =>
  (
    await db
      .selectFrom('formEntryActions')
      .select(['status', 'problem'])
      .where('entryId', '=', entry)
      .orderBy('position')
      .execute()
  ).map(({ status, problem }) => (problem ? `${status} ${problem}` : status));
/** Waits for the actions that the visitor does not wait for. */
const settled = (entry: string, statuses: string[]) =>
  vi.waitFor(async () => expect(await statusesOf(entry)).toEqual(statuses), 5000);
const contactOf = async (entry: string) =>
  sure(
    (
      await db
        .selectFrom('formEntries')
        .select('contactId')
        .where('id', '=', entry)
        .executeTakeFirstOrThrow()
    ).contactId,
  );
const eventsOf = async (contact: string) =>
  (await json(admin(`/auth/api/contacts/${contact}/events`))).events as Json[];
const adminId = async () =>
  (
    await db
      .selectFrom('users')
      .select('id')
      .where('email', '=', 'admin@example.com')
      .executeTakeFirstOrThrow()
  ).id;
const makeSegment = async (name = 'Newsletter'): Promise<string> =>
  (await json(admin('/auth/api/segments', { json: { name } }), 201)).id;
const command = async (name: 'form:entry:retry' | 'form:entry:clean-up') => {
  const lines: string[] = [];
  const log = { log: (line: string) => void lines.push(line), error: console.error };
  const { signal } = new AbortController();
  await runBackground(name, {
    ...{ db, signal, log, activityDays: 31, openApp: async () => vocator.app as never },
  });
  return lines.join('\n');
};

test('tags and segments change right away, and the timeline says why', async () => {
  const segment = await makeSegment();
  const form = await publish([
    { id: 'a', type: 'tags', add: ['Brochure'], remove: ['Cold'] },
    { id: 'b', type: 'segment', way: 'in', segment },
  ]);
  const { id: known } = await json(
    admin('/auth/api/contacts', { json: { email: 'ada@example.com', addTags: ['Cold'] } }),
    201,
  );
  const entry = await post(form, { email: 'ada@example.com' });
  // The visitor waited for these.
  expect(await statusesOf(entry)).toEqual(['done', 'done']);
  expect(await contactOf(entry)).toBe(known);
  const contact = await json(admin(`/auth/api/contacts/${known}`));
  expect(JSON.stringify(contact)).toContain('Brochure');
  expect(JSON.stringify(contact)).not.toContain('Cold');
  const events = await eventsOf(known);
  const why = { form: { id: form, name: 'Brochure', entry } };
  expect(events).toContainEqual(
    expect.objectContaining({ kind: 'segment.joined', details: expect.objectContaining(why) }),
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: 'contact.changed',
      details: expect.objectContaining({ ...why, addedTags: ['Brochure'], removedTags: ['Cold'] }),
    }),
  );
});

test('what a colleague chose for a contact stays', async () => {
  const segment = await makeSegment();
  const { id } = await json(
    admin('/auth/api/contacts', { json: { email: 'ada@example.com' } }),
    201,
  );
  await db
    .insertInto('segmentChoices')
    .values({
      ...{ segmentId: segment, contactId: id, included: false },
      chosenBy: await adminId(),
    } as never)
    .execute();
  const form = await publish([{ id: 'a', type: 'segment', way: 'in', segment }]);
  await post(form, { email: 'ada@example.com' });
  const { included } = await db
    .selectFrom('segmentChoices')
    .select('included')
    .where('contactId', '=', id)
    .executeTakeFirstOrThrow();
  expect(included).toBe(false);
});

/** Publishes an email with these tags in the subject and the text. */
async function publishEmail(tags: [field: string, fallback?: string][]) {
  const parts = tags.flatMap(([field, fallback = '']) => [
    { type: 'field' as const, field, fallback },
    { type: 'text' as const, text: ' / ' },
  ]);
  const content: Content = {
    ...newContent(),
    subject: parts,
    blocks: [{ id: 'a', type: 'text', lines: [{ text: parts }] }],
  };
  const { id } = await json(admin('/auth/api/emails', { json: { name: 'Thanks' } }), 201);
  const { revision } = await json(admin(`/auth/api/emails/${id}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const draft = { name: 'Thanks', content, from: [revision], to };
  await json(admin(`/auth/api/emails/${id}`, { method: 'PUT', json: draft }));
  const seen = tags.map(([field]) => `no-default:${field}`);
  await json(admin(`/auth/api/emails/${id}/publish`, { json: { revision: to, seen } }), 201);
  return id as string;
}
const choice = question({
  ...{ type: 'radio', name: 'level', title: 'Your level' },
  options: [
    { value: 'start', label: 'Beginner' },
    { value: 'on', label: 'Advanced' },
  ],
});

test('the person gets an email with their answers as plain text, and the timeline shows it', async () => {
  // A tag needs a form with that question.
  await publish([], [email, course, choice]);
  const reply = await publishEmail([
    ['entry:course'],
    ['entry:level'],
    ['entry:level.value'],
    ['contact:email'],
  ]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }], [email, course, choice]);
  const answers = {
    email: 'ada@example.com',
    course: '<b>Pottery</b> {{contact:phone}}',
    level: 'start',
  };
  const entry = await post(form, answers);
  await settled(entry, ['done']);
  expect(sent).toHaveLength(1);
  const [mail] = sent;
  expect(sure(mail).to).toBe('ada@example.com');
  expect(sure(mail).subject).toBe(
    '<b>Pottery</b> {{contact:phone}} / Beginner / start / ada@example.com /',
  );
  expect(sure(mail).html).toContain('&#60;b&#62;Pottery&#60;/b&#62;');
  expect(sure(mail).html).not.toContain('<b>Pottery');
  const [event] = (await eventsOf(await contactOf(entry))).filter(
    ({ kind }) => kind === 'email.sent',
  );
  expect(event.details).toMatchObject({
    ...{ email: { name: 'Thanks' }, form: { id: form, name: 'Brochure', entry } },
  });
  // Trying again never sends it twice.
  await json(admin(`/auth/api/forms/${form}/entries/${entry}/retry`, { method: 'POST' }));
  expect(sent).toHaveLength(1);
});

test('many people can send a form with a reply at the same moment', async () => {
  const reply = await publishEmail([['contact:email']]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }]);
  // More than there are connections to the database.
  const people = Array.from({ length: 30 }, (_, index) => `ada${index}@example.com`);
  await Promise.all(people.map((email) => post(form, { email })));
  await expect
    .poll(() => sent.map(({ to }) => to).toSorted(), { timeout: 10_000 })
    .toEqual(people.toSorted());
});

test('the editor gets the questions of each form, also when two have the same name', async () => {
  await publish([], [email, choice]);
  await publish([], [course]);
  const sources = await json(admin('/auth/api/merge-sources'));
  const { fields } = sources.at(-1);
  expect(fields.map((field: Json) => [field.form.name, field.id, field.title])).toEqual([
    ['Brochure', 'entry:email', 'Your email'],
    ['Brochure', 'entry:level', 'Your level'],
    ['Brochure', 'entry:level.value', 'Your level'],
    ['Brochure (2)', 'entry:course', 'Which course?'],
  ]);
});

test('what someone did not answer has the words for when it is empty', async () => {
  await publish([]);
  const reply = await publishEmail([['entry:course', 'your course']]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }]);
  await settled(await post(form, { email: 'ada@example.com' }), ['done']);
  expect(sure(sent[0]).subject).toBe('your course /');
});

test('one address gets a few emails a day, also with other capitals', async () => {
  await publish([]);
  const reply = await publishEmail([['entry:course', 'x']]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }]);
  for (let count = 0; count < 5; count++) {
    await settled(await post(form, { email: 'ada@example.com' }), ['done']);
  }
  await settled(await post(form, { email: 'ADA@example.com' }), ['skipped too-many-replies']);
  await settled(await post(form, { email: 'bo@example.com' }), ['done']);
  expect(sent).toHaveLength(6);
  await sql`update sent_emails set created_at = now() - interval '25 hours'`.execute(db);
  await settled(await post(form, { email: 'ada@example.com' }), ['done']);
});

test('someone with the external ID of another person gets none of their details', async () => {
  await db
    .insertInto('contacts')
    .values({
      email: 'ada@example.com',
      externalId: 'C-1',
      phone: '+31 20 794 0000',
      fields: '{}',
    } as never)
    .execute();
  const customer = question({ type: 'text', name: 'customer', field: 'externalId' });
  const reply = await publishEmail([['contact:phone', 'secret']]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }], [email, customer]);
  // The second time, the contact has the address of the wrong person already.
  for (let count = 1; count <= 2; count++) {
    const entry = await post(form, { email: 'eve@example.com', customer: 'C-1' });
    await settled(entry, ['done']);
    expect(sent.at(-1)).toMatchObject({ to: 'eve@example.com', subject: 'secret /' });
  }
  await settled(await post(form, { email: 'bo@example.com' }), ['done']);
});

test('a colleague sees no sensitive answers in an email or a test, and none without the right', async () => {
  const field = { title: 'Diet', name: 'diet', type: 'text', sensitive: true };
  await json(admin('/auth/api/contact-fields', { json: field }), 201);
  const diet = question({ type: 'text', name: 'diet', field: 'diet' });
  await publish([], [email, course, diet]);
  const reply = await publishEmail([['entry:course'], ['entry:diet']]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }], [email, course, diet]);
  const entry = await post(form, { email: 'ada@example.com', course: 'Clay', diet: 'No nuts' });
  await settled(entry, ['done']);
  expect(sure(sent[0]).subject).toBe('Clay / No nuts /');

  const contact = await contactOf(entry);
  const { id } = await db.selectFrom('sentEmails').select('id').executeTakeFirstOrThrow();
  const look = async (send: Send) =>
    (await json(send(`/auth/api/contacts/${contact}/emails/${id}`))).subject;
  const may = { 'contacts.view': 'all', 'emails.view': 'all', 'emails.edit': 'all' } as const;
  const colleague = await vocator.logInWithRole({
    ...may,
    'forms.view': 'all',
    'entries.view': 'all',
  });
  const outsider = await vocator.logInWithRole(may);
  expect(await look(admin)).toBe('Clay / No nuts /');
  expect(await look(colleague)).toBe('Clay / •••• /');
  expect(await look(outsider)).toBe('•••• / •••• /');

  sent.length = 0;
  const path = `/auth/api/emails/${reply}/test`;
  await json(colleague(path, { json: { to: 'me@example.com', entry } }));
  expect(sent[0]).toMatchObject({ to: 'me@example.com', subject: '[Test] Clay / •••• /' });
  expect((await outsider(path, { json: { to: 'me@example.com', entry } })).status).toBe(403);
  await json(outsider(path, { json: { to: 'me@example.com' } }));
  expect(sure(sent[1]).subject).toBe('[Test] Example / Example /');
  await db.deleteFrom('contactFields').where('name', '=', 'diet').execute();
});

test('an email to the person needs a published email, an address and the right to send', async () => {
  const { id: unpublished } = await json(
    admin('/auth/api/emails', { json: { name: 'Later' } }),
    201,
  );
  await publish([], [email, course]);
  const ready = await publishEmail([['entry:course']]);
  const { id } = await json(admin('/auth/api/forms', { json: { name: 'Fair' } }), 201);
  const { draft, revision } = await json(admin(`/auth/api/forms/${id}`));
  const actions = [
    { id: 'a', type: 'person' },
    { id: 'b', type: 'person', email: unpublished },
    { id: 'c', type: 'person', email: crypto.randomUUID() },
    { id: 'd', type: 'person', email: ready },
  ];
  const to = crypto.randomUUID().replaceAll('-', '');
  const save = {
    name: 'Fair',
    content: { ...draft, blocks: [course], actions },
    from: [revision],
    to,
  };
  await json(admin(`/auth/api/forms/${id}`, { method: 'PUT', json: save }));
  expect((await json(admin(`/auth/api/forms/${id}`))).problems).toMatchObject([
    { at: 'action-a', problem: 'action' },
    { at: 'action-b', problem: 'action-unpublished' },
    { at: 'action-c', problem: 'action-gone' },
    { at: 'action-d', problem: 'action-address' },
  ]);
  const editor = await vocator.logInWithRole({ 'forms.view': 'all', 'forms.edit': 'all' });
  expect((await json(editor('/auth/api/forms/action-choices'))).emails).toEqual([]);
  expect((await json(admin('/auth/api/forms/action-choices'))).emails).toEqual([
    { id: ready, name: 'Thanks' },
  ]);
});

test('a colleague gets a link, and the answers only when the form says so', async () => {
  const user = await adminId();
  const form = await publish([
    { id: 'a', type: 'colleague', user, language: 'en' },
    { id: 'b', type: 'colleague', user, language: 'nl', answers: true },
  ]);
  const entry = await post(form, { email: 'ada@example.com', course: '<b>Pottery</b>' });
  await settled(entry, ['done', 'done']);
  const [plain, full] = sent;
  expect(plain).toMatchObject({ to: 'admin@example.com', subject: 'New entry of Brochure' });
  expect(sure(plain).text).toContain(`/auth/forms/${form}/entries/${entry}`);
  expect(sure(plain).text).not.toContain('Pottery');
  expect(sure(full).subject).toBe('Nieuwe inzending van Brochure');
  expect(sure(full).text).toContain('Which course?');
  expect(sure(full).html).toContain('&lt;b&gt;Pottery&lt;/b&gt;');
  expect(sure(full).html).not.toContain('<b>Pottery');
});

test('answers for sensitive contact fields are never in an email', async () => {
  const field = { title: 'Diet', name: 'diet', type: 'text', sensitive: true };
  await json(admin('/auth/api/contact-fields', { json: field }), 201);
  const diet = question({ type: 'text', name: 'diet', field: 'diet' });
  const action = {
    type: 'colleague',
    user: await adminId(),
    language: 'en',
    answers: true,
  } as const;
  const form = await publish([{ id: 'a', ...action }], [email, diet]);
  const entry = await post(form, { email: 'ada@example.com', diet: 'No peanuts' });
  await settled(entry, ['done']);
  expect(sure(sent[0]).text).toContain('ada@example.com');
  expect(sure(sent[0]).text).not.toContain('peanuts');
  await db.deleteFrom('contactFields').where('name', '=', 'diet').execute();
});

test('the command tries again what failed, and nothing happens twice', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  isDown = true;
  const form = await publish([
    { id: 'a', type: 'tags', add: ['Once'], remove: [] },
    { id: 'b', type: 'colleague', user: await adminId(), language: 'en' },
  ]);
  const entry = await post(form, { email: 'ada@example.com' });
  await settled(entry, ['done', 'failed failed']);
  const found = await json(
    admin(`/auth/api/forms/${form}/entries/search`, { json: { failed: true } }),
  );
  expect(found.entries).toMatchObject([{ id: entry, failed: true }]);
  expect((await json(admin(`/auth/api/forms/${form}/entries/${entry}`))).actions).toMatchObject([
    { status: 'done' },
    { status: 'failed', problem: 'failed', about: 'Admin' },
  ]);
  const retry = `/auth/api/forms/${form}/entries/${entry}/retry`;
  expect(await json(admin(retry, { method: 'POST' }))).toEqual({ good: false });

  isDown = false;
  // It leaves what someone sent just now alone, because that can still be busy.
  await command('form:entry:retry');
  expect(sent).toHaveLength(0);
  await sql`update form_entries set created_at = now() - interval '5 minutes'`.execute(db);
  await sql`update form_entry_actions set added_at = now() - interval '5 minutes'`.execute(db);
  await command('form:entry:retry');
  expect(await statusesOf(entry)).toEqual(['done', 'done']);
  await command('form:entry:retry');
  expect(await json(admin(retry, { method: 'POST' }))).toEqual({ good: true });
  expect(sent).toHaveLength(1);
  const events = await eventsOf(await contactOf(entry));
  expect(events.filter(({ details }) => details.addedTags?.includes('Once'))).toHaveLength(1);
  vi.restoreAllMocks();
});

test('after a week, nobody gets an email about an entry any more', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  isDown = true;
  const form = await publish([
    { id: 'a', type: 'colleague', user: await adminId(), language: 'en' },
  ]);
  const entry = await post(form, { email: 'ada@example.com' });
  await settled(entry, ['failed failed']);
  isDown = false;
  await sql`update form_entry_actions set added_at = now() - interval '8 days'`.execute(db);
  await command('form:entry:retry');
  expect(sent).toHaveLength(0);
  vi.restoreAllMocks();
});

test('an anonymous contact gets tags, but no emails and no segments', async () => {
  const form = await publish([
    { id: 'a', type: 'tags', add: ['Fair'], remove: [] },
    { id: 'b', type: 'colleague', user: await adminId(), language: 'en' },
    { id: 'c', type: 'segment', way: 'in' },
    { id: 'd', type: 'person' },
  ]);
  const entry = await post(form, { course: 'Pottery' });
  await settled(entry, ['done', 'done', 'skipped anonymous', 'skipped anonymous']);
});

test('nothing happens after spam, until someone says that it is not', async () => {
  const form = await publish([
    { id: 'a', type: 'tags', add: ['Fair'], remove: [] },
    { id: 'b', type: 'colleague', user: await adminId(), language: 'en' },
  ]);
  const entry = await post(form, { email: 'ada@example.com' }, 0);
  expect(await statusesOf(entry)).toEqual([]);
  expect(await json(admin(`/auth/api/forms/${form}/results`))).toMatchObject({ sent: 0, spam: 1 });
  await command('form:entry:retry');
  expect(sent).toHaveLength(0);
  await admin(`/auth/api/forms/${form}/entries/${entry}/not-spam`, { method: 'POST' });
  await settled(entry, ['done', 'done']);
  expect(sent).toHaveLength(1);
  expect(await json(admin(`/auth/api/forms/${form}/results`))).toMatchObject({ sent: 1, spam: 0 });
});

test('a plugin can do something, with what someone filled in', async () => {
  const form = await publish([
    {
      ...{ id: 'a', type: 'plugin', plugin: 'fair', action: 'meet', name: 'Meet' },
      ...{ pluginName: 'Fair', settings: { note: 'Liked ' } },
    },
    {
      ...{ id: 'b', type: 'plugin', plugin: 'gone', action: 'x', name: 'X', pluginName: 'Gone' },
      settings: {},
    },
  ]);
  const entry = await post(form, { email: 'ada@example.com', course: 'Pottery' });
  await settled(entry, ['done', 'failed no-plugin']);
  expect(await eventsOf(await contactOf(entry))).toContainEqual(
    expect.objectContaining({
      kind: 'fair:met',
      details: expect.objectContaining({
        ...{ detail: 'Liked Pottery', form: { id: form, name: 'Brochure', entry } },
      }),
    }),
  );
});

test('publishing asks for what is missing, and for the permission of an action', async () => {
  const rights: Permissions = { 'forms.view': 'all', 'forms.edit': 'all' };
  const editor = await vocator.logInWithRole(rights);
  const { id } = await json(
    admin('/auth/api/forms', { json: { name: 'New', language: 'en' } }),
    201,
  );
  const path = `/auth/api/forms/${id}`;
  const save = async (by: Send, actions: FormAction[]) => {
    const { draft, revision } = await json(admin(path));
    const body = {
      content: { ...draft, actions },
      from: [revision],
      to: crypto.randomUUID().replaceAll('-', ''),
    };
    const { problems } = await json(by(path, { method: 'PUT', body: JSON.stringify(body) }));
    return { problems, revision: body.to };
  };
  const saved = await save(admin, [
    { id: 'a', type: 'tags', add: [], remove: [] },
    { id: 'b', type: 'segment', way: 'in' },
    { id: 'c', type: 'segment', way: 'in', segment: crypto.randomUUID() },
    { id: 'd', type: 'colleague', language: 'en' },
  ]);
  expect(saved.problems).toEqual([
    { at: 'action-a', problem: 'action' },
    { at: 'action-b', problem: 'action' },
    { at: 'action-c', problem: 'action-gone' },
    { at: 'action-d', problem: 'action' },
  ]);
  const segment = await makeSegment();
  const { revision } = await save(editor, [{ id: 'b', type: 'segment', way: 'in', segment }]);
  expect((await editor(`${path}/publish`, { json: { revision } })).status).toBe(403);
  expect((await admin(`${path}/publish`, { json: { revision } })).status).toBeLessThan(300);
  // It is there already, so someone else can publish other changes.
  const next = await save(editor, [
    { id: 'b', type: 'segment', way: 'in', segment },
    { id: 't', type: 'tags', add: ['Fair'], remove: [] },
  ]);
  expect(
    (await editor(`${path}/publish`, { json: { revision: next.revision } })).status,
  ).toBeLessThan(300);
  // Someone who may not see segments or contacts does not get their names here.
  expect(await json(editor('/auth/api/forms/action-choices'))).toMatchObject({
    segments: [],
    tags: [],
  });
  const all = await json(admin('/auth/api/forms/action-choices'));
  expect(all.segments).toEqual([{ id: segment, name: 'Newsletter' }]);
  expect(all.colleagues.map(({ name }: { name: string }) => name)).toContain('Admin');
});

test('counts who saw it and who started, without counting programs', async () => {
  const form = await publish([]);
  const path = `${vocator.publicUrl}/e/forms/${form}`;
  const look = (headers = {}, method = 'GET') => fetch(path, { method, headers });
  const page = await (await look({ 'User-Agent': 'Firefox' })).text();
  await look({ 'User-Agent': 'Googlebot/2.1' });
  await look({ 'User-Agent': 'Firefox', 'Sec-Purpose': 'prefetch' });
  await look({ 'User-Agent': 'Firefox' }, 'HEAD');
  const token = sure(sure(page.match(/name="_token" value="([^"]+)"/))[1]);
  const start = (_token: string) =>
    fetch(`${path}/started`, { method: 'POST', body: new URLSearchParams({ _token }) });
  for (let time = 0; time < 3; time++) {
    expect((await start(token)).status).toBe(204);
  }
  expect((await start('wrong')).status).toBe(204);
  const results = `/auth/api/forms/${form}/results`;
  await vi.waitFor(async () =>
    expect(await json(admin(results))).toMatchObject({ seen: 1, started: 1, sent: 0, spam: 0 }),
  );
  const { days } = await json(admin(`${results}?days=7`));
  expect(days).toHaveLength(7);
  expect(days.at(-1)).toMatchObject({ seen: 1, sent: 0 });
  await sql`update form_counts set day = day - 30`.execute(db);
  expect(await json(admin(results))).toMatchObject({ seen: 0, started: 0 });
  expect(await json(admin(`${results}?days=90`))).toMatchObject({ seen: 1, started: 1 });
  expect((await admin(`${results}?days=8`)).status).toBe(400);
  expect((await db.selectFrom('formCounts').selectAll().execute()).length).toBe(1);
});

test('exports what is in the list as plain text, and says it in the timeline', async () => {
  const field = { title: 'Diet', name: 'diet', type: 'text', sensitive: true };
  await json(admin('/auth/api/contact-fields', { json: field }), 201);
  const diet = question({ type: 'text', name: 'diet', field: 'diet' });
  const form = await publish([], [email, course, diet]);
  await post(form, { email: 'ada@example.com', course: '=HYPERLINK("x")', diet: 'No peanuts' });
  const entry = await post(form, { email: 'ada@example.com', course: 'Drawing' });
  const path = `/auth/api/forms/${form}/entries/export`;
  const columns = ['sent', 'contact', 'answer:course', 'answer:diet', 'address'].map((id) => ({
    ...{ id, title: id },
  }));
  const lines = async (by: Send, more = {}) => {
    const response = await by(path, { json: { columns, ...more } });
    expect(response.status).toBe(200);
    return (await response.text()).replace('\uFEFF', '').trimEnd().split('\r\n');
  };
  const all = await lines(admin);
  expect(all).toHaveLength(3);
  expect(all[2]).toContain(`"'=HYPERLINK(""x"")"`);
  expect(all[2]).toContain('"No peanuts"');
  expect(all[2]).toMatch(/^"20.*198\.51\.100\.\d+"$/);
  expect(await lines(admin, { query: 'drawing' })).toHaveLength(2);

  const events = await eventsOf(await contactOf(entry));
  const exported = events.filter(({ kind }) => kind === 'contact.exported');
  // Two files, and one event for each of them.
  expect(exported).toHaveLength(2);
  expect(exported.at(-1)).toMatchObject({
    ...{ userName: 'Admin', details: { exported: 2, form: { name: 'Brochure' } } },
  });
  const kinds = await db.selectFrom('activity').select('kind').execute();
  expect(kinds.filter(({ kind }) => kind === 'entry.exported')).toHaveLength(2);

  const view = { 'forms.view': 'all', 'entries.view': 'all' } as const;
  const other = await vocator.logInWithRole({ ...view, 'entries.export': 'all' });
  const hidden = await lines(other);
  expect(hidden.join()).not.toContain('peanuts');
  expect(hidden.join()).not.toContain('ada@example.com');
  const reader = await vocator.logInWithRole(view);
  expect((await reader(path, { json: { columns } })).status).toBe(403);
  expect((await admin(path, { json: { columns, query: 'nobody' } })).status).toBe(400);
  await db
    .updateTable('userSessions')
    .set({ confirmedAt: new Date(0) })
    .execute();
  const late = await admin(path, { json: { columns } });
  expect([late.status, (await late.json()).code]).toEqual([403, 'confirm-password']);
  await db.updateTable('userSessions').set({ confirmedAt: new Date() }).execute();
  await db.deleteFrom('contactFields').where('name', '=', 'diet').execute();
});

test('entries go after the time of the form, and spam after 30 days', async () => {
  const [short, always] = [await publish([]), await publish([])];
  const keep = (form: string, days: number | null, by = admin) =>
    by(`/auth/api/forms/${form}/entries/keep`, { method: 'PUT', body: JSON.stringify({ days }) });
  expect(await json(keep(short, 10))).toEqual({ days: 10 });
  expect((await keep(short, 0)).status).toBe(400);
  const reader = await vocator.logInWithRole({ 'forms.view': 'all', 'entries.view': 'all' });
  expect((await keep(short, 5, reader)).status).toBe(403);
  const at = async (form: string, days: number, spam = false) => {
    const entry = await post(form, { email: 'ada@example.com' }, spam ? 0 : 60);
    await sql`update form_entries set created_at = now() - ${days}::int * interval '1 day'
      where id = ${entry}`.execute(db);
    return entry;
  };
  const gone = [await at(short, 11), await at(short, 11, true), await at(always, 31, true)];
  const left = [await at(short, 9), await at(always, 400), await at(always, 29, true)];
  expect(await command('form:entry:clean-up')).toContain('Deleted 3 entries.');
  const ids = (await db.selectFrom('formEntries').select('id').execute()).map(({ id }) => id);
  expect(ids.toSorted()).toEqual(left.toSorted());
  expect(ids).not.toContain(gone[0]);
  expect(await command('form:entry:clean-up')).toContain('nothing to delete');
});

test('in test mode, only allowed addresses get an email after a form', async () => {
  await publish([]);
  const reply = await publishEmail([['entry:course', 'x']]);
  const form = await publish([{ id: 'a', type: 'person', email: reply }]);
  await setTestMode(admin, ['ada@example.com']);
  await settled(await post(form, { email: 'bo@example.com' }), ['skipped test-mode']);
  await settled(await post(form, { email: 'ada@example.com' }), ['done']);
  await setTestMode(admin, undefined);
  expect(sent.map(({ to }) => to)).toEqual(['ada@example.com']);
});
