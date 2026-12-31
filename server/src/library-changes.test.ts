import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { sql } from 'kysely';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { connect, migrate } from './database.ts';
import { filesDir } from './files.ts';
import { newForm } from './form-content.ts';
import { migrations } from './migrations/index.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { makePdf } from './testing-pdf.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, url, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  app = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Shop', ['files.view']);
});
beforeEach(async () => {
  await sql`
    truncate emails, email_html, email_templates, patterns, bin_items, contacts, forms, pages,
      campaigns, media_files, media_old_ids, activity cascade`.execute(db);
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
const codeOf = async (path: string, init?: Parameters<Send>[1], send = admin) => {
  const response = await send(`/auth/api${path}`, init);
  return [response.status, (await response.json()).code];
};
const remove = (path: string) => read(path, { method: 'DELETE' });
const put = (path: string, json: unknown) => read(path, { method: 'PUT', json });
const revision = () => crypto.randomUUID().replaceAll('-', '');
const load = (path: string, init?: RequestInit) => fetch(vocator.publicUrl + path, init);
const statusOf = async (path: string) => (await load(path)).status;

const picture = (background = '#4a0d2b', width = 60) =>
  sharp({ create: { width, height: 40, channels: 3, background } })
    .png()
    .toBuffer();
const sending = (body: Buffer, name: string) => ({
  method: 'POST',
  body: new Uint8Array(body),
  headers: { 'Content-Type': 'application/octet-stream', 'File-Name': encodeURIComponent(name) },
});
const upload = async (name: string, body?: Buffer): Promise<Json> =>
  read('/files', sending(body ?? (await picture()), name));
const uploadPdf = (name = 'Price list.pdf') => upload(name, makePdf());

const words = (text: string): Json => [{ type: 'text', text }];
const button = (link: string): Json => ({
  ...{ id: 'button', type: 'button', link },
  text: words('Open'),
});
const image = (picture: string): Json => ({ id: 'image', type: 'image', picture, alt: '' });

async function saveEmail(id: string, blocks: Json[]) {
  const { draft, revision: from } = await read(`/emails/${id}`);
  const to = revision();
  const content = { ...draft, subject: words('News'), blocks };
  await put(`/emails/${id}`, { name: 'News', content, from: [from], to });
  return to;
}
async function publishEmail(blocks: Json[]): Promise<string> {
  const { id } = await read('/emails', { json: { name: 'News' } });
  await read(`/emails/${id}/publish`, { json: { revision: await saveEmail(id, blocks) } });
  return id;
}
const htmlOf = async (id: string): Promise<string> => (await read(`/emails/${id}/html`)).html;

async function publishPage(blocks: Json[], address = 'clay'): Promise<string> {
  const { id } = await read('/pages', { json: { name: 'Clay', address } });
  const { draft, revision: from } = await read(`/pages/${id}`);
  const to = revision();
  const content = { ...draft, title: 'Clay', blocks };
  await put(`/pages/${id}`, { content, from: [from], to });
  await read(`/pages/${id}/publish`, { json: { revision: to } });
  return id;
}

/** The pages that the dashboard sends someone to. */
async function attention(sender = admin): Promise<string[]> {
  const init = { json: { force: true } };
  const { data } = await read('/dashboard/parts/attention/count', init, sender);
  const own = data.rows.filter(({ text }: Json) => text === '{name} misses something');
  return own.map(({ to }: Json) => to).toSorted();
}

test('files with the same name at the same moment all get an address', async () => {
  const body = await picture();
  const all = await Promise.all([1, 2, 3].map(() => upload('Summer sale.png', body)));
  expect(all.map(({ path }) => path).toSorted()).toEqual([
    '/media/summer-sale-2.png',
    '/media/summer-sale-3.png',
    '/media/summer-sale.png',
  ]);
  // Another type has another address by itself.
  expect((await uploadPdf('Summer sale.pdf')).path).toBe('/media/summer-sale.pdf');
  // Another name does not change the address.
  const [first] = all;
  await put(`/files/${first?.id}`, { name: 'Winter', alt: '' });
  expect((await read(`/files/${first?.id}`)).path).toBe(first?.path);
});

test('a PDF is only shown as a PDF, whatever is in it', async () => {
  const pdf = await uploadPdf();
  expect(pdf).toMatchObject({ name: 'Price list', type: 'pdf', width: null, hidden: false });
  const response = await load(pdf.path);
  const headers = Object.fromEntries(response.headers);
  expect(headers).toMatchObject({
    ...{ 'content-type': 'application/pdf', 'x-content-type-options': 'nosniff' },
    'content-disposition': 'inline; filename="price-list.pdf"',
    'cache-control': 'public, no-cache',
  });
  expect(headers['content-security-policy']).toContain("default-src 'none'");
  expect(headers).not.toHaveProperty('x-robots-tag');
  expect(Buffer.from(await response.arrayBuffer()).equals(makePdf())).toBe(true);
  expect(await statusOf(`${pdf.path}.play.jpg`)).toBe(404);

  for (const [body, code] of [
    [Buffer.from('<html><script>alert(1)</script>'), 'no-library-file'],
    [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'no-library-file'],
    [Buffer.from('%PDF-1.7<script>alert(1)</script>'), 'broken-file'],
    [makePdf('/OpenAction <</S /JavaScript /JS (x)>>'), 'pdf-script'],
  ] as const) {
    expect(await codeOf('/files', sending(body, 'a.pdf'))).toEqual([400, code]);
  }
});

test('a deleted file is in no list, choice, search, request or address', async () => {
  const [clay, pdf] = [await upload('Clay.png'), await uploadPdf('Clay prices.pdf')];
  const lists = async () => {
    const answers = {
      list: await read('/files'),
      pdfs: await read('/files/pdfs'),
      search: await read('/search', { json: { typed: 'clay' } }),
      api: (await app('GET', '/files')).json,
    };
    return Object.entries(answers).flatMap(([name, answer]) =>
      [clay, pdf].some(({ id }) => JSON.stringify(answer).includes(id)) ? [name] : [],
    );
  };
  expect(await lists()).toEqual(['list', 'pdfs', 'search', 'api']);
  await remove(`/files/${clay.id}`);
  await remove(`/files/${pdf.id}`);
  expect(await lists()).toEqual([]);
  expect(await codeOf(`/files/${clay.id}`)).toEqual([404, 'no-picture']);
  expect(await codeOf(`/files/${clay.id}/uses`)).toEqual([404, 'no-picture']);
  expect((await app('GET', `/files/${clay.id}`)).status).toBe(404);
  for (const { path } of [clay, pdf]) {
    expect(await statusOf(path)).toBe(404);
  }
  // Again changes nothing.
  await remove(`/files/${clay.id}`);
  expect((await read('/bin')).total).toBe(2);
});

test('only who may see it in the bin can open a file there', async () => {
  const clay = await upload('Clay.png');
  await put(`/files/${clay.id}`, { name: 'Clay', alt: 'A bowl' });
  await remove(`/files/${clay.id}`);
  const second = await upload('Clay.png');
  expect(second.path).toBe(clay.path);
  await remove(`/files/${second.id}`);
  const { items } = await read('/bin?kind=file');
  expect(items.map(({ about }: Json) => about)).toEqual([
    { path: '/media/trashed/clay-2.png' },
    { path: '/media/trashed/clay.png', detail: 'A bowl' },
  ]);

  const at = '/media/trashed/clay.png';
  const opened = await admin(at);
  expect(opened.status).toBe(200);
  expect(Object.fromEntries(opened.headers)).toMatchObject({
    ...{ 'cache-control': 'private, no-store', 'content-type': 'image/png' },
    'x-robots-tag': expect.stringContaining('noindex'),
    'cross-origin-resource-policy': 'same-origin',
  });
  const missing = await load('/media/trashed/nothing.png');
  const without = await load(at);
  expect([without.status, await without.text()]).toEqual([404, await missing.text()]);
  expect(without.headers.get('cache-control')).toBe('no-store');
  const writer = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.edit': 'all' });
  expect((await writer(at)).status).toBe(404);
  expect((await writer(`/auth/api/bin/file/${clay.id}/restore`, { json: {} })).status).not.toBe(
    200,
  );
  // What left the bin has no address there any more.
  await read(`/bin/file/${second.id}/restore`, { json: {} });
  expect((await admin('/media/trashed/clay-2.png')).status).toBe(404);
  expect(await statusOf('/media/clay.png')).toBe(200);
});

test('a new file at the address of a deleted one shows everywhere that had it', async () => {
  const [old, pdf] = [await upload('Clay.png'), await uploadPdf()];
  const link = vocator.publicUrl + pdf.path;
  const email = await publishEmail([image(old.id), button(link)]);
  const page = await publishPage([image(old.id)]);
  expect(await htmlOf(email)).toContain(vocator.publicUrl + old.path);

  expect(await read(`/files/${old.id}/uses`)).toMatchObject({
    emails: [{ id: email, name: 'News', live: true, sent: 0 }],
    pages: [{ id: page, name: 'Clay', published: true }],
    hidden: 0,
  });
  expect((await read(`/files/${pdf.id}/uses`)).emails).toHaveLength(1);
  // Someone who may not see landing pages only hears that there is something.
  const writer = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect(await read(`/files/${old.id}/uses`, {}, writer)).toMatchObject({ pages: [], hidden: 1 });

  await remove(`/files/${old.id}`);
  await remove(`/files/${pdf.id}`);
  expect(await statusOf(old.path)).toBe(404);
  const gone = [
    { at: 'image', problem: 'gone' },
    { at: 'button', problem: 'file-gone' },
  ];
  expect((await read(`/emails/${email}`)).problems).toEqual(gone);

  // A file of another type gets another address.
  const jpeg = await sharp(await picture())
    .jpeg()
    .toBuffer();
  expect((await upload('Clay.jpg', jpeg)).path).toBe('/media/clay.jpg');
  expect((await read(`/emails/${email}`)).problems).toEqual(gone);

  const next = await upload('Clay.png', await picture('#ffffff', 80));
  expect(next.path).toBe(old.path);
  expect((await uploadPdf()).path).toBe(pdf.path);
  expect((await read(`/emails/${email}`)).problems).toEqual([]);
  expect((await read(`/pages/${page}`)).problems).toEqual([]);
  // The editor asks for the ID that is in the block.
  expect(await read(`/files/${old.id}`)).toMatchObject({ id: next.id, width: 80 });
  expect(await htmlOf(email)).toContain(vocator.publicUrl + next.path);
  expect(await read(`/files/${next.id}/uses`)).toMatchObject({
    ...{ emails: [{ id: email }], pages: [{ id: page }] },
  });
});

test('a restored file gets its address back, or another one when that is taken', async () => {
  const old = await upload('Clay.png');
  const email = await publishEmail([image(old.id)]);
  await remove(`/files/${old.id}`);
  await read(`/bin/file/${old.id}/restore`, { json: {} });
  expect(await read(`/files/${old.id}`)).toMatchObject({ id: old.id, path: old.path });
  expect((await read(`/emails/${email}`)).problems).toEqual([]);

  await remove(`/files/${old.id}`);
  const next = await upload('Clay.png', await picture('#ffffff', 80));
  const [item] = (await read('/bin?kind=file')).items;
  expect(item.warning).toEqual({ address: 'clay.png' });
  const restore = `/bin/file/${old.id}/restore`;
  expect(await codeOf(restore, { json: {} })).toEqual([409, 'address-taken']);
  await read(restore, { json: { warned: true } });
  const { files } = await read('/files');
  expect(files.map(({ path }: Json) => path).toSorted()).toEqual([
    '/media/clay-2.png',
    '/media/clay.png',
  ]);
  // What had the old one goes on with the new one.
  expect(await read(`/files/${old.id}`)).toMatchObject({ id: next.id });
  expect((await read(`/emails/${email}`)).problems).toEqual([]);
  // The same again, with the one that took its place.
  await remove(`/files/${next.id}`);
  expect(await codeOf(`/files/${old.id}`)).toEqual([404, 'no-picture']);
  await read(`/bin/file/${next.id}/restore`, { json: {} });
  expect(await read(`/files/${old.id}`)).toMatchObject({ id: next.id });
});

test('deleting for good takes the file off the disk, also after a crash', async () => {
  const all = [await upload('A.png'), await uploadPdf(), await upload('C.png')];
  const places = await db.selectFrom('mediaFiles').select(['id', 'stored']).execute();
  const isThere = ({ id }: Json) =>
    existsSync(join(filesDir(), sure(places.find((place) => place.id === id)).stored));
  for (const { id } of all) {
    await remove(`/files/${id}`);
  }
  expect(all.map(isThere)).toEqual([true, true, true]);
  await remove(`/bin/file/${all[0]?.id}`);
  expect(all.map(isThere)).toEqual([false, true, true]);
  expect((await admin('/media/trashed/a.png')).status).toBe(404);

  // The row was gone, and then the server stopped.
  await db.deleteFrom('mediaFiles').where('id', '=', all[2]?.id).execute();
  await sql`update bin_items set deleted_at = now() - interval '31 days'`.execute(db);
  const log = { log: vi.fn(), error: vi.fn() };
  await vocator.app.cleanUpBin(new AbortController().signal, log);
  expect(all.map(isThere)).toEqual([false, false, false]);
  expect((await read('/bin')).total).toBe(0);
});

test('hiding an address changes it in what is live, and not in what people got', async () => {
  const [pdf, clay] = [await uploadPdf(), await upload('Clay.png')];
  const link = vocator.publicUrl + pdf.path;
  const email = await publishEmail([image(clay.id), button(link)]);
  const page = await publishPage([image(clay.id), button(link)]);
  const form = await read('/forms', { json: { name: 'Form' } });
  await db
    .updateTable('forms')
    .set({ draft: { ...newForm('en'), after: { type: 'page', link } } as never })
    .where('id', '=', form.id)
    .execute();
  const step = (id: string, type: string, settings: unknown) => ({ id, type, settings });
  const content = {
    ...{ format: 1, start: { type: 'segment' } },
    steps: [
      step('note', 'note', { text: `See ${link}` }),
      // Whoever clicked the old address still did that.
      step('wait', 'wait', { for: 'link', email, link }),
    ],
  };
  const { id: campaign } = await db
    .insertInto('campaigns')
    .values({
      ...{ name: 'Welcome', draft: content as never, revision: revision() },
      ...{ createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { rows: before } = await sql`select id, html from email_html`.execute(db);

  const hidden = await put(`/files/${pdf.id}/hidden`, { hidden: true, note: 'New address' });
  expect(hidden).toMatchObject({ hidden: true, id: pdf.id });
  expect(hidden.path).toMatch(/^\/media\/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}\.pdf$/);
  expect(await statusOf(pdf.path)).toBe(404);
  const opened = await load(hidden.path);
  expect(opened.status).toBe(200);
  expect(opened.headers.get('x-robots-tag')).toContain('noindex');

  const now = vocator.publicUrl + hidden.path;
  const live = await read(`/emails/${email}`);
  expect(live.versions).toMatchObject([{ number: 2, note: 'New address' }, { number: 1 }]);
  expect(live.problems).toEqual([]);
  expect(live.draft.blocks[1].link).toBe(now);
  expect(await htmlOf(email)).toContain(now);
  expect(await htmlOf(email)).not.toContain(link);
  const { rows: after } = await sql`select id, html from email_html`.execute(db);
  expect(after).toEqual(expect.arrayContaining(before));
  // What goes out from now on.
  const newest = async () => {
    const { rows } = await sql<{ html: unknown }>`
      select html from email_html join email_version_html on html_id = email_html.id
      order by email_version_html.id desc limit 1`.execute(db);
    return JSON.stringify(rows);
  };
  expect(await newest()).toContain(now);
  expect(await newest()).not.toContain(link);
  // A click on the new link counts as one on the old link.
  expect(await db.selectFrom('emailLinkFixes').select(['link', 'address']).execute()).toEqual([
    { link, address: now },
  ]);

  const body = await (await load('/clay')).text();
  expect(body).toContain(now);
  expect(body).not.toContain(link);
  expect((await read(`/pages/${page}`)).problems).toEqual([]);
  expect((await read(`/forms/${form.id}`)).draft.after.link).toBe(now);
  const { draft } = await db
    .selectFrom('campaigns')
    .select('draft')
    .where('id', '=', campaign)
    .executeTakeFirstOrThrow();
  expect(draft.steps.map(({ settings }) => settings)).toEqual([
    { text: `See ${now}` },
    { for: 'link', email, link },
  ]);

  // The block has the ID of a picture, so the email itself does not change. Only its HTML does.
  const shown = await put(`/files/${clay.id}/hidden`, { hidden: true });
  expect((await read(`/emails/${email}`)).versions).toHaveLength(2);
  expect(await newest()).toContain(shown.path);
  expect(await newest()).toContain(now);
  expect(await (await load('/clay')).text()).toContain(shown.path);
  // The same again does nothing, and back gives the name.
  expect(await put(`/files/${clay.id}/hidden`, { hidden: true })).toEqual(shown);
  const back = await put(`/files/${clay.id}/hidden`, { hidden: false });
  expect(back).toMatchObject({ hidden: false, path: '/media/clay.png' });
  expect(await statusOf(shown.path)).toBe(404);
  expect(await newest()).toContain(back.path);
});

test('an email that changed since its last version stays changed after hiding', async () => {
  const pdf = await uploadPdf();
  const link = vocator.publicUrl + pdf.path;
  const [same, changed] = [await publishEmail([button(link)]), await publishEmail([button(link)])];
  await saveEmail(changed, [button(link), { id: 'line', type: 'line' }]);
  const isPublished = async (id: string) => {
    const row = await db
      .selectFrom('emails')
      .select(['revision', 'publishedRevision'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    return row.revision === row.publishedRevision;
  };
  expect([await isPublished(same), await isPublished(changed)]).toEqual([true, false]);
  await put(`/files/${pdf.id}/hidden`, { hidden: true });
  expect([await isPublished(same), await isPublished(changed)]).toEqual([true, false]);
});

test('hiding a file never changes something that a role may not change', async () => {
  const pdf = await uploadPdf();
  const page = await publishPage([button(vocator.publicUrl + pdf.path)]);
  const writer = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.edit': 'all' });
  const path = `/files/${pdf.id}/hidden`;
  const init = { method: 'PUT', json: { hidden: true } };
  expect(await codeOf(path, init, writer)).toEqual([403, 'file-in-other-things']);
  expect(await statusOf(pdf.path)).toBe(200);
  await remove(`/pages/${page}`);
  await remove(`/bin/page/${page}`);
  await read(path, init, writer);
  expect(await statusOf(pdf.path)).toBe(404);
});

test('the permissions of the library', async () => {
  const pdf = await uploadPdf();
  const change = { method: 'PUT', json: { name: 'New', alt: '' } };
  for (const area of ['emails', 'forms', 'pages']) {
    const viewer = await vocator.logInWithRole({ [`${area}.view`]: 'all' });
    expect((await read('/files', {}, viewer)).total).toBe(1);
    expect((await codeOf('/files', sending(makePdf(), 'a'), viewer))[0]).toBe(403);
    const editor = await vocator.logInWithRole({
      ...{ [`${area}.view`]: 'all', [`${area}.edit`]: 'all' },
    });
    await read(`/files/${pdf.id}`, change, editor);
    expect((await codeOf(`/files/${pdf.id}`, { method: 'DELETE' }, editor))[0]).toBe(403);
  }
  const stranger = await vocator.logInWithRole({ 'contacts.view': 'all' });
  for (const path of ['/files', '/files/pdfs', `/files/${pdf.id}`, `/files/${pdf.id}/uses`]) {
    expect((await codeOf(path, {}, stranger))[0], path).toBe(403);
  }
  const found = await read('/search', { json: { typed: 'New' } }, stranger);
  expect(JSON.stringify(found)).not.toContain(pdf.id);
});

test('the dashboard says what misses a file, to who may see that', async () => {
  const pdf = await uploadPdf();
  const link = vocator.publicUrl + pdf.path;
  const email = await publishEmail([button(link)]);
  const page = await publishPage([button(link)]);
  expect(await attention()).toEqual([]);
  await remove(`/files/${pdf.id}`);
  expect(await attention()).toEqual([`/emails/${email}`, `/pages/${page}`]);
  const writer = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect(await attention(writer)).toEqual([`/emails/${email}`]);
  await read(`/bin/file/${pdf.id}/restore`, { json: {} });
  expect(await attention()).toEqual([]);
});

test('an app reads files with its own permission, also hidden ones', async () => {
  const pdf = await uploadPdf();
  const hidden = await put(`/files/${pdf.id}/hidden`, { hidden: true });
  await upload('Clay.png');
  expect((await app('GET', '/files')).json.data).toHaveLength(2);
  expect((await app('GET', '/files?type=pdf')).json).toMatchObject({
    data: [{ id: pdf.id, hidden: true, url: vocator.publicUrl + hidden.path, type: 'pdf' }],
    next: null,
  });
  expect((await app('GET', `/files/${pdf.id}`)).json).toMatchObject({ name: 'Price list' });
  const other = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Old', ['emails.view']);
  expect((await other('GET', '/files')).status).toBe(403);
  expect((await other('GET', `/files/${pdf.id}`)).status).toBe(403);
});

test('the activity log says who did what with a file', async () => {
  const { id } = await uploadPdf();
  await put(`/files/${id}`, { name: 'Prices', alt: '' });
  await put(`/files/${id}/hidden`, { hidden: true });
  await put(`/files/${id}/hidden`, { hidden: false });
  await remove(`/files/${id}`);
  await read(`/bin/file/${id}/restore`, { json: {} });
  await remove(`/files/${id}`);
  await remove(`/bin/file/${id}`);
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'subjectName'])
    .orderBy('at')
    .orderBy('id')
    .execute();
  expect(entries.map(({ kind, subjectName }) => `${kind} ${subjectName}`)).toEqual([
    'file.added Price list',
    ...['file.changed', 'file.hidden', 'file.shown', 'file.deleted'].map(
      (kind) => `${kind} Prices`,
    ),
    ...['bin.restored', 'file.deleted', 'bin.erased'].map((kind) => `${kind} Prices`),
  ]);
});

test('pictures from before keep their address, and emails still know them', async () => {
  const name = `${new URL(url).pathname.slice(1)}_library`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  onTestFinished(async () => {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  });
  const before = Object.entries(migrations).filter(([name]) => name < '0097');
  await migrate(old, 'migrations', Object.fromEntries(before));
  const ids = [1, 2, 3, 4].map(() => crypto.randomUUID());
  const [used, loose, email, version] = ids;
  await sql`
    insert into pictures (id, name, type, width, height, size, alt) values
      (${used}, 'Clay', 'png', 60, 40, 3, 'A bowl'),
      (${loose}, 'Clay', 'jpg', 6, 4, 3, '')`.execute(old);
  await sql`
    insert into emails (id, name, draft, revision) values (${email}, 'News', '{}', 'a')`.execute(
    old,
  );
  await sql`
    insert into email_versions (id, email_id, number, content, maker_name)
    values (${version}, ${email}, 1, '{}', 'Ada')`.execute(old);
  const html = JSON.stringify([`<img src="https://a.com/media/${used}.png">`]);
  await sql`
    with made as (
      insert into email_html (hash, html, plain) values ('x', ${html}::jsonb, '[]') returning id
    ) insert into email_version_html (version_id, html_id) select ${version}, id from made`.execute(
    old,
  );
  await sql`insert into email_version_pictures values (${version}, ${used})`.execute(old);

  await migrate(old, 'migrations', migrations);
  const { rows } = await sql`
    select id, name, alt, address, stored, hidden, deleted_at from media_files
    order by type`.execute(old);
  const same = { name: 'Clay', hidden: false, deletedAt: null };
  expect(rows).toEqual([
    { ...same, id: loose, alt: '', address: `${loose}.jpg`, stored: `pictures/${loose}.jpg` },
    { ...same, id: used, alt: 'A bowl', address: `${used}.png`, stored: `pictures/${used}.png` },
  ]);
  const { rows: files } = await sql`select address from email_html_files`.execute(old);
  expect(files).toEqual([{ address: `${used}.png` }]);
});
