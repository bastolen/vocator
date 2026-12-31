import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { leavesOf, type Content } from './email-content.ts';
import { ownLook } from './email-style.ts';
import { previewHeaders } from './headers.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';
import { mostBytes } from './theme-file.ts';
import { themeOf } from './themes.ts';
import { writeZip } from './zip.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const themes = '/auth/api/themes';
const templates = '/auth/api/templates';
const emails = '/auth/api/emails';

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole({
    ...{ 'themes.manage': 'all', 'emails.view': 'all', 'emails.edit': 'all' },
    'emails.delete': 'all',
  });
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  for (const table of ['emails', 'emailTemplates', 'themes', 'activity'] as const) {
    await db.deleteFrom(table).execute();
  }
});

const template = readFileSync(
  resolve(import.meta.dirname, '../../examples/theme/templates/thank-you.json'),
);

/** A theme with one template, and with this as its main colour. */
function zipOf(name: string, main = '#1f5c45', files: Record<string, string | Uint8Array> = {}) {
  const colors = ownLook.colors.map((color) =>
    color.key === 'main' ? { ...color, value: main } : color,
  );
  return writeZip({
    'theme.json': JSON.stringify({ ...ownLook, name, colors }),
    'templates/thank-you.json': template,
    ...files,
  });
}

const zip = (body: Uint8Array, method = 'POST') => ({
  method,
  body: body as BodyInit,
  headers: { 'Content-Type': 'application/zip' },
});

/** The JSON of an answer that has to have this status. */
async function answer(request: Promise<Response>, status = 200) {
  const response = await request;
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
}

const upload = async (name: string, main?: string): Promise<string> =>
  (await answer(send(themes, zip(zipOf(name, main))), 201)).id;
const list = () => answer(send(themes));
const makeEmail = async (json = {}): Promise<string> =>
  (await answer(send(emails, { json: { name: 'Email', ...json } }), 201)).id;
const read = (id: string) => answer(send(`${emails}/${id}`));
const choose = (id: string | null) => send(`${themes}/default`, { method: 'PUT', json: { id } });
const remove = { method: 'DELETE' };
const idsOf = ({ blocks }: Content) =>
  blocks.flatMap((block) => [block.id, ...leavesOf([block]).map(({ id }) => id)]);
const withoutIds = (content: Content) =>
  JSON.parse(JSON.stringify(content, (key, value) => (key === 'id' ? undefined : value)));
const mainOf = ({ theme }: { theme: typeof ownLook }) =>
  sure(theme.colors.find(({ key }) => key === 'main')).value;
const exists = async (id: string) =>
  Boolean(await db.selectFrom('themes').select('id').where('id', '=', id).executeTakeFirst());
/** Without the people who sign in for a test. */
const activity = async () =>
  (
    await db
      .selectFrom('activity')
      .select(['kind', 'subjectName', 'details'])
      .where('subjectName', 'is not', null)
      .orderBy('id')
      .execute()
  ).map((entry) => Object.values(entry));

/** Saves a draft and returns its new revision. */
async function save(id: string, content: Content) {
  const { revision } = await read(id);
  const to = crypto.randomUUID().replaceAll('-', '');
  const json = { name: 'Email', content, from: [revision], to };
  await answer(send(`${emails}/${id}`, { method: 'PUT', json }));
  return to;
}

