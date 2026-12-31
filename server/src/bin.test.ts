import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { daysToRestore } from './bin.ts';
import type { Content } from './email-content.ts';
import { formAfter, formTexts } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  testSecret,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
const sent: { html: string }[] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;

beforeAll(async () => {
  vocator = await startVocator({
    ...{ db, clickPatience: 0 },
    sendMail: async (mail) => void sent.push(mail as unknown as { html: string }),
  });
  admin = await vocator.logInAsAdmin();
  app = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Shop', [
    ...['emails.view', 'emails.send', 'emails.delete', 'contacts.view', 'contacts.edit'],
    ...['fields.view', 'fields.edit', 'fields.delete', 'campaigns.view'],
  ]);
});
beforeEach(async () => {
  sent.length = 0;
  await sql`
    truncate emails, email_templates, bin_items, contacts, contact_fields, forms, broadcasts,
      campaigns, segments, categories, activity cascade`.execute(db);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

async function read(path: string, init?: Parameters<Send>[1], send = admin): Promise<Json> {
  const response = await send(`/auth/api${path}`, init);
  const text = await response.text();
  expect([path, response.status, response.ok ? '' : text]).toEqual([path, response.status, '']);
  return text ? JSON.parse(text) : undefined;
}
const statusOf = async (path: string, init?: Parameters<Send>[1], send = admin) =>
  (await send(`/auth/api${path}`, init)).status;
const remove = (path: string, send = admin) => read(path, { method: 'DELETE' }, send);
const restore = (kind: string, id: string) =>
  read(`/bin/${kind}/${id}/restore`, { method: 'POST' });
const bin = async (query = '', send = admin): Promise<Json> => read(`/bin${query}`, {}, send);
const namesIn = async (query?: string, send?: Send) =>
  (await bin(query, send)).items.map(({ name }: Json) => name);
const revision = () => crypto.randomUUID().replaceAll('-', '');

const text = (text: string): Json => [{ type: 'text', text }];
const button: Json = {
  ...{ id: 'order', type: 'button', link: 'https://example.com/order' },
  text: text('Order'),
};

async function publishEmail(name = 'News', blocks: Json[] = [button]) {
  const { id } = await read('/emails', { json: { name } });
  const { draft, revision: from } = await read(`/emails/${id}`);
  const content: Content = { ...draft, subject: text(name), blocks };
  const to = revision();
  const json = { name, content, from: [from], to };
  expect(await read(`/emails/${id}`, { method: 'PUT', json })).toMatchObject({ problems: [] });
  await read(`/emails/${id}/publish`, { json: { revision: to, note: '' } });
  return id as string;
}
const makeContact = async (email: string): Promise<string> =>
  (await read('/contacts', { json: { email } })).id;
const sendTo = (contact: string, email: string, init = {}) =>
  admin(`/auth/api/contacts/${contact}/emails`, {
    json: { email, once: revision() },
    ...init,
  });
/** As if it has been in the bin for this many days. */
const wait = (days: number) =>
  sql`
    update bin_items set deleted_at = now() - ${days} * interval '1 day'`.execute(db);
const cleanUp = async () => {
  const log = { log: vi.fn(), error: vi.fn() };
  return vocator.app.cleanUpBin(new AbortController().signal, log);
};

test('a deleted email is in no list, choice or request, until someone restores it', async () => {
  const id = await publishEmail('News');
  const contact = await makeContact('ada@example.com');
  expect((await sendTo(contact, id)).status).toBe(201);
  const campaign = {
    ...{ format: 1, start: { type: 'segment' } },
    steps: [{ id: 'mail', type: 'email', settings: { email: id } }],
  };
  /** Everything that names an email, where it is found before and after. */
  const lists = async () => {
    const answers = {
      list: await read('/emails'),
      rules: await read('/segments/about'),
      campaigns: await read('/campaigns/choices'),
      forms: await read('/forms/action-choices'),
      api: (await app('GET', '/emails')).json,
    };
    return Object.entries(answers)
      .filter(([, answer]) => JSON.stringify(answer ?? '').includes(id))
      .map(([name]) => name);
  };
  const requests = async () => [
    await statusOf(`/emails/${id}`),
    await statusOf(`/emails/${id}/preview`),
    await statusOf(`/emails/${id}/results`),
    await statusOf(`/emails/${id}/warnings`),
    await statusOf(`/emails/${id}/inbox?contact=${contact}`),
    await statusOf(`/emails/${id}/html`),
    await statusOf(`/emails/${id}/mjml`),
    await statusOf(
      `/emails/${id}/links/fix?now=${encodeURIComponent('https://example.com/order')}`,
    ),
    (await app('GET', `/emails/${id}`)).status,
    (await app('GET', `/emails/${id}/content`)).status,
  ];
  const before = await lists();
  expect(before).toEqual(['list', 'rules', 'campaigns', 'forms', 'api']);
  const all = await requests();
  expect(new Set(all)).toEqual(new Set([200]));
  const results = await read(`/emails/${id}/results`);

  await remove(`/emails/${id}`);
  expect(await lists()).toEqual([]);
  expect(new Set(await requests())).toEqual(new Set([404]));
  expect((await sendTo(contact, id)).status).toBe(404);
  expect((await app('POST', `/emails/${id}/send`, { contactId: contact })).status).toBe(404);
  const { problems = [] } = await saveCampaign(campaign);
  expect(JSON.stringify(problems)).toContain('mail');
  // Nobody can change it either, or delete it again.
  await remove(`/emails/${id}`);
  expect(await statusOf(`/emails/${id}/copy`, { json: { name: 'Copy' } })).toBe(404);

  expect(await restore('email', id)).toEqual({ name: 'News' });
  expect(await lists()).toEqual(before);
  expect(await requests()).toEqual(all);
  expect(await read(`/emails/${id}/results`)).toEqual(results);
  expect((await sendTo(contact, id)).status).toBe(201);
  expect(await namesIn()).toEqual([]);
});

async function saveCampaign(content: Json) {
  const { id } = await read('/campaigns', { json: { name: revision(), start: content.start } });
  const { revision: from } = await read(`/campaigns/${id}`);
  const json = { content, from: [from], to: revision() };
  return read(`/campaigns/${id}`, { method: 'PUT', json });
}

test('what people got keeps working, and their clicks count after restoring', async () => {
  const id = await publishEmail();
  const contact = await makeContact('ada@example.com');
  await sendTo(contact, id);
  const { html } = sure(sent[0]);
  const link = sure(/href="([^"]*\/r\/[^"]*)"/.exec(html)?.[1]).replaceAll('&amp;', '&');
  await remove(`/emails/${id}`);
  const browser = { 'User-Agent': 'Mozilla/5.0 Chrome/143.0.0.0', Accept: 'text/html' };
  const response = await fetch(link, { redirect: 'manual', headers: browser });
  expect(response.headers.get('location') ?? (await response.text())).toContain(
    'https://example.com/order',
  );
  const view = await db.selectFrom('sentEmails').selectAll().executeTakeFirstOrThrow();
  expect(view.emailId).toBe(id);
  expect((await read(`/contacts/${contact}/emails/${view.id}`)).name).toBe('News');
  await restore('email', id);
  const clicks = async () => {
    const { links } = await read(`/emails/${id}/results`);
    return links.map(({ clicks, people }: Json) => clicks ?? people);
  };
  await expect.poll(clicks).toEqual([1]);
});

test('a form does not send an email in the bin, and sends it again after restoring', async () => {
  const id = await publishEmail('Brochure');
  const field = { id: 'email', type: 'email', title: 'Email', name: 'email', field: 'email' };
  const content = {
    ...{ format: 1, blocks: [field], texts: formTexts.en, after: formAfter.en },
    actions: [{ id: 'send', type: 'person', email: id }],
  };
  const form = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Brochure', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const post = async (email: string) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 60_000);
    const { token } = createVisits(testSecret).open(form.id);
    clock.mockRestore();
    const body = new URLSearchParams({ _token: token, email });
    const address = `${vocator.publicUrl}/e/forms/${form.id}`;
    expect((await fetch(address, { method: 'POST', body })).status).toBe(200);
  };
  const statuses = async () => {
    const rows = await db
      .selectFrom('formEntryActions')
      .select('status')
      .orderBy('entryId')
      .execute();
    return rows.map(({ status }) => status);
  };
  await remove(`/emails/${id}`);
  await post('ada@example.com');
  await expect.poll(statuses).toEqual(['failed']);
  expect(sent).toHaveLength(0);
  await restore('email', id);
  await post('bo@example.com');
  await expect.poll(statuses).toEqual(['failed', 'done']);
  expect(sent).toHaveLength(1);
});

test('a template gives its name away, and gets a number when it comes back', async () => {
  const email = await publishEmail();
  const save = async (name: string): Promise<string> =>
    (await read('/templates', { json: { email, name } })).id;
  const templates = async () =>
    (await read('/themes')).saved.map(({ name }: Json) => name).toSorted();
  const id = await save('Newsletter');
  await remove(`/templates/${id}`);
  expect(await templates()).toEqual([]);
  expect(JSON.stringify(await read('/templates').catch(() => ''))).not.toContain(id);
  expect(await statusOf('/emails', { json: { name: 'New', template: id } })).toBeGreaterThan(399);

  await save('newsletter');
  expect(await restore('template', id)).toEqual({ name: 'Newsletter 2' });
  expect(await templates()).toEqual(['Newsletter 2', 'newsletter']);
  await remove(`/templates/${id}`);
  expect(await restore('template', id)).toEqual({ name: 'Newsletter 2' });
});

test('an email keeps its categories in the bin, but does not show in them', async () => {
  const id = await publishEmail('Invitation');
  const other = await publishEmail('Other');
  const category = (await read('/categories', { json: { name: 'Autumn' } })).id;
  const items = [id, other].map((email) => ({ kind: 'emails', id: email }));
  await read(`/categories/${category}/items`, { json: { items } });
  const shown = async () => ({
    list: (await read('/categories')).map(({ items, all }: Json) => [items, all]),
    page: (await read(`/categories/${category}`)).groups.flatMap(({ items }: Json) =>
      items.map(({ name }: Json) => name),
    ),
    ofEmails: Object.keys((await read('/categories/kinds/emails')).items).length,
  });
  const before = await shown();
  expect(before).toEqual({ list: [[2, 2]], page: ['Invitation', 'Other'], ofEmails: 2 });

  await remove(`/emails/${id}`);
  expect(await shown()).toEqual({ list: [[1, 1]], page: ['Other'], ofEmails: 1 });
  const choices = await read(`/categories/${category}/choices`);
  expect(JSON.stringify(choices)).not.toContain(id);
  const again = { json: { items: [{ kind: 'emails', id }] } };
  expect(await statusOf(`/categories/${category}/items`, again)).toBe(404);
  await restore('email', id);
  expect(await shown()).toEqual(before);

  await remove(`/emails/${id}`);
  await remove(`/bin/email/${id}`);
  expect(await db.selectFrom('categoryItems').select('itemId').execute()).toEqual([
    { itemId: other },
  ]);
});

test('a pattern that is deleted meanwhile stays in the email that comes back', async () => {
  const made = await read('/patterns', {
    json: { name: 'Footer', synced: true, content: { format: 3, blocks: [button] } },
  });
  const use = { id: 'use', type: 'pattern', pattern: made.id };
  const id = await publishEmail('News', [use]);
  await remove(`/emails/${id}`);
  await remove(`/patterns/${made.id}`);
  await restore('email', id);
  const { draft, problems } = await read(`/emails/${id}`);
  expect(problems).toEqual([]);
  expect(draft.blocks).toMatchObject([{ type: 'button', link: button.link }]);
});

test('a contact field is in the bin too, and leaves it in both ways', async () => {
  const make = async (title: string): Promise<string> => {
    const { groups } = await read('/contact-fields');
    const json = { name: title.toLowerCase(), title, type: 'text', groupId: groups[0].id };
    return (await read('/contact-fields', { json })).id;
  };
  const id = await make('City');
  await remove(`/contact-fields/${id}`);
  expect(await bin('?kind=field')).toMatchObject({ items: [{ id, name: 'City' }], total: 1 });
  await restore('field', id);
  expect((await read('/contact-fields')).fields).toMatchObject([{ name: 'city' }]);
  await remove(`/contact-fields/${id}`);
  await read(`/contact-fields/${id}/restore`, { method: 'POST' });
  expect(await namesIn()).toEqual([]);
  await remove(`/contact-fields/${id}`);
  // Another command erases these.
  await wait(daysToRestore + 1);
  await cleanUp();
  expect(await namesIn()).toEqual(['City']);
  await remove(`/bin/field/${id}`);
  expect((await read('/contact-fields')).deleted).toEqual([]);
});

test('says who deleted it and how long it stays, and searches in it', async () => {
  const id = await publishEmail('100% cotton');
  await remove(`/emails/${id}`);
  const { groups } = await read('/contact-fields');
  const json = { name: 'city', title: 'City', type: 'text', groupId: groups[0].id };
  const field = await read('/contact-fields', { json });
  expect((await app('DELETE', `/contact-fields/${field.id}`)).status).toBeLessThan(300);
  const { items, daysToRestore: days, kinds } = await bin();
  expect(days).toBe(30);
  const all = 'email form page campaign segment pattern template theme file field';
  expect(kinds.map(({ id }: Json) => id)).toEqual(all.split(' '));
  expect(items[0]).toMatchObject({ kind: 'field', name: 'City', userName: null, app: 'Shop' });
  expect(items[1]).toMatchObject({
    ...{ kind: 'email', id, name: '100% cotton', userName: 'Admin', daysLeft: 30 },
  });
  await wait(29.5);
  expect((await bin()).items[0].daysLeft).toBe(1);
  expect(await namesIn('?search=0%25')).toEqual(['100% cotton']);
  expect(await namesIn('?search=SALE&kind=template')).toEqual([]);
});

test('people only see what they may delete, and their own templates', async () => {
  const viewer = await vocator.logInWithRole({ 'emails.view': 'all' });
  const writer = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.edit': 'all' });
  const cleaner = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.delete': 'all' });
  const email = await publishEmail();
  const own = await read('/templates', { json: { email, name: 'Own' } }, writer);
  const other = await read('/templates', { json: { email, name: 'Other' } });
  await remove(`/templates/${own.id}`, writer);
  await remove(`/templates/${other.id}`);
  await remove(`/emails/${email}`);
  expect(await bin('', viewer)).toMatchObject({ items: [], total: 0, kinds: [] });
  expect(await namesIn('', writer)).toEqual(['Own']);
  expect(await namesIn('', cleaner)).toEqual(['News']);
  expect(await namesIn()).toHaveLength(3);
  for (const [send, path] of [
    [viewer, `/bin/email/${email}`],
    [writer, `/bin/email/${email}`],
    [writer, `/bin/template/${other.id}`],
  ] as const) {
    expect(await statusOf(path, { method: 'DELETE' }, send)).toBe(404);
    expect(await statusOf(`${path}/restore`, { method: 'POST' }, send)).toBe(404);
  }
  await read(`/bin/template/${own.id}/restore`, { method: 'POST' }, writer);
});

test('deleting for good takes everything along, but not what contacts got', async () => {
  const id = await publishEmail();
  const contact = await makeContact('ada@example.com');
  await sendTo(contact, id);
  await remove(`/emails/${id}`);
  await remove(`/bin/email/${id}`);
  expect(await statusOf(`/bin/email/${id}/restore`, { method: 'POST' })).toBe(404);
  const { rows } = await sql`
    select from emails union all select from email_versions`.execute(db);
  expect(rows).toEqual([]);
  const { events } = await read(`/contacts/${contact}/events`);
  expect(events.map(({ kind }: Json) => kind)).toContain('email.sent');
});

test('bin:clean-up deletes for good what is there for 30 days', async () => {
  const old = [await publishEmail('One'), await publishEmail('Two')];
  const template = await read('/templates', { json: { email: old[0], name: 'Three' } });
  for (const id of old) {
    await remove(`/emails/${id}`);
  }
  await remove(`/templates/${template.id}`);
  await wait(daysToRestore + 1);
  const recent = await publishEmail('New');
  await remove(`/emails/${recent}`);
  expect(await cleanUp()).toBe(true);
  expect(await namesIn()).toEqual(['New']);
  const { entries } = await read('/activity');
  expect(entries[0]).toMatchObject({
    ...{ kind: 'bin.cleaned', userName: null },
    details: {
      counts: expect.arrayContaining([
        { kind: 'email', count: 2 },
        { kind: 'template', count: 1 },
      ]),
    },
  });
  // Nothing to do, so nothing to say.
  await cleanUp();
  expect((await read('/activity')).entries[0].id).toBe(entries[0].id);
});

test('the activity log says who restored it and who deleted it for good', async () => {
  const id = await publishEmail();
  await remove(`/emails/${id}`);
  await restore('email', id);
  await remove(`/emails/${id}`);
  await remove(`/bin/email/${id}`);
  const { entries } = await read('/activity');
  const about = { userName: 'Admin', subjectId: id, subjectName: 'News' };
  expect(entries.slice(0, 4)).toMatchObject([
    { ...about, kind: 'bin.erased', details: { kind: 'email' } },
    { ...about, kind: 'email.deleted' },
    { ...about, kind: 'bin.restored', details: { kind: 'email' } },
    { ...about, kind: 'email.deleted' },
  ]);
});

test('Vocator still refuses to delete an email that a segment needs', async () => {
  const id = await publishEmail();
  const rule = {
    on: 'email:sent',
    is: 'ever',
    value: null,
    where: { email: { is: 'any', value: [id] } },
  };
  await db
    .insertInto('segments')
    .values({ name: 'Got it', rules: { match: 'all', rules: [rule] } } as never)
    .execute();
  expect(await statusOf(`/emails/${id}`, { method: 'DELETE' })).toBe(409);
  expect(await namesIn()).toEqual([]);
});

test('the dashboard names an email that misses a merge tag after restoring', async () => {
  const { groups } = await read('/contact-fields');
  const field = { name: 'city', title: 'City', type: 'text', groupId: groups[0].id };
  const { id: city } = await read('/contact-fields', { json: field });
  const tag = { type: 'field', field: 'contact:city', fallback: 'your city' };
  const id = await publishEmail('Trip', [{ ...button, text: [tag] }]);
  const rows = async () => {
    const path = '/dashboard/parts/attention/count';
    const { data } = await read(path, { json: { force: true } });
    return data.rows.filter(({ to }: Json) => to === `/emails/${id}`);
  };
  expect(await rows()).toEqual([]);
  await remove(`/emails/${id}`);
  await remove(`/contact-fields/${city}`);
  expect(await rows()).toEqual([]);
  await restore('email', id);
  expect(await rows()).toMatchObject([{ values: { name: 'Trip', what: '{{contact:city}}' } }]);
  await restore('field', city);
  expect(await rows()).toEqual([]);
});
