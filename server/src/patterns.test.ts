import { sql } from 'kysely';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { connect, migrate } from './database.ts';
import {
  Content,
  expand,
  findBlockProblems,
  PatternContent,
  patternLimits,
  type Block,
  type Leaf,
} from './email-content.ts';
import { ownLook } from './email-style.ts';
import { migrations } from './migrations/index.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';
import { writeZip } from './zip.ts';

const { db, url, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const path = '/auth/api/patterns';
const emails = '/auth/api/emails';
const rights: Permissions = {
  ...{ 'emails.view': 'all', 'emails.edit': 'all', 'emails.delete': 'all' },
  ...{ 'patterns.view': 'all', 'patterns.edit': 'all', 'patterns.delete': 'all' },
};

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

const put = (json: unknown) => ({ method: 'PUT', json });
const remove = { method: 'DELETE' };
const newRevision = () => crypto.randomUUID().replaceAll('-', '');

async function answer(response: Response | Promise<Response>, status = 200) {
  const { status: found, ...rest } = await response;
  const body = await (await response).text();
  expect([found, found === status ? '' : body], JSON.stringify(rest)).toEqual([status, '']);
  return body.startsWith('{') || body.startsWith('[') ? JSON.parse(body) : body;
}

async function expectRefused(response: Promise<Response>, status: number, code: string) {
  const answered = await response;
  expect([answered.status, (await answered.json()).code]).toEqual([status, code]);
}

const text = (words: string, id = 'text'): Leaf => ({
  ...{ id, type: 'text' },
  lines: [{ text: [{ type: 'text', text: words }] }],
});
const footer = (words: string, link = 'https://example.com/stop'): Block[] => [
  {
    ...{ id: 'footer', type: 'text' },
    lines: [
      {
        text: [
          { type: 'text', text: `${words} for ` },
          { type: 'field', field: 'contact:first_name', fallback: 'you' },
        ],
      },
    ],
  },
  { id: 'stop', type: 'button', text: [{ type: 'text', text: 'Stop' }], link },
];
const use = (pattern: string, id = 'use'): Block => ({ id, type: 'pattern', pattern });
const content = (...blocks: Block[]): Content => ({
  ...{ format: 3, blocks, preview: [] },
  subject: [{ type: 'text', text: 'Hello' }],
});

/** Makes a pattern and gives its id. */
const make = async (blocks: Block[], synced = true, name = 'Footer'): Promise<string> =>
  (await answer(send(path, { json: { name, synced, content: { format: 3, blocks } } }), 201)).id;

const read = (id: string) => answer(send(`${path}/${id}`));
const readEmail = (id: string) => answer(send(`${emails}/${id}`));

/** Saves over whatever is there now. */
async function save(address: string, draft: object, name = 'Newsletter') {
  const { revision } = await answer(send(address));
  const to = newRevision();
  await answer(send(address, put({ name, content: draft, from: [revision], to })));
  return to;
}

async function makeEmail(draft: Content, name = 'Newsletter'): Promise<string> {
  const { id } = await answer(send(emails, { json: { name } }), 201);
  await save(`${emails}/${id}`, draft, name);
  return id;
}

async function publish(address: string) {
  const { revision } = await answer(send(address));
  return answer(send(`${address}/publish`, { json: { revision } }), 201);
}

const preview = (id: string, version?: string): Promise<string> =>
  answer(send(`${emails}/${id}/preview?person=sample${version ? `&version=${version}` : ''}`));

async function upload(): Promise<{ id: string; path: string }> {
  const picture = sharp({ create: { width: 60, height: 40, channels: 3, background: '#4a0d2b' } });
  const body = (await picture.png().toBuffer()) as BodyInit;
  const headers = { 'Content-Type': 'image/png', 'Picture-Name': 'Clay' };
  return answer(send('/auth/api/pictures', { method: 'POST', body, headers }), 201);
}

const entries = async () =>
  (
    await db
      .selectFrom('activity')
      .select(['kind', 'subjectName', 'details'])
      .where('kind', 'like', 'pattern.%')
      .orderBy('at')
      .orderBy('id')
      .execute()
  ).map((entry) => Object.values(entry));

test('every route needs its permission', async () => {
  const id = await make(footer('Clay'));
  const { revision } = await read(id);
  const draft = { format: 3, blocks: footer('X') };
  const json = (synced: boolean) => ({ name: 'X', synced, content: draft });
  const routes: [string, string, Parameters<Send>[1]?][] = [
    ['patterns.view', path],
    ['patterns.view', `${path}/${id}`],
    ['patterns.view', `${path}/${id}/uses`],
    ['patterns.view', `${path}/${id}/preview`],
    ['patterns.edit', path, { json: json(false) }],
    ['patterns.edit', `${path}/${id}`, put({ content: draft, from: ['x'], to: 'x' })],
    ['patterns.edit', `${path}/${id}/name`, put({ name: 'X' })],
    ['patterns.edit', `${path}/${id}/publish`, { json: { revision } }],
    ['patterns.edit', `${path}/${id}/discard`, { json: { revision } }],
    ['patterns.delete', `${path}/${id}`, remove],
  ];
  for (const permission of [undefined, 'emails.edit', 'patterns.view', 'patterns.edit']) {
    const someone = await vocator.logInWithRole({ ...(permission && { [permission]: 'all' }) });
    for (const [needed, address, init] of routes) {
      if (needed !== permission) {
        await expectRefused(someone(address, init), 403, 'not-allowed');
      } else if (needed === 'patterns.view') {
        await answer(someone(address, init));
      }
    }
    // What a synced pattern changes is emails.
    await expectRefused(someone(path, { json: json(true) }), 403, 'not-allowed');
    const publishing = someone(`${path}/${id}/publish`, { json: { revision } });
    await expectRefused(publishing, 403, 'not-allowed');
  }
  for (const [, address, init] of routes) {
    expect((await vocator.browser()(address, init)).status).toBe(401);
  }
  // Whoever sees emails also needs what is in them.
  const writer = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect((await answer(writer(`${path}/${id}/blocks`))).blocks).toEqual(footer('Clay'));
  const other = await vocator.logInWithRole({ 'users.view': 'all' });
  await expectRefused(other(`${path}/${id}/blocks`), 403, 'not-allowed');
  expect(await read(id)).toMatchObject({ name: 'Footer', revision });

  // A role with one of them gets the ones that it needs.
  const admin = await vocator.logInAsAdmin();
  const role = { name: 'Designer', description: '', permissions: { 'patterns.edit': 'all' } };
  await answer(admin('/auth/api/roles', { json: role }), 201);
  const { roles } = await answer(admin('/auth/api/roles'));
  expect(roles.find(({ name }: { name: string }) => name === 'Designer').permissions).toEqual({
    ...{ 'patterns.edit': 'all', 'patterns.view': 'all', 'emails.view': 'all' },
  });
});

test('a new pattern without blocks starts empty, and a synced one is not published yet', async () => {
  await db.deleteFrom('activity').execute();
  const start = async (synced: boolean): Promise<string> =>
    (await answer(send(path, { json: { name: 'New', synced } }), 201)).id;
  const row = async (id: string) =>
    (await answer(send(path))).find((one: { id: string }) => one.id === id);
  const normal = await read(await start(false));
  expect(normal.draft.blocks).toMatchObject([{ type: 'text', lines: [{ text: [] }] }]);

  const id = await start(true);
  expect(await row(id)).toMatchObject({ synced: true, published: false, changed: true });
  const { revision, publishedRevision } = await read(id);
  expect(publishedRevision).toBeNull();
  const early = send(`${path}/${id}/publish`, { json: { revision } });
  await expectRefused(early, 400, 'pattern-not-finished');

  await save(`${path}/${id}`, { format: 3, blocks: footer('First') });
  const next = await read(id);
  await answer(send(`${path}/${id}/publish`, { json: { revision: next.revision } }));
  expect(await row(id)).toMatchObject({ published: true, changed: false });
  const email = await makeEmail(content(use(id)));
  expect(await preview(email)).toContain('First for');

  const empty = { name: 'New', synced: false, content: { format: 3, blocks: [] } };
  await expectRefused(send(path, { json: empty }), 400, 'check-input');
  const writer = await vocator.logInWithRole({ 'patterns.edit': 'all' });
  const json = { name: 'New', synced: true };
  await expectRefused(writer(path, { json }), 403, 'not-allowed');
  expect(await entries()).toEqual([
    ['pattern.made', 'New', { synced: false }],
    ['pattern.made', 'New', { synced: true }],
    ['pattern.published', 'New', {}],
  ]);
});

test('a draft can be looked at next to the live version, and discarded', async () => {
  const id = await make(footer('Live'));
  await db.deleteFrom('activity').execute();
  const address = `${path}/${id}`;
  const email = await makeEmail(content(use(id)));
  const discard = (revision: string) => send(`${address}/discard`, { json: { revision } });
  const first = await read(id);
  await answer(discard(first.revision));
  expect(await read(id)).toEqual(first);

  const changed = await save(address, { format: 3, blocks: footer('Draft') });
  expect(await answer(send(`${address}/preview`))).toContain('Draft for');
  expect(await answer(send(`${address}/preview?version=live`))).toContain('Live for');
  await expectRefused(discard(first.revision), 409, 'draft-changed');
  await answer(discard(changed));
  const now = await read(id);
  expect(now.draft).toEqual(first.draft);
  expect(now.revision).toBe(now.publishedRevision);
  expect(await preview(email)).toContain('Live for');
  expect(await entries()).toEqual([['pattern.discarded', 'Footer', {}]]);

  // Whoever still had it open hears it, whichever version they had.
  for (const from of [changed, first.revision]) {
    const late = {
      content: { format: 3, blocks: footer('Late') },
      from: [from],
      to: newRevision(),
    };
    await expectRefused(send(address, put(late)), 409, 'draft-changed');
  }

  // Without a live version there is nothing to go back to.
  const { id: fresh } = await answer(send(path, { json: { name: 'X', synced: false } }), 201);
  const { revision } = await read(fresh);
  const refused = send(`${path}/${fresh}/discard`, { json: { revision } });
  await expectRefused(refused, 404, 'no-pattern');
  await expectRefused(send(`${path}/${fresh}/preview?version=live`), 404, 'no-pattern');
});

test('patterns have a category, spelled the same everywhere', async () => {
  const add = async (name: string, category?: string) => {
    const json = { name, synced: false, ...(category !== undefined && { category }) };
    return (await answer(send(path, { json }), 201)).id;
  };
  const [one, two, none] = [
    await add('One', ' Headers '),
    await add('Two', 'HEADERS'),
    await add('X'),
  ];
  const categories = async () => {
    const list: { id: string; category: string }[] = await answer(send(path));
    return [one, two, none].map((id) => sure(list.find((row) => row.id === id)).category);
  };
  expect(await categories()).toEqual(['Headers', 'Headers', '']);

  await db.deleteFrom('activity').execute();
  const change = (id: string, json: object) => answer(send(`${path}/${id}/name`, put(json)));
  await change(one, { name: 'One', category: 'headers' });
  await change(two, { name: 'Two', category: '' });
  await change(none, { name: 'X', category: 'Footers' });
  // Only a new name leaves the category as it is.
  await change(none, { name: 'Y' });
  expect(await categories()).toEqual(['Headers', '', 'Footers']);
  expect(await read(none)).toMatchObject({ name: 'Y', category: 'Footers' });
  expect(await entries()).toEqual([['pattern.renamed', 'Y', { name: ['X', 'Y'] }]]);
  const long = { name: 'X', category: 'x'.repeat(61) };
  await expectRefused(send(`${path}/${one}/name`, put(long)), 400, 'check-input');
});

test('someone inserts the live version of a normal pattern, and nothing else changes', async () => {
  const id = await make([text('Live')], false);
  const synced = await make(footer('Clay'));
  const address = `${path}/${id}`;
  const row = async () => {
    const list = await answer(send(path));
    return list.find((one: { id: string }) => one.id === id);
  };
  const inserted = async () => (await answer(send(`${address}/blocks`))).blocks;
  expect(await row()).toMatchObject({ published: true, changed: false, types: ['text'] });

  const blocks = [text('', 'open'), use(synced)];
  const revision = await save(address, { format: 3, blocks });
  expect(await inserted()).toEqual([text('Live')]);
  expect(await row()).toMatchObject({ changed: true, hasSynced: false, types: ['text'] });

  // Whoever may change patterns can do this, because it changes no email. It can be unfinished.
  const designer = await vocator.logInWithRole({ 'patterns.edit': 'all' });
  await db.deleteFrom('activity').execute();
  const publishing = designer(`${address}/publish`, { json: { revision } });
  expect(await answer(publishing)).toEqual({ emails: 0, pages: 0 });
  expect(await inserted()).toEqual(blocks);
  expect(await row()).toMatchObject({
    ...{ changed: false, hasSynced: true, types: ['text', 'pattern'] },
  });
  expect(await entries()).toEqual([['pattern.published', 'Footer', {}]]);

  // The live version counts as a use, also when the draft does not have it any more.
  const empty = await save(address, { format: 3, blocks: [] });
  const { patterns } = await answer(send(`${path}/${synced}/uses`));
  expect(patterns).toEqual([{ id, name: 'Footer' }]);
  const nothing = send(`${address}/publish`, { json: { revision: empty } });
  await expectRefused(nothing, 400, 'pattern-not-finished');
});

test('make, change, rename and delete a normal pattern', async () => {
  await db.deleteFrom('activity').execute();
  const id = await make([text('Old')], false, ' Header ');
  expect(await read(id)).toMatchObject({
    ...{ name: 'Header', synced: false, problems: [] },
    draft: { format: 3, blocks: [text('Old')] },
  });
  const { revision } = await read(id);
  await save(`${path}/${id}`, { format: 3, blocks: [text('')] });
  expect((await read(id)).problems).toEqual([{ at: 'text', problem: 'empty' }]);
  expect((await answer(send(`${path}/${id}/blocks`))).blocks).toEqual([text('Old')]);
  const late = put({ content: { format: 3, blocks: [] }, from: [revision], to: newRevision() });
  await expectRefused(send(`${path}/${id}`, late), 409, 'draft-changed');

  await answer(send(`${path}/${id}/name`, put({ name: 'Top' })));
  await answer(send(`${path}/${id}/name`, put({ name: 'Top' })));
  await expectRefused(send(`${path}/${id}/name`, put({ name: ' ' })), 400, 'check-input');
  const list = await answer(send(path));
  expect(list.find((pattern: { id: string }) => pattern.id === id)).toMatchObject({
    ...{
      name: 'Top',
      synced: false,
      published: true,
      changed: true,
      hasSynced: false,
      emails: 0,
    },
    changedBy: 'Someone',
  });

  await answer(send(`${path}/${id}`, remove));
  await answer(send(`${path}/${id}`, remove));
  for (const address of ['', '/preview']) {
    await expectRefused(send(`${path}/${id}${address}`), 404, 'no-pattern');
  }
  await expectRefused(send(`${path}/${id}/name`, put({ name: 'X' })), 404, 'no-pattern');
  expect(await entries()).toEqual([
    ['pattern.made', 'Header', { synced: false }],
    ['pattern.renamed', 'Top', { name: ['Header', 'Top'] }],
    ['pattern.deleted', 'Top', {}],
  ]);
});

test('what is in a pattern follows the same rules as an email', () => {
  const isGood = (blocks: unknown[]) => PatternContent.safeParse({ format: 3, blocks }).success;
  const section = (...blocks: unknown[]) => ({ id: 'g', type: 'section', blocks });
  const columns = (...blocks: unknown[]) => ({
    ...{ id: 'c', type: 'columns' },
    columns: [
      { width: 1, blocks },
      { width: 1, blocks: [] },
    ],
  });
  const inside = use(crypto.randomUUID());
  expect(isGood([section(columns(text('Hi'))), inside])).toBe(true);
  expect(isGood([section(section())])).toBe(false);
  expect(isGood([columns(columns())])).toBe(false);
  // A pattern that someone changes later could bring a group into these.
  expect(isGood([section(inside)])).toBe(false);
  expect(isGood([columns(inside)])).toBe(false);
  expect(Content.safeParse(content(section(inside) as Block)).success).toBe(false);

  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => text('Hi', `${index}`));
  expect(isGood([section(...many(patternLimits.blocks - 1))])).toBe(true);
  expect(isGood([section(...many(patternLimits.blocks))])).toBe(false);
  const uses = Array.from({ length: patternLimits.inEmail + 1 }, () => inside);
  expect(Content.safeParse(content(...uses)).success).toBe(false);
});