test('every route needs its permission', async () => {
  const id = await upload('Meadow');
  const email = await makeEmail();
  const { id: saved } = await answer(send(templates, { json: { email, name: 'Mine' } }), 201);
  const readers = ['emails.view', 'themes.manage'];
  const manage = ['themes.manage'];
  const routes: [string[], string, Parameters<Send>[1]?][] = [
    [readers, themes],
    [readers, `${themes}/${id}`],
    [manage, `${themes}/${id}/file`],
    [manage, `${themes}/own/file`],
    [manage, themes, zip(zipOf('Other'))],
    [manage, `${themes}/${id}`, zip(zipOf('Meadow'), 'PUT')],
    [manage, `${themes}/default`, { method: 'PUT', json: { id } }],
    [readers, `${templates}/${saved}/preview`],
    [['emails.edit'], templates, { json: { email, name: 'Mine' } }],
    [manage, `${templates}/${saved}`, remove],
    [manage, `${themes}/${id}`, remove],
  ];
  const before = await list();
  for (const [, path, init] of routes) {
    expect((await vocator.browser()(path, init)).status, path).toBe(401);
  }
  // The manager comes last, because that one may delete everything.
  for (const permission of ['users.view', 'emails.view', 'themes.manage']) {
    if (permission === 'themes.manage') {
      expect(await list()).toEqual(before);
    }
    const someone = await vocator.logInWithRole({ [permission]: 'all' });
    for (const [needed, path, init] of routes) {
      const { status } = await someone(path, init);
      if (needed.includes(permission)) {
        expect(status, `${permission} ${path}`).toBeLessThan(300);
      } else {
        expect(status, `${permission} ${path}`).toBe(403);
      }
    }
  }
});

test('upload, list, open, download and replace a theme', async () => {
  const file = zipOf('Meadow', '#1F5C45');
  const { id } = await answer(send(themes, zip(file)), 201);
  const found = await list();
  expect(found.themes).toMatchObject([
    { id: null, theme: { name: 'Vocator' }, isDefault: true, templates: [] },
    { id, isDefault: false, emails: 0, changedBy: 'Someone', templates: [{ name: 'Thank you' }] },
  ]);
  // Written in the same way everywhere.
  expect(mainOf(found.themes[1])).toBe('#1f5c45');
  expect(await answer(send(`${themes}/${id}`))).toMatchObject({ id, css: '', deleted: false });

  const download = await send(`${themes}/${id}/file`);
  expect(download.headers.get('content-disposition')).toBe('attachment; filename=Meadow.zip');
  expect(Buffer.from(await download.arrayBuffer()).equals(file)).toBe(true);
  const own = Buffer.from(await (await send(`${themes}/own/file`)).arrayBuffer());
  await answer(send(themes, zip(own)), 201);

  const newer = zipOf('Meadow 2', '#000000', { 'theme.css': '.note {}' });
  await answer(send(`${themes}/${id}`, zip(newer, 'PUT')));
  const opened = await answer(send(`${themes}/${id}`));
  expect(opened).toMatchObject({ theme: { name: 'Meadow 2' }, css: '.note {}' });
  expect(mainOf(opened)).toBe('#000000');
  expect(await activity()).toEqual([
    ['theme.added', 'Meadow', {}],
    ['theme.added', 'Vocator', {}],
    ['theme.replaced', 'Meadow 2', { name: ['Meadow', 'Meadow 2'] }],
  ]);
});

test('a wrong file changes nothing, and says what is wrong', async () => {
  const id = await upload('Meadow');
  const before = await list();
  const wrong = zipOf('Meadow', 'red');
  for (const request of [send(themes, zip(wrong)), send(`${themes}/${id}`, zip(wrong, 'PUT'))]) {
    const { code, message, issues } = await answer(request, 400);
    expect(code).toBe('theme-wrong');
    expect(message).toContain('theme.json: colors.0.value');
    expect(issues).toEqual([
      { problem: 'not-color', file: 'theme.json', at: ['colors', 0, 'value'] },
    ]);
  }
  const json = await answer(send(themes, { json: { name: 'x' } }), 400);
  expect(json.code).toBe('check-input');
  const large = await answer(send(themes, zip(Buffer.alloc(mostBytes + 1))), 413);
  expect(large.code).toBe('too-large');
  const same = await answer(send(themes, zip(zipOf('MEADOW'))), 409);
  expect(same.code).toBe('theme-exists');
  await upload('Other');
  await answer(send(`${themes}/${id}`, zip(zipOf('other'), 'PUT')), 409);
  await answer(send(`${themes}/${crypto.randomUUID()}`, zip(zipOf('New'), 'PUT')), 404);
  expect((await list()).themes[1]).toEqual(before.themes[1]);
});

test('of uploads with the same name at once, one succeeds', async () => {
  const requests = Array.from({ length: 6 }, () => send(themes, zip(zipOf('Meadow'))));
  const statuses = (await Promise.all(requests)).map(({ status }) => status);
  expect(statuses.toSorted()).toEqual([201, 409, 409, 409, 409, 409]);
});

