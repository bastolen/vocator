import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { withCode } from './address-codes.ts';
import type { Block, Content, Part } from './email-content.ts';
import type { SendMail } from './mail.ts';
import type { PageContent } from './page-content.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let site: string;

beforeAll(async () => {
  vocator = await startVocator({ db, sendMail: async (mail) => void mails.push(mail) });
  site = vocator.publicUrl;
  admin = await vocator.logInAsAdmin();
  for (const field of [
    { name: 'diet', title: 'Diet', type: 'text', sensitive: true },
    { name: 'course', title: 'Course', type: 'text' },
  ]) {
    await answer(admin('/auth/api/contact-fields', { json: field }), 201);
  }
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(() => {
  mails.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

async function answer(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}

const newRevision = () => crypto.randomUUID().replaceAll('-', '');
const tag = (field: string, fallback = ''): Part => ({ type: 'field', field, fallback });
const words = (...text: (string | Part)[]): Block => ({
  ...{ id: 'words', type: 'text' },
  lines: [
    { text: text.map((one) => (typeof one === 'string' ? { type: 'text', text: one } : one)) },
  ],
});
const hello = words('Hi ', tag('contact:first_name', 'there'), '!');

/** Saves a page and gives what is wrong with it. */
async function savePage(id: string, blocks: Block[]) {
  const path = `/auth/api/pages/${id}`;
  const { revision } = await answer(admin(path));
  const to = newRevision();
  const content: PageContent = {
    ...{ format: 1, title: 'Pottery', description: '', language: 'en', blocks },
  };
  const { problems } = await answer(
    admin(path, { method: 'PUT', json: { content, from: [revision], to } }),
  );
  return { problems, to };
}

async function makePage(address: string, ...blocks: Block[]) {
  const { id } = await answer(admin('/auth/api/pages', { json: { name: address, address } }), 201);
  const { problems, to } = await savePage(id, blocks);
  expect(problems).toEqual([]);
  await answer(admin(`/auth/api/pages/${id}/publish`, { json: { revision: to } }));
  return id as string;
}

async function makeEmail(links: string[], more: Partial<Content> = {}) {
  const json = { name: 'News', kind: 'service' };
  const { id } = await answer(admin('/auth/api/emails', { json }), 201);
  const path = `/auth/api/emails/${id}`;
  const { revision } = await answer(admin(path));
  const to = newRevision();
  const content: Content = {
    ...{ format: 3, preview: [], subject: [{ type: 'text', text: 'Hello' }] },
    blocks: links.map((link, index) => ({
      ...{ id: `button${index}`, type: 'button', link },
      text: [{ type: 'text', text: 'Open' }],
    })),
    ...more,
  };
  await answer(
    admin(path, { method: 'PUT', json: { name: 'News', content, from: [revision], to } }),
  );
  await answer(admin(`${path}/publish`, { json: { revision: to, note: '' } }), 201);
  return id as string;
}

let people = 0;
async function person(more = {}) {
  const { id } = await db
    .insertInto('contacts')
    .values({
      ...{ firstName: 'Ada', email: `person${++people}@example.com`, activeAt: null },
      ...{ fields: JSON.stringify({ diet: 'a secret', course: 'Glazing' }) as never, ...more },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

const linksIn = (html: string) =>
  [...html.matchAll(/href="([^"]+)"/g)].map(([, link]) =>
    sure(link).replaceAll('&#61;', '=').replaceAll('&amp;', '&'),
  );

async function sendTo(contactId: string, email: string) {
  const json = { email, once: newRevision() };
  const { id, status } = await answer(
    admin(`/auth/api/contacts/${contactId}/emails`, { json }),
    201,
  );
  expect(status).toBe('sent');
  const row = await db
    .selectFrom('sentEmails')
    .select(['code', 'pageCode'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return {
    ...row,
    id: id as string,
    links: linksIn(sure(mails.at(-1)).html),
    text: sure(sure(mails.at(-1)).text),
  };
}

const open = (address: string) =>
  fetch(address, { headers: { 'User-Agent': 'Mozilla/5.0 Safari/605' }, redirect: 'manual' });
const textAt = async (address: string) => (await open(address)).text();

test('a page takes merge tags of contacts, but nothing sensitive', async () => {
  const { id } = await answer(admin('/auth/api/pages', { json: { name: 'Tags' } }), 201);
  const problemsWith = async (...blocks: Block[]) => (await savePage(id, blocks)).problems;
  expect(await problemsWith(words(tag('contact:first_name'), tag('contact:course')))).toEqual([]);
  for (const field of ['contact:diet', 'contact:gone', 'email:unsubscribe_link', 'other:thing']) {
    expect(await problemsWith(words(tag(field)))).toEqual([
      { at: 'words', problem: 'tag', detail: `{{${field}}}` },
    ]);
  }
  const button = (link: string): Block => ({
    ...{ id: 'button', type: 'button', link, text: [{ type: 'text', text: 'Go' }] },
  });
  expect(await problemsWith(button('https://example.com/?c={{contact:course}}'))).toEqual([]);
  expect(await problemsWith(button('https://example.com/?c={{contact:diet}}'))).toEqual([
    { at: 'button-link', problem: 'tag' },
  ]);

  const offered = await answer(admin('/auth/api/merge-sources?for=page'));
  expect(offered.map(({ id }: { id: string }) => id)).toEqual(['contact']);
  const names = offered[0].fields.map(({ id }: { id: string }) => id);
  expect(names).toContain('contact:course');
  expect(names).not.toContain('contact:diet');
});

test('someone who comes from an email sees their own details', async () => {
  const evil = words(tag('contact:first_name', 'you'), ' ', {
    ...tag('contact:course', 'none'),
    link: 'https://example.com/?c={{contact:course}}',
  } as Part);
  await makePage('courses', evil);
  await makePage('plain', words('The same for everyone'));
  const email = await makeEmail(
    [`${site}/courses?a=1#dates`, `${site}/plain`, 'https://example.com/courses'],
    { utm: { source: 'news' } },
  );
  const contact = await person({
    ...{ firstName: '<b>Ada</b>', fields: JSON.stringify({ course: 'Clay & fire' }) },
  });
  const sent = await sendTo(contact, email);
  expect(sent.pageCode).toMatch(/^[\w-]{32}$/);
  expect(sent.pageCode).not.toBe(sent.code);

  const goes = await Promise.all(
    sent.links.map(async (link) => (await open(link)).headers.get('Location')),
  );
  expect(goes).toEqual([
    `${site}/courses?a=1&utm_source=news&for=${sent.pageCode}#dates`,
    // Nothing on it is personal, so its address is not either.
    `${site}/plain?utm_source=news`,
    'https://example.com/courses?utm_source=news',
  ]);

  const personal = await open(sure(goes[0]));
  const html = await personal.text();
  expect(html).toContain('&#60;b&#62;Ada&#60;/b&#62; ');
  expect(html).toContain('Clay &#38; fire');
  expect(linksIn(html)).toContain('https://example.com/?c=Clay%20%26%20fire');
  // The code is not in what search engines and social media get.
  expect(html).not.toContain(sent.pageCode);
  expect(personal.headers.get('Cache-Control')).toBe('private, no-store');
  expect(personal.headers.get('Referrer-Policy')).toBe('strict-origin');
  expect(personal.headers.get('X-Robots-Tag')).toContain('noindex');

  const usual = await open(`${site}/courses`);
  expect(await usual.text()).toContain('you ');
  expect(usual.headers.get('Cache-Control')).toBe('no-cache');
  expect(usual.headers.get('X-Robots-Tag')).toBeNull();

  // With the address of a page, nobody can do anything else in the name of this person.
  expect((await open(`${site}/unsubscribe/${sent.pageCode}`)).status).toBe(404);
  expect((await open(`${site}/v/${sent.pageCode}`)).status).toBe(404);
  expect(await textAt(`${site}/courses?for=${sent.code}`)).toContain('you ');
});

test('it works without counting clicks, in the online version and at an old address', async () => {
  const id = await makePage('old-name', hello);
  const email = await makeEmail([`${site}/old-name`, '{{email:view_online_link}}'], {
    clicks: false,
  });
  await answer(
    admin(`/auth/api/pages/${id}/address`, { method: 'PUT', json: { address: 'new-name' } }),
  );
  const { links, text, pageCode } = await sendTo(await person(), email);
  const link = `${site}/old-name?for=${pageCode}`;
  expect(links[0]).toBe(link);
  expect(text).toContain(link);
  expect(linksIn(await textAt(sure(links[1])))).toContain(link);
  const moved = await open(link);
  expect(moved.headers.get('Location')).toBe(`/new-name?for=${pageCode}`);
  expect(await textAt(`${site}/new-name?for=${pageCode}`)).toContain('Hi Ada!');
});

test('the home page can be personal too', async () => {
  const id = await makePage('start', hello);
  const home = { method: 'PUT', json: { isHome: true } };
  await answer(admin(`/auth/api/pages/${id}/home`, home));
  const { links, pageCode } = await sendTo(
    await person(),
    await makeEmail([site], { clicks: false }),
  );
  expect(links[0]).toMatch(new RegExp(`\\?for=${pageCode}$`));
  expect(await textAt(sure(links[0]))).toContain('Hi Ada!');
});

test('an old, an unknown and a wrong code give the page for everyone', async () => {
  await makePage('codes', hello);
  const { id, pageCode } = await sendTo(await person(), await makeEmail([`${site}/codes`]));
  const at = (code: string) => textAt(`${site}/codes?${code}`);
  const sentAgo = (days: number) =>
    db
      .updateTable('sentEmails')
      .set({ startedAt: sql<Date>`now() - ${days} * interval '1 day'` })
      .where('id', '=', id)
      .execute();
  await sentAgo(89);
  expect(await at(`for=${pageCode}`)).toContain('Hi Ada!');
  await sentAgo(91);
  for (const code of [
    `for=${pageCode}`,
    `for=${'x'.repeat(32)}`,
    'for=',
    'for=1&for=2',
    'for[a]=1',
  ]) {
    expect(await at(code), code).toContain('Hi there!');
  }
});

test('a field that becomes sensitive is gone from a page right away', async () => {
  const field = { name: 'level', title: 'Level', type: 'text' };
  const { id } = await answer(admin('/auth/api/contact-fields', { json: field }), 201);
  await makePage('level', words('Level ', tag('contact:level', 'unknown')));
  const contact = await person({ fields: JSON.stringify({ level: 'expert' }) });
  const { pageCode } = await sendTo(contact, await makeEmail([`${site}/level`]));
  const at = () => textAt(`${site}/level?for=${pageCode}`);
  expect(await at()).toContain('Level expert');
  await db.updateTable('contactFields').set({ sensitive: true }).where('id', '=', id).execute();
  expect(await at()).toContain('Level unknown');
});

test('the preview shows the page as a contact gets it', async () => {
  const page = await makePage('preview', hello);
  const contact = await person();
  const path = `/auth/api/pages/${page}/preview`;
  expect(await (await admin(path)).text()).toContain('Hi there!');
  expect(await (await admin(`${path}?contact=${contact}`)).text()).toContain('Hi Ada!');
  const rights = { 'pages.view': 'all' } as const;
  const nobody = await vocator.logInWithRole(rights);
  const own = await vocator.logInWithRole({ ...rights, 'contacts.view': 'own' });
  for (const send of [nobody, own]) {
    expect((await send(path)).status).toBe(200);
    expect((await send(`${path}?contact=${contact}`)).status).toBe(404);
  }
});

test('a pattern with merge tags can be on a page, unless one is sensitive', async () => {
  const make = async (name: string, block: Block) => {
    const json = { name, synced: true, content: { format: 3, blocks: [block] } };
    await answer(admin('/auth/api/patterns', { json }), 201);
  };
  await make('Open', hello);
  await make('Secret', words(tag('contact:diet')));
  const rows: { name: string; onlyEmails: boolean }[] = await answer(admin('/auth/api/patterns'));
  expect(Object.fromEntries(rows.map(({ name, onlyEmails }) => [name, onlyEmails]))).toMatchObject({
    ...{ Open: false, Secret: true },
  });
});

test('the code comes before the place on the page', () => {
  expect(withCode('https://a.nl', 'for', 'c')).toBe('https://a.nl?for=c');
  expect(withCode('https://a.nl/b?d=1#e?f', 'for', 'c')).toBe('https://a.nl/b?d=1&for=c#e?f');
});