test('a synced pattern takes no other one, and has to be finished', async () => {
  const id = await make(footer('Clay'));
  const ask = (blocks: Block[], synced = true) =>
    send(path, { json: { name: 'X', synced, content: { format: 3, blocks } } });
  await expectRefused(ask([text('Hi'), use(id)]), 400, 'pattern-in-pattern');
  await expectRefused(ask([text('')]), 400, 'pattern-not-finished');
  await expectRefused(ask(footer('Clay', 'javascript:alert(1)')), 400, 'pattern-not-finished');
  await expectRefused(ask([]), 400, 'check-input');
  const { revision } = await read(id);
  const change = { content: { format: 3, blocks: [use(id)] }, from: [revision], to: newRevision() };
  await expectRefused(send(`${path}/${id}`, put(change)), 400, 'pattern-in-pattern');
  expect((await read(id)).draft.blocks).toEqual(footer('Clay'));

  // A normal one can have it, and can be unfinished.
  const normal = await make([text(''), use(id)], false, 'Bottom');
  const list = await answer(send(path));
  expect(list.find((one: { id: string }) => one.id === normal)).toMatchObject({ hasSynced: true });
  expect(await answer(send(`${path}/${id}/uses`))).toEqual({
    ...{ emails: [], pages: [], templates: [] },
    patterns: [{ id: normal, name: 'Bottom' }],
  });
});