test('new emails get the chosen theme, and others keep theirs', async () => {
  const before = await makeEmail();
  const a = await upload('A');
  const b = await upload('B');
  await answer(choose(a));
  const withA = await makeEmail();
  const answers = await Promise.all([choose(b), choose(a), choose(b), choose(null), choose(a)]);
  expect(answers.every(({ ok }) => ok)).toBe(true);
  const isDefault = (theme: { isDefault: boolean }) => theme.isDefault;
  expect((await list()).themes.filter(isDefault)).toHaveLength(1);
  await answer(choose(b));
  const withB = await makeEmail();
  await answer(choose(null));
  const plain = await makeEmail();

  const found = [];
  for (const id of [before, withA, withB, plain]) {
    found.push((await read(id)).draft.theme);
  }
  expect(found).toEqual([undefined, a, b, undefined]);
  expect((await list()).themes.map(({ emails }: { emails: number }) => emails)).toEqual([2, 1, 1]);
  await answer(choose(crypto.randomUUID()), 404);
  expect((await list()).themes[0].isDefault).toBe(true);
});

test('drafts follow a newer theme, and a published version keeps its own', async () => {
  const id = await upload('Meadow', '#111111');
  const [{ id: start }] = (await list()).themes[1].templates;
  const email = await makeEmail({ template: start });
  const { draft, revision } = await read(email);
  expect(draft).toMatchObject({ theme: id, subject: [{ text: 'Thank you for your gift' }] });
  const version = await answer(send(`${emails}/${email}/publish`, { json: { revision } }), 201);
  const readVersion = () =>
    db
      .selectFrom('emailVersions')
      .selectAll()
      .where('id', '=', version.id)
      .executeTakeFirstOrThrow();
  const preview = async () =>
    (await send(`${emails}/${email}/preview?version=${version.id}`)).text();
  const published = await readVersion();
  const shown = await preview();
  expect(mainOf(sure(published.theme))).toBe('#111111');

  await answer(send(`${themes}/${id}`, zip(zipOf('Meadow', '#222222'), 'PUT')));
  expect(mainOf(await themeOf(db, draft))).toBe('#222222');
  // The email from the old template is not touched, though that template is gone.
  expect((await read(email)).draft).toEqual(draft);
  await answer(send(emails, { json: { name: 'x', template: start } }), 404);

  await answer(send(`${themes}/${id}`, remove));
  expect(await readVersion()).toEqual(published);
  expect(await preview()).toBe(shown);
});

const erase = (id: string) => answer(send(`/auth/api/bin/theme/${id}`, remove));

test('a deleted theme stays for the emails that have it, and goes with the last one', async () => {
  const used = await upload('Used');
  const unused = await upload('Unused');
  await answer(choose(used));
  const email = await makeEmail();
  await answer(send(`${themes}/${unused}`, remove));
  await erase(unused);
  expect(await exists(unused)).toBe(false);
  await answer(send(`${themes}/${used}`, remove));
  await answer(send(`${themes}/${used}`, remove));

  expect((await list()).themes).toMatchObject([{ id: null, isDefault: true }]);
  await answer(choose(used), 404);
  await answer(send(`${themes}/${used}/file`), 404);
  await answer(send(`${themes}/${used}`, zip(zipOf('Used'), 'PUT')), 404);
  // The email goes on as before, also when someone saves it.
  expect(await answer(send(`${themes}/${used}`))).toMatchObject({ deleted: true });
  const { draft } = await read(email);
  expect((await themeOf(db, draft)).theme.name).toBe('Used');
  await save(email, draft);
  expect((await read(await makeEmail())).draft.theme).toBeUndefined();

  // Its name is free again, and the old one goes when nothing needs it.
  await erase(used);
  expect(await exists(used)).toBe(true);
  const again = await upload('Used');
  await answer(send(`${emails}/${email}`, remove));
  await answer(send(`/auth/api/bin/email/${email}`, remove));
  await answer(send(`${themes}/${again}`, remove));
  await erase(again);
  expect([await exists(used), await exists(again)]).toEqual([false, false]);
  // An email that somehow still points to it gets the look of Vocator itself.
  expect(await themeOf(db, { theme: used })).toEqual({ theme: ownLook, css: '' });
  const deleted = (await activity()).filter(([kind]) => kind === 'theme.deleted');
  expect(deleted.map(([, name]) => name)).toEqual(['Unused', 'Used', 'Used']);
});