test('the ids of what is in a pattern are the same every time, and differ in every place', () => {
  const id = crypto.randomUUID();
  const known = new Map([[id, footer('Clay')]]);
  const blocks = [use(id, 'a'.repeat(32)), text('Hi'), use(id, 'b'.repeat(40)), use('x', 'gone')];
  const all = expand(blocks, known);
  expect(all.map(({ id }) => id)).toEqual([
    ...[`${'a'.repeat(32)}-1`, `${'a'.repeat(32)}-2`, 'text'],
    ...[`${'b'.repeat(32)}-1`, `${'b'.repeat(32)}-2`, 'gone'],
  ]);
  expect(expand(blocks, known)).toEqual(all);
  expect(findBlockProblems(all)).toEqual([]);
});

test('an email has what was published of a synced pattern, with its links and fields', async () => {
  const id = await make(footer('Clay'));
  const email = await makeEmail(content(text('Hi'), use(id)));
  const { draft, problems } = await readEmail(email);
  expect([draft.blocks, problems]).toEqual([[text('Hi'), use(id)], []]);
  expect(await preview(email)).toContain('Clay for Noor');
  // A draft of the pattern does not reach it.
  await save(`${path}/${id}`, { format: 3, blocks: footer('Pottery') });
  expect(await preview(email)).toContain('Clay for Noor');
  expect((await answer(send(`${path}/${id}/blocks`))).blocks).toEqual(footer('Clay'));

  // As code it stands alone.
  const { mjml } = await answer(send(`${emails}/${email}/mjml`));
  expect(mjml).toContain('Clay for {{contact:first_name|you}}');
  expect(mjml).toContain('href="https://example.com/stop"');

  const { id: version } = await publish(`${emails}/${email}`);
  const { html, plain } = await db
    .selectFrom('emailHtml')
    .innerJoin('emailVersionHtml', 'htmlId', 'emailHtml.id')
    .select(['html', 'plain'])
    .where('versionId', '=', version)
    .executeTakeFirstOrThrow();
  const link = { number: 1, address: ['https://example.com/stop'], utm: {} };
  expect(html).toContainEqual(link);
  expect(plain).toEqual([
    'Hi\n\nClay for ',
    { field: 'contact:first_name', fallback: 'you' },
    '\n\nStop: ',
    link,
  ]);
  // The version still points to it.
  const stored = await db
    .selectFrom('emailVersions')
    .select('content')
    .where('id', '=', version)
    .executeTakeFirstOrThrow();
  expect(stored.content.blocks).toEqual([text('Hi'), use(id)]);
});

test('a pattern that never was there is a mistake in the email', async () => {
  const nothing = use(crypto.randomUUID());
  const email = await makeEmail(content(text('Hi'), nothing));
  const { problems, revision } = await readEmail(email);
  expect(problems).toEqual([{ at: 'use', problem: 'pattern' }]);
  expect(await preview(email)).toContain('Hi');
  const json = { revision };
  await expectRefused(send(`${emails}/${email}/publish`, { json }), 400, 'not-finished');
  // Nobody can point to a normal one.
  const normal = await make([text('Hi')], false);
  await save(`${emails}/${email}`, content(use(normal)));
  expect((await readEmail(email)).problems).toEqual([{ at: 'use', problem: 'pattern' }]);
});

test('an email is not longer with its patterns than it can be without', async () => {
  const css = Array.from({ length: 200 }, (_, index) => `& .a${index} { color: #aa0000 }`).join('');
  const id = await make([{ ...text('Hi'), style: { css } } as Block]);
  const email = await makeEmail(content(use(id)));
  const { revision } = await readEmail(email);
  const twice = content(use(id, 'a'), use(id, 'b'));
  const json = { name: 'X', content: twice, from: [revision], to: newRevision() };
  await expectRefused(send(`${emails}/${email}`, put(json)), 400, 'too-large');
});