test('a published version is enough to keep a theme, so it can be put back', async () => {
  const id = await upload('Meadow');
  const [{ id: start }] = (await list()).themes[1].templates;
  const email = await makeEmail({ template: start });
  const { draft, revision } = await read(email);
  const version = await answer(send(`${emails}/${email}/publish`, { json: { revision } }), 201);
  const { theme: _theme, ...plain } = draft;
  const next = await save(email, plain);
  await answer(send(`${themes}/${id}`, remove));
  const json = { revision: next, version: version.id };
  await answer(send(`${emails}/${email}/put-back`, { json }));
  expect((await themeOf(db, (await read(email)).draft)).theme.name).toBe('Meadow');
});

test('save an own email as a template, start from it and delete it', async () => {
  const theme = await upload('Meadow');
  await answer(choose(theme));
  const email = await makeEmail();
  const { draft } = await read(email);
  const { id } = await answer(send(templates, { json: { email, name: ' Monthly ' } }), 201);
  expect((await list()).saved).toEqual([
    {
      ...{ id, name: 'Monthly', theme: 'Meadow', maker: 'Someone', mayDelete: true },
      ...{ usedTheme: theme, themeIsDeleted: false },
    },
  ]);
  // A later change of the email does not reach the template.
  await save(email, { ...draft, subject: [{ type: 'text', text: 'Changed' }] });
  const started = await makeEmail({ template: id });
  const { draft: copy } = await read(started);
  expect(withoutIds(copy)).toEqual(withoutIds(draft));
  expect(idsOf(copy).filter((id) => idsOf(draft).includes(id))).toEqual([]);
  // The template needs the theme too.
  await db.deleteFrom('emails').execute();
  await answer(send(`${themes}/${theme}`, remove));
  expect(await exists(theme)).toBe(true);
  expect((await list()).saved[0].themeIsDeleted).toBe(true);

  const other = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.edit': 'all' });
  expect((await answer(other(themes))).saved[0].mayDelete).toBe(false);
  await answer(other(`${templates}/${id}`, remove), 403);
  await answer(send(`${templates}/${id}`, remove));
  expect((await list()).saved).toEqual([]);
  await answer(send(templates, { json: { email: crypto.randomUUID(), name: 'x' } }), 404);
  expect(await activity()).toEqual([
    ['theme.added', 'Meadow', {}],
    ['theme.default', 'Meadow', {}],
    ['email.made', 'Email', {}],
    ['template.made', 'Monthly', { copyOf: 'Email' }],
    ['email.made', 'Email', { template: 'Monthly' }],
    ['theme.deleted', 'Meadow', {}],
    ['template.deleted', 'Monthly', {}],
  ]);
});

test('a new email gets the theme that someone chose', async () => {
  const [meadow, sea] = [await upload('Meadow'), await upload('Sea')];
  await answer(choose(meadow));
  const themeIn = async (json: object) => (await read(await makeEmail(json))).draft.theme;
  expect(await themeIn({})).toBe(meadow);
  expect(await themeIn({ theme: sea })).toBe(sea);
  expect(await themeIn({ theme: null })).toBe(undefined);
  // A template has its own theme.
  const [{ id: template }] = (await list()).themes[1].templates;
  expect(await themeIn({ template, theme: sea })).toBe(meadow);
  await answer(send(`${themes}/${sea}`, remove));
  const gone = await answer(send(emails, { json: { name: 'x', theme: sea } }), 404);
  expect(gone.code).toBe('no-theme');
});