/** Every finished HTML that a version had, the oldest first. */
const htmlOf = async (version: string) =>
  (
    await db
      .selectFrom('emailVersionHtml')
      .innerJoin('emailHtml', 'htmlId', 'emailHtml.id')
      .select(['htmlId', 'html', 'plain'])
      .where('versionId', '=', version)
      .orderBy('emailVersionHtml.id')
      .execute()
  ).map(({ htmlId, html, plain }) => ({ id: htmlId, html: str(html), plain: str(plain) }));
const str = (value: unknown) => JSON.stringify(value);

test('publishing a synced pattern changes only the pattern in published emails', async () => {
  await db.deleteFrom('activity').execute();
  const id = await make(footer('Clay'));
  const other = await make([text('Other')]);
  // A theme that changes later, and an email whose draft goes on.
  const styled = await vocator.logInWithRole({ 'themes.manage': 'all' });
  const css = '.email { color: #123456 }';
  const headers = { 'Content-Type': 'application/zip' };
  const zip = (css: string) => ({
    ...{ method: 'POST', headers },
    body: writeZip({ 'theme.json': JSON.stringify(ownLook), 'theme.css': css }) as BodyInit,
  });
  const added = await styled('/auth/api/themes', zip(css));
  expect([added.status, added.ok ? '' : await added.clone().text()]).toEqual([201, '']);
  const { id: theme } = await added.json();
  const email = await makeEmail({ ...content(text('Hi'), use(id), use(other, 'o')), theme }, 'One');
  const { id: version } = await publish(`${emails}/${email}`);
  await save(`${emails}/${email}`, content(text('Not published'), use(id)), 'One');
  await sql`update themes set css = '.email { color: #654321 }' where id = ${theme}`.execute(db);

  // One that is the same, an older version, one without the pattern and one in code.
  const same = await makeEmail({ ...content(text('Hi'), use(id)) }, 'Two');
  const { id: old } = await publish(`${emails}/${same}`);
  await save(`${emails}/${same}`, content(text('New'), use(id)), 'Two');
  const { id: newest } = await publish(`${emails}/${same}`);
  const without = await publish(`${emails}/${await makeEmail(content(text('Hi')), 'Three')}`);
  const { mjml } = await answer(send(`${emails}/${same}/mjml`));
  const coded = await publish(
    `${emails}/${await makeEmail({ ...content(use(id)), mjml }, 'Four')}`,
  );

  const quiet = [old, without.id, coded.id];
  const before = await Promise.all(quiet.map(htmlOf));
  const [first] = await htmlOf(version);
  const { versions } = await readEmail(email);
  await save(`${path}/${id}`, { format: 3, blocks: footer('Pottery', 'https://example.com/new') });
  const list = await answer(send(path));
  expect(list.find((one: { id: string }) => one.id === id)).toMatchObject({ changed: true });
  expect(await publishPattern(id)).toEqual({ emails: 2, pages: 0 });

  const [kept, now, ...rest] = await htmlOf(version);
  expect([kept, rest]).toEqual([first, []]);
  // Exactly the words and the address of the pattern are different.
  const swap = (words: string) =>
    words.replaceAll('Clay for', 'Pottery for').replaceAll('com/stop', 'com/new');
  expect(sure(now).html).toBe(swap(sure(first).html));
  expect(sure(now).plain).toBe(swap(sure(first).plain));
  const link = { number: 1, address: ['https://example.com/new'], utm: {} };
  expect(JSON.parse(sure(now).html)).toContainEqual(link);
  expect(JSON.parse(sure(now).html)).toContainEqual({
    field: 'contact:first_name',
    fallback: 'you',
  });
  expect(await htmlOf(newest)).toHaveLength(2);
  expect(await Promise.all(quiet.map(htmlOf))).toEqual(before);
  expect((await readEmail(email)).versions).toEqual(versions);
  // The draft has other words, and the new pattern.
  expect(await preview(email)).toContain('Not published');
  expect(await preview(email)).toContain('Pottery for');
  expect(await preview(email, version)).toContain('Pottery for');

  // Going back gives the HTML from before, which is stored only once.
  await save(`${path}/${id}`, { format: 3, blocks: footer('Clay') });
  await publishPattern(id);
  expect((await htmlOf(version)).map(({ id }) => id)).toEqual([
    sure(first).id,
    sure(now).id,
    sure(first).id,
  ]);

  const { revision } = await read(id);
  const again = send(`${path}/${id}/publish`, { json: { revision } });
  await expectRefused(again, 409, 'nothing-new');
  const stale = send(`${path}/${id}/publish`, { json: { revision: newRevision() } });
  await expectRefused(stale, 409, 'draft-changed');
  expect((await entries()).slice(2)).toEqual([
    ['pattern.published', 'Footer', { emails: 2 }],
    ['pattern.published', 'Footer', { emails: 2 }],
  ]);
});

const publishPattern = async (id: string) => {
  const { revision } = await read(id);
  return answer(send(`${path}/${id}/publish`, { json: { revision } }));
};

test('nothing changes when a pattern cannot be published', async () => {
  const id = await make([text('Hi')]);
  const email = await makeEmail(content(use(id, 'a'), use(id, 'b')));
  const { id: version } = await publish(`${emails}/${email}`);
  const refuse = async (blocks: Block[], code: string, status = 400) => {
    const revision = await save(`${path}/${id}`, { format: 3, blocks });
    const json = { revision };
    await expectRefused(send(`${path}/${id}/publish`, { json }), status, code);
  };
  await refuse([text('')], 'pattern-not-finished');
  const css = Array.from({ length: 200 }, (_, index) => `& .a${index} { color: #aa0000 }`).join('');
  await refuse([{ ...text('Hi'), style: { css } } as Block], 'pattern-too-large');
  const picture = crypto.randomUUID();
  await refuse([{ id: 'a', type: 'image', alt: 'A', picture } as Block], 'picture-gone', 409);
  expect((await answer(send(`${path}/${id}/blocks`))).blocks).toEqual([text('Hi')]);
  expect(await htmlOf(version)).toHaveLength(1);
});

test('people who publish at the same time do not get in the way of each other', async () => {
  const ids = [await make(footer('One')), await make(footer('Two'))];
  const [a, b] = ids as [string, string];
  const all = await Promise.all(
    Array.from({ length: 4 }, () => makeEmail(content(use(a, 'a'), use(b, 'b')))),
  );
  const old = await publish(`${emails}/${all[0]}`);
  for (const id of ids) {
    await save(`${path}/${id}`, { format: 3, blocks: footer('New') });
  }
  const revisions = await Promise.all(ids.map(async (id) => (await read(id)).revision));
  // Both patterns, one of them twice, and four emails.
  await save(`${emails}/${all[0]}`, content(text('Hi'), use(a, 'a'), use(b, 'b')));
  const tries = [...ids, a].map((id, index) =>
    send(`${path}/${id}/publish`, { json: { revision: revisions[index % 2] } }),
  );
  const made = all.map((id) => publish(`${emails}/${id}`));
  const answers = await Promise.all(tries);
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 200, 409]);
  const versions = [...(await Promise.all(made)).map(({ id }) => id)];
  for (const version of versions) {
    const { html } = sure((await htmlOf(version)).at(-1));
    expect(html.match(/New for/g)).toHaveLength(2);
    expect(html).not.toMatch(/(One|Two) for/);
  }
  expect((await htmlOf(old.id)).length).toBeGreaterThan(0);
});

test('new pictures of a pattern stay with the versions that show them', async () => {
  const [before, after] = [await upload(), await upload()];
  const image = (picture: string): Block =>
    ({ id: 'a', type: 'image', alt: 'Clay', picture }) as Block;
  const id = await make([image(before.id)]);
  const { id: version } = await publish(`${emails}/${await makeEmail(content(use(id)))}`);
  await save(`${path}/${id}`, { format: 3, blocks: [image(after.id)] });
  await publishPattern(id);
  const kept = await db
    .selectFrom('emailVersionPictures')
    .select('pictureId')
    .where('versionId', '=', version)
    .execute();
  // People got the first one, so that stays too.
  expect(kept.map(({ pictureId }) => pictureId).toSorted()).toEqual(
    [before.id, after.id].toSorted(),
  );
});