test('two saved templates cannot have the same name', async () => {
  const theme = await upload('Meadow');
  const email = await makeEmail();
  const save = (name: string) => send(templates, { json: { email, name } });
  const answers = await Promise.all(['Monthly', 'monthly', ' MONTHLY '].map(save));
  expect(answers.map(({ status }) => status).toSorted()).toEqual([201, 409, 409]);
  const { code } = await answer(save('Monthly'), 409);
  expect(code).toBe('template-exists');
  const { saved, themes: all } = await list();
  expect(saved).toHaveLength(1);
  // A theme has its own list, so the same name is no problem there.
  await answer(save(all[1].templates[0].name), 201);
  await answer(send(`${themes}/${theme}`, zip(zipOf('Meadow'), 'PUT')));
  await answer(send(`${templates}/${saved[0].id}`, remove));
  await answer(save('Monthly'), 201);
});

test('a template is what someone saw, and not what someone else saved since', async () => {
  const email = await makeEmail();
  const { draft, revision } = await read(email);
  const next = await save(email, { ...draft, subject: [{ type: 'text', text: 'Newer' }] });
  const json = { email, name: 'Monthly', revision };
  expect((await answer(send(templates, { json }), 409)).code).toBe('draft-changed');
  expect((await list()).saved).toEqual([]);
  const { id } = await answer(send(templates, { json: { ...json, revision: next } }), 201);
  const started = await read(await makeEmail({ template: id }));
  expect(started.draft.subject).toEqual([{ type: 'text', text: 'Newer' }]);
});

test('a preview has the look of the theme, and nothing in it can do anything', async () => {
  await upload('Meadow', '#123456');
  const [{ id }] = (await list()).themes[1].templates;
  const preview = (id: string) => send(`${templates}/${id}/preview`);
  const response = await preview(id);
  expect(response.headers.get('content-type')).toContain('text/html');
  expect(response.headers.get('content-security-policy')).toBe(
    previewHeaders['Content-Security-Policy'],
  );
  const html = await response.text();
  expect(html).toContain('Thank you');
  expect(html).toContain('#123456');
  await answer(preview(crypto.randomUUID()), 404);
});

test('an email in MJML can be a template too, also with a mistake in it', async () => {
  const email = await makeEmail();
  const { draft } = await read(email);
  const code = (inside: string) => `<mjml><mj-body>${inside}</mj-body></mjml>`;
  const start = async (name: string, mjml: string) => {
    const revision = await save(email, { ...draft, mjml });
    const { id } = await answer(send(templates, { json: { email, name, revision } }), 201);
    expect((await read(await makeEmail({ template: id }))).draft.mjml).toBe(mjml);
    const response = await send(`${templates}/${id}/preview`);
    expect(response.status).toBe(200);
    return response.text();
  };
  const text =
    '<mj-section><mj-column><mj-text>Hi {{contact:first_name|friend}}</mj-text></mj-column>';
  expect(await start('Code', code(`${text}</mj-section>`))).toContain('Hi friend');
  await start('Mistake', code(text));
  await start('Nothing', '');
});

test('blocks in columns get a new id too', async () => {
  const text = (id: string) => ({
    ...{ id, type: 'text' as const },
    lines: [{ text: [{ type: 'text' as const, text: id }] }],
  });
  const content: Content = {
    ...{ format: 3, subject: [], preview: [] },
    blocks: [
      text('a'),
      {
        ...{ id: 'b', type: 'columns' },
        columns: [
          { width: 1, blocks: [text('c')] },
          { width: 1, blocks: [text('d')] },
        ],
      },
    ],
  };
  const { id } = await db
    .insertInto('emailTemplates')
    .values({ name: 'Columns', content, themeId: null, createdBy: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { draft, problems } = await read(await makeEmail({ template: id }));
  expect(draft.blocks[1].columns[1].blocks[0].lines).toEqual([
    { text: [{ type: 'text', text: 'd' }] },
  ]);
  const ids = new Set(idsOf(draft));
  expect(ids.size).toBe(4);
  for (const old of ['a', 'b', 'c', 'd']) {
    expect(ids).not.toContain(old);
  }
  expect(problems).toEqual([{ at: 'subject', problem: 'empty' }]);
});

test('a template of a theme goes only with its theme', async () => {
  await upload('Meadow');
  const [{ id }] = (await list()).themes[1].templates;
  await answer(send(`${templates}/${id}`, remove));
  expect((await list()).themes[1].templates).toHaveLength(1);
});