test('after deleting a synced pattern, everything keeps its content as normal blocks', async () => {
  const id = await make(footer('Clay'));
  const [email, unused, coded] = [
    await makeEmail(content(text('Hi'), use(id)), 'Spring'),
    await makeEmail(content(text('Hi')), 'Summer'),
    await makeEmail({ ...content(use(id)), mjml: '<mjml></mjml>' }, 'Code'),
  ];
  const { id: version } = await publish(`${emails}/${email}`);
  const json = { email, name: 'Start' };
  const { id: template } = await answer(send('/auth/api/templates', { json }), 201);
  const normal = await make([use(id)], false, 'Bottom');
  expect(await answer(send(`${path}/${id}/uses`))).toEqual({
    emails: [{ id: email, name: 'Spring', draft: true, version: 1 }],
    pages: [],
    templates: [{ id: template, name: 'Start' }],
    patterns: [{ id: normal, name: 'Bottom' }],
  });
  const list = await answer(send(path));
  expect(list.find((one: { id: string }) => one.id === id)).toMatchObject({ emails: 1 });

  const before = [await preview(email), await preview(email, version), await preview(unused)];
  const showTemplate = async () => (await send(`/auth/api/templates/${template}/preview`)).text();
  const templateBefore = await showTemplate();
  expect(templateBefore).toContain('Clay');
  const { revision } = await readEmail(email);
  await answer(send(`${path}/${id}`, remove));
  expect((await answer(send(path))).map((one: { id: string }) => one.id)).not.toContain(id);
  await expectRefused(send(`${path}/${id}`), 404, 'no-pattern');

  const blocks = expand([text('Hi'), use(id)], new Map([[id, footer('Clay')]]));
  const after = await readEmail(email);
  // Nothing changed for the person who has it open, and there is nothing to publish.
  expect(after).toMatchObject({ revision, publishedRevision: revision, problems: [] });
  expect(after.draft.blocks).toEqual(blocks);
  expect([await preview(email), await preview(email, version), await preview(unused)]).toEqual(
    before,
  );
  expect((await read(normal)).draft.blocks).toEqual(blocks.slice(1));
  const { id: started } = await answer(send(emails, { json: { name: 'New', template } }), 201);
  // An email from a template has ids of its own.
  const looks = (all: Block[]) => all.map(({ id: _, ...look }) => look);
  expect(looks((await readEmail(started)).draft.blocks)).toEqual(looks(blocks));
  expect(await showTemplate()).toBe(templateBefore);
  const { id: copy } = await answer(send(`${emails}/${email}/copy`, { json: { name: 'C' } }), 201);
  expect((await readEmail(copy)).draft.blocks).toEqual(blocks);
  expect((await readEmail(coded)).draft.blocks).toEqual(blocks.slice(1));

  // An editor that was open still has the pattern, and can save.
  const open = await answer(send(`${path}/${id}/blocks`));
  expect(open).toMatchObject({ deleted: true, blocks: footer('Clay') });
  await save(`${emails}/${email}`, content(use(id), text('More')), 'Spring');
  expect((await readEmail(email)).problems).toEqual([]);
  expect(await preview(email)).toContain('Clay for Noor');

  // Putting back an old version gives normal blocks too, and the next version has those.
  const now = (await readEmail(email)).revision;
  await answer(send(`${emails}/${email}/put-back`, { json: { revision: now, version } }));
  expect((await readEmail(email)).draft.blocks).toEqual(blocks);
  await save(`${emails}/${email}`, content(use(id), text('More')), 'Spring');
  const next = await publish(`${emails}/${email}`);
  const { content: stored } = await db
    .selectFrom('emailVersions')
    .select('content')
    .where('id', '=', next.id)
    .executeTakeFirstOrThrow();
  expect(stored.blocks.map(({ type }) => type)).toEqual(['text', 'button', 'text']);

  // When nothing points to it any more, it is really gone after the next one.
  await sql`update patterns set deleted_at = now() - interval '2 days' where id = ${id}`.execute(
    db,
  );
  const isThere = async () =>
    Boolean(await db.selectFrom('patterns').select('id').where('id', '=', id).executeTakeFirst());
  await answer(send(`${path}/${await make([text('Hi')], false)}`, remove));
  expect(await isThere()).toBe(true);
  for (const one of [email, coded, started, copy]) {
    await answer(send(`${emails}/${one}`, remove));
    await answer(send(`/auth/api/bin/email/${one}`, remove));
  }
  await answer(send(`/auth/api/templates/${template}`, remove));
  await answer(send(`/auth/api/bin/template/${template}`, remove));
  for (const one of [normal, id]) {
    await answer(send(`${path}/${one}`, remove));
    expect(await isThere()).toBe(true);
    await answer(send(`/auth/api/bin/pattern/${one}`, remove));
  }
  expect(await isThere()).toBe(false);
});

test('a theme cannot bring a synced pattern', async () => {
  const manager = await vocator.logInWithRole({ 'themes.manage': 'all' });
  const template = { ...content(use(crypto.randomUUID())), format: 3 };
  const body = writeZip({
    'theme.json': JSON.stringify(ownLook),
    'templates/start.json': JSON.stringify(template),
  });
  const headers = { 'Content-Type': 'application/zip' };
  const response = await manager('/auth/api/themes', {
    ...{ method: 'POST', headers },
    body: body as BodyInit,
  });
  expect(response.status).toBe(400);
  expect((await response.json()).issues).toEqual([
    { problem: 'wrong', file: 'templates/start.json', at: ['blocks', 0, 'type'] },
  ]);
});

test('a theme brings patterns of its own, which go with it', async () => {
  const pack = (patterns: Record<string, unknown>) =>
    writeZip({
      'theme.json': JSON.stringify({ ...ownLook, name: 'Ready', names: { nl: 'Klaar' } }),
      ...Object.fromEntries(
        Object.entries(patterns).map(([key, value]) => [
          `patterns/${key}.json`,
          JSON.stringify(value),
        ]),
      ),
    }) as BodyInit;
  const manager = await vocator.logInWithRole({ 'themes.manage': 'all' });
  const upload = (body: BodyInit, at = '', method = 'POST') =>
    manager(`/auth/api/themes${at}`, {
      ...{ method, body },
      headers: { 'Content-Type': 'application/zip' },
    });
  const about = { name: 'Banner', names: { nl: 'Spandoek' }, category: 'Headers' };
  const banner = { format: 3, ...about, blocks: [text('Come in')] };

  const wrong = await upload(
    pack({
      a: { ...banner, name: undefined, extra: 1 },
      b: { ...banner, blocks: [] },
      c: { ...banner, blocks: [use(crypto.randomUUID())] },
    }),
  );
  expect(wrong.status).toBe(400);
  expect((await wrong.json()).issues).toEqual([
    { problem: 'missing', file: 'patterns/a.json', at: ['name'] },
    { problem: 'unknown-key', file: 'patterns/a.json', at: ['extra'] },
    { problem: 'missing', file: 'patterns/b.json', at: ['blocks', 0] },
    { problem: 'wrong', file: 'patterns/c.json', at: ['blocks', 0, 'type'] },
  ]);

  const { id: theme } = await answer(upload(pack({ banner })), 201);
  const ready = `${path}/ready`;
  const list = async () =>
    (await answer(send(ready))).filter((one: { theme: string }) => one.theme === theme);
  const [made, ...others] = await list();
  expect(others).toEqual([]);
  expect(made).toMatchObject({
    ...{ ...about, from: 'Ready', fromNames: { nl: 'Klaar' } },
    ...{ theme, types: ['text'] },
  });
  const { blocks, synced } = await answer(send(`${ready}/${made.id}/blocks`));
  expect(synced).toBe(false);
  expect(blocks).toMatchObject([{ type: 'text', id: expect.any(String) }]);
  expect(await (await send(`${ready}/${made.id}/preview`)).text()).toContain('Come in');
  // It is not one of the patterns that people made.
  const own = await answer(send(path));
  expect(own.some(({ name }: { name: string }) => name === 'Banner')).toBe(false);
  const outsider = await vocator.logInWithRole({ 'users.view': 'all' });
  for (const at of ['', `/${made.id}/blocks`, `/${made.id}/preview`]) {
    expect((await outsider(`${ready}${at}`)).status).toBe(403);
  }

  // Another file replaces them, and without the theme they are gone.
  await answer(upload(pack({ other: { ...banner, name: 'Other' } }), `/${theme}`, 'PUT'));
  expect((await list()).map(({ name }: { name: string }) => name)).toEqual(['Other']);
  expect((await send(`${ready}/${made.id}/blocks`)).status).toBe(404);
  await answer(manager(`/auth/api/themes/${theme}`, remove));
  expect(await list()).toEqual([]);
});

test('the pictures in a pattern count as used', async () => {
  const pictures = '/auth/api/pictures';
  const uses = ({ id }: { id: string }) => answer(send(`${pictures}/${id}/uses`));
  const image = (picture: string, id = 'image'): Block => ({
    ...{ id, type: 'image', alt: 'Clay' },
    picture,
  });
  const none = { versions: [], drafts: [], templates: [], patterns: [], forms: [], pages: [] };

  const [shown, drafted, live] = [await upload(), await upload(), await upload()];
  const id = await make([image(shown.id)]);
  const normal = await make([image(live.id)], false, 'Row');
  const email = await makeEmail(content(use(id)), 'Spring');
  expect(await uses(shown)).toEqual({
    ...none,
    patterns: [{ id, name: 'Footer', published: true }],
  });
  await expectRefused(send(`${pictures}/${shown.id}`, remove), 409, 'picture-in-version');
  expect((await uses(live)).patterns).toEqual([{ id: normal, name: 'Row', published: true }]);
  await expectRefused(send(`${pictures}/${live.id}`, remove), 409, 'picture-in-version');
  // Only in the draft, it gives a warning.
  const missing = await save(`${path}/${normal}`, { format: 3, blocks: [image(drafted.id)] });
  expect(await uses(drafted)).toEqual({
    ...none,
    patterns: [{ id: normal, name: 'Row', published: false }],
  });
  await answer(send(`${pictures}/${drafted.id}`, remove));
  expect((await read(normal)).problems).toEqual([{ at: 'image', problem: 'gone' }]);
  const withoutIt = send(`${path}/${normal}/publish`, { json: { revision: missing } });
  await expectRefused(withoutIt, 409, 'picture-gone');

  // A version keeps it by itself, also after the pattern is gone.
  const { id: version } = await publish(`${emails}/${email}`);
  expect(await preview(email, version)).toContain(shown.path);
  await answer(send(`${path}/${id}`, remove));
  expect(await uses(shown)).toEqual({
    ...none,
    versions: [{ id: email, name: 'Spring', numbers: [1], inBin: false }],
    drafts: [{ id: email, name: 'Spring' }],
  });
  await expectRefused(send(`${pictures}/${shown.id}`, remove), 409, 'picture-in-version');

  // Without a version, a draft that had the pattern only gives a warning.
  const other = await upload();
  const gone = await make([image(other.id)]);
  const draft = await makeEmail(content(use(gone)), 'Summer');
  await answer(send(`${path}/${gone}`, remove));
  expect(await uses(other)).toEqual({ ...none, drafts: [{ id: draft, name: 'Summer' }] });
  await answer(send(`${pictures}/${other.id}`, remove));
  expect((await readEmail(draft)).problems).toMatchObject([{ problem: 'gone' }]);
  await expectRefused(
    send(path, {
      json: { name: 'X', synced: true, content: { format: 3, blocks: [image(other.id)] } },
    }),
    409,
    'picture-gone',
  );
});

test('normal patterns from before are live, and keep their pictures', async () => {
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  try {
    const before = Object.entries(migrations).filter(([name]) => name < '0014');
    await migrate(old, 'migrations', Object.fromEntries(before));
    const { id: picture } = await old
      .insertInto('pictures')
      .values({
        ...{ name: 'Clay', type: 'image/png', width: 1, height: 1, size: 1, createdBy: null },
        data: Buffer.from('x'),
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow();
    const image = { id: 'a', type: 'image', alt: 'Clay', picture } as Block;
    const row = {
      draft: { format: 3 as const, blocks: [image] },
      createdBy: null,
      changedBy: null,
    };
    const live = { published: null, publishedRevision: null };
    const { id } = await old
      .insertInto('patterns')
      .values({ ...row, ...live, name: 'Row', synced: false, revision: 'one' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const { id: fresh } = await old
      .insertInto('patterns')
      .values({ ...row, ...live, name: 'New', synced: true, revision: 'two' })
      .returning('id')
      .executeTakeFirstOrThrow();

    await migrate(old, 'migrations', migrations);
    const all = await old
      .selectFrom('patterns')
      .select(['id', 'published', 'publishedRevision'])
      .orderBy('name', 'desc')
      .execute();
    expect(all).toEqual([
      { id, published: row.draft, publishedRevision: 'one' },
      { id: fresh, ...live },
    ]);
    expect(await old.selectFrom('patternPictures').selectAll().execute()).toEqual([
      { patternId: id, pictureId: picture },
    ]);
  } finally {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  }
});
