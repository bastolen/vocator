import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import { afterAll, beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { formAfter, formTexts, type FormContent } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import { addPlugin, listPlugins, removePlugin, type PluginMenu } from './plugins.ts';
import type { PluginRules } from './rule-query.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, testSecret } from './testing.ts';

const helloDir = resolve(import.meta.dirname, '../../examples/hello');
const dir = mkdtempSync(join(tmpdir(), 'vocator-'));
const pluginsDir = join(dir, 'plugins');
const { db, drop } = await createTestDatabase();

beforeAll(() => {
  const build = spawnSync('pnpm', ['build'], { cwd: helloDir, encoding: 'utf8' });
  expect(build.status, build.stdout + build.stderr).toBe(0);
  // As in the documentation: a path from the folder you are in.
  addPlugin(pluginsDir, `./${relative('.', helloDir)}`);
}, 120_000);

afterAll(async () => {
  await drop();
  rmSync(dir, { recursive: true });
});

/** Writes a small package to disk, to install as if someone else made it. */
function makePackage(name: string, manifest: object, server = 'export default () => {}') {
  const source = join(dir, name);
  mkdirSync(join(source, 'dist'), { recursive: true });
  writeFileSync(
    join(source, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', type: 'module', ...manifest }),
  );
  writeFileSync(join(source, 'dist/server.js'), server);
  return source;
}

/** Starts Vocator and returns a function that sends it requests as an administrator. */
async function startApp() {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  return vocator.logInAsAdmin();
}

test('a plugin adds an API route with its own table', async () => {
  const send = await startApp();
  const greet = (json: object) => send('/auth/api/plugins/hello/greetings', { json });
  expect(await (await greet({ name: 'Ada' })).json()).toEqual({
    ...{ from: 'Admin', word: 'hello', to: 'Ada' },
    count: 1,
  });
  const list = await (await send('/auth/api/plugins/hello/greetings')).json();
  expect(list).toEqual([{ id: expect.any(String), name: 'Ada' }]);
  expect((await greet({})).status).toBe(400);

  // The table and what is in it stay when Vocator starts again.
  const restarted = await startApp();
  const response = await restarted('/auth/api/plugins/hello/greetings', { json: { name: 'Bob' } });
  expect((await response.json()).count).toBe(2);
});

test('the example plugin has a setting of its own, with its own permission', async () => {
  const address = '/auth/api/plugins/hello/settings';
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const admin = await vocator.logInAsAdmin();
  expect(await (await admin(address)).json()).toEqual({ word: 'hello' });
  const other = await vocator.logInWithRole({ 'hello.greet': 'all' });
  expect((await other(address)).status).toBe(403);
  const save = (word: string) => admin(address, { method: 'PUT', json: { word } });
  expect((await save(' ')).status).toBe(400);
  expect((await save('good morning')).status).toBe(200);
  const greeting = await admin('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } });
  expect(await greeting.json()).toMatchObject({ word: 'good morning' });
  expect((await save('hello')).status).toBe(200);
  const plugins = await (await admin('/auth/api/plugins')).json();
  expect(plugins[0].parts).toContainEqual({
    ...{ place: 'settings.page', key: 'settings', permission: 'hello.settings' },
    ...{ title: 'Settings', titles: { nl: 'Instellingen' } },
  });
});

test('a plugin is only for people who are logged in and have its permission', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const greet = (send: typeof vocator.visitor) =>
    send('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } }).then(
      ({ status }) => status,
    );

  expect(await greet(vocator.visitor)).toBe(401);
  expect((await vocator.visitor('/auth/plugin-files/hello/index.js')).status).toBe(401);
  expect(await greet(await vocator.logInWithRole({}))).toBe(403);
  expect(await greet(await vocator.logInWithRole({ 'hello.greet': 'all' }))).toBe(200);

  const mine = await vocator.logInWithRole({ 'hello.greet': 'all', 'hello.view': 'own' });
  await mine('/auth/api/plugins/hello/greetings', { json: { name: 'Mine' } });
  const list = await (await mine('/auth/api/plugins/hello/greetings')).json();
  expect(list).toEqual([{ id: expect.any(String), name: 'Mine' }]);
});

test('a plugin adds a request to the API, with its own permission', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const admin = await vocator.logInAsAdmin();
  await admin('/auth/api/plugins/hello/greetings', { json: { name: 'Grace' } });
  const makeKey = async (permissions: string[]) => {
    const app = { name: crypto.randomUUID(), permissions, perMinute: 100, lastDay: null };
    return (await (await admin('/auth/api/apps', { json: app })).json()).key as string;
  };
  const ask = (key: string, path: string) =>
    fetch(`${vocator.publicUrl}/api/v1${path}`, { headers: { Authorization: `Bearer ${key}` } });

  const key = await makeKey(['hello.view']);
  const answer = await ask(key, '/plugins/hello/greetings?size=1');
  expect(await answer.json()).toEqual({ data: [{ id: expect.any(String), name: 'Grace' }] });
  expect((await ask(await makeKey([]), '/plugins/hello/greetings')).status).toBe(403);
  const { paths } = await (await ask(key, '/openapi.json')).json();
  expect(paths['/plugins/hello/greetings'].get.tags).toEqual(['Hello']);

  // Only what the plugin opens for apps.
  const app = { name: 'Greeter', permissions: ['hello.greet'], perMinute: 100, lastDay: null };
  expect((await admin('/auth/api/apps', { json: app })).status).toBe(400);
});

test('a plugin writes in the activity log, together with its own change', async () => {
  const send = await startApp();
  const greet = (name: string) => send('/auth/api/plugins/hello/greetings', { json: { name } });
  await greet('Zoe');
  const { entries } = await (await send('/auth/api/activity?kind=hello:greeted')).json();
  expect(entries[0]).toMatchObject({
    kind: 'hello:greeted',
    userName: 'Admin',
    subjectName: 'Zoe',
  });
  const { plugins } = await (await send('/auth/api/activity/about')).json();
  expect(plugins).toEqual([
    {
      title: 'Hello',
      titles: { nl: 'Hallo' },
      kinds: [
        {
          kind: 'hello:greeted',
          label: 'Greeting',
          labels: { nl: 'Begroeting' },
          sentence: '{who} greeted {what}',
          sentences: { nl: '{who} heeft {what} begroet' },
        },
        expect.objectContaining({ kind: 'hello:word' }),
      ],
    },
  ]);
});

test('a plugin can only write the kinds in its package.json', async () => {
  const server = `export default ({ db, record }) => record(db, { kind: 'typo' })`;
  const activity = [{ key: 'made', label: 'Made' }];
  const vocator = { id: 'log-typo', title: 'Typo', activity };
  addPlugin(pluginsDir, makePackage('log-typo', { vocator }, server));
  const get = await startApp();
  const plugins = await (await get('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({ id: 'log-typo', error: expect.stringContaining('"typo"') }),
  );
  removePlugin(pluginsDir, 'log-typo');
});

test('a plugin adds a screen that uses the React of Vocator', async () => {
  const get = await startApp();
  const [plugin] = await (await get('/auth/api/plugins')).json();
  const body = await (await get(plugin.screen)).text();
  const imports = [...body.matchAll(/from\s*"([^"]+)"/g)].map((match) => match[1]);
  expect([...new Set(imports)].sort()).toEqual([
    '@vocator/plugin-kit/screen',
    '@vocator/ui-kit',
    'react',
    'react/jsx-runtime',
  ]);
});

test('the server part of a plugin is not public', async () => {
  const get = await startApp();
  expect((await get('/auth/plugin-files/hello/index.js')).status).toBe(200);
  expect((await get('/auth/plugin-files/hello/..%2fserver.js')).ok).toBe(false);
});

const part = { place: 'contact.card', key: 'orders', title: 'Orders' };
test.each([
  [
    'broken-start',
    'fails while starting',
    'export default () => { throw new Error("Oh no") }',
    'Oh no',
  ],
  [
    'broken-later',
    'fails a moment after starting',
    'export default async () => { await null; throw new Error("Oh no") }',
    'Oh no',
  ],
  ['broken-import', 'cannot be loaded', 'import "missing-package"', 'missing-package'],
  [
    'broken-permission',
    'asks for an unknown permission',
    'export default ({ allow }) => { allow("broken.typo") }',
    'broken.typo',
  ],
  [
    'broken-open',
    'does not say who may use a route',
    'export default ({ router }) => { router.get("/list", (_, response) => response.json([1])) }',
    'GET /list',
  ],
])('%s: a plugin that %s does not stop Vocator', async (id, _name, server, message) => {
  addPlugin(pluginsDir, makePackage(id, { vocator: { id, title: 'Broken' } }, server));
  const get = await startApp();
  const plugins = await (await get('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({ id, error: expect.stringContaining(message) }),
  );
  expect((await get('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } })).status).toBe(
    200,
  );

  removePlugin(pluginsDir, id);
  expect(
    existsSync(join(pluginsDir, 'node_modules/kysely')),
    'packages of other plugins stay',
  ).toBe(true);
  expect(listPlugins(pluginsDir).map(({ id }) => id)).toEqual(['hello']);
});

test('what went wrong with a plugin is only for people who may see plugins', async () => {
  const server = 'export default () => { throw new Error("Oh no") }';
  addPlugin(pluginsDir, makePackage('secret', { vocator: { id: 'secret', title: 'S' } }, server));
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const errorFor = async (permissions: Record<string, 'all'>) => {
    const send = await vocator.logInWithRole(permissions);
    const plugins = await (await send('/auth/api/plugins')).json();
    return plugins.find(({ id }: { id: string }) => id === 'secret').error;
  };
  expect(await errorFor({})).toBe('It did not start.');
  expect(await errorFor({ 'plugins.view': 'all' })).toBe('Oh no');
  removePlugin(pluginsDir, 'secret');
});

/** The permissions that administrators can choose from, by the id of their category. */
async function listGroups() {
  const { groups } = await (await (await startApp())('/auth/api/roles')).json();
  return Object.fromEntries(groups.map((group: { id: string }) => [group.id, group]));
}

test('a plugin adds permissions in its own categories and in those of Vocator', async () => {
  const before = await listGroups();
  const vocator = {
    ...{ id: 'cards', title: 'Cards', titles: { nl: 'Kaarten' } },
    categories: [{ id: 'paper', title: 'Paper' }],
    permissions: [
      { key: 'view', description: 'See cards.', descriptions: { nl: 'Kaarten zien.' } },
      { key: 'edit', title: 'Write', description: 'Write cards.', owned: true },
      { key: 'order', title: 'Order', description: 'Order paper.', category: 'paper' },
      // The same as in Vocator itself, on purpose.
      { key: 'users.delete', title: 'Delete', description: 'Mine.', category: 'users' },
    ],
  };
  addPlugin(pluginsDir, makePackage('cards', { vocator }));
  onTestFinished(() => removePlugin(pluginsDir, 'cards'));
  const { users, ...groups } = await listGroups();

  expect(groups.cards).toMatchObject({ title: 'Cards', titles: { nl: 'Kaarten' }, plugin: true });
  expect(groups.cards.permissions).toEqual([
    {
      ...{ key: 'cards.view', title: 'View', titles: { nl: 'Bekijken' }, owned: false },
      ...{ description: 'See cards.', descriptions: { nl: 'Kaarten zien.' } },
    },
    {
      ...{ key: 'cards.edit', title: 'Write', titles: {}, owned: true, needs: 'cards.view' },
      ...{ description: 'Write cards.', descriptions: {} },
    },
  ]);
  expect(groups['cards.paper'].permissions).toMatchObject([{ key: 'cards.order' }]);

  // What Vocator has itself stays the same, and what is new says which plugin it is from.
  const own = before.users.permissions;
  expect(users.permissions.slice(0, own.length)).toEqual(own);
  expect(users.permissions.slice(own.length)).toMatchObject([
    { key: 'cards.users.delete', plugin: { title: 'Cards' } },
  ]);
  const vocatorApp = await startVocator({ db, pluginsDir });
  onTestFinished(vocatorApp.stop);
  const someone = await vocatorApp.logInWithRole({ 'cards.users.delete': 'all' });
  expect((await someone('/auth/api/users')).status).toBe(403);
});

test('a plugin draws and reads a question in a form, and looks for spam', async () => {
  // It says what it got, to see that sensitive answers are not in it.
  const source = makePackage(
    'levels',
    {
      vocator: {
        ...{ id: 'levels', title: 'Levels' },
        questions: [{ key: 'level', title: 'Level', base: 'number' }],
        spamChecks: [{ key: 'all', title: 'Everything' }],
      },
    },
    `export default ({ addFormQuestion, addSpamCheck }) => {
      addFormQuestion('level', {
        settings: { parse: (settings) => settings },
        draw: ({ label }, { name, id, attributes, sent, text }) =>
          '<input id="' + id + '" name="' + name + '" title="' + text(label) + '" value="' +
          text(sent[0] ?? '') + '" ' + attributes + '>',
        read: ([sent = '']) => {
          if (sent === 'broken') throw new Error('No level')
          return sent ? sent.length : null
        },
      })
      addSpamCheck('all', ({ answers }) => {
        globalThis.seenBySpamCheck = answers
        return answers.level === 4
      })
    }`,
  );
  mkdirSync(join(source, 'dist/screen'));
  writeFileSync(join(source, 'dist/screen/index.js'), '');
  addPlugin(pluginsDir, source);
  onTestFinished(() => removePlugin(pluginsDir, 'levels'));
  const { id: groupId } = await db
    .selectFrom('contactFieldGroups')
    .select('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('contactFields')
    .values({ name: 'health', title: 'Health', type: 'text', sensitive: true, groupId } as never)
    .execute();
  const content: FormContent = {
    ...{ format: 1, texts: formTexts.en, after: formAfter.en },
    blocks: [
      {
        ...{ id: 'level', type: 'plugin', title: 'Your level', name: 'level', required: true },
        ...{ plugin: 'levels', question: 'level', kind: 'Level', pluginName: 'Levels' },
        settings: { label: '"<b>' },
      },
      { id: 'health', type: 'text', title: 'Health', name: 'health', field: 'health' },
    ],
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Levels', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const address = `${vocator.publicUrl}/e/forms/${id}`;
  expect(await (await fetch(address)).text()).toContain('title="&quot;&lt;b&gt;"');

  const post = async (level: string) => {
    // As if someone opened the form a minute ago.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 60_000);
    const { token } = createVisits(testSecret).open(id);
    clock.mockRestore();
    const body = new URLSearchParams({ _token: token, level, health: 'wheelchair' });
    return fetch(address, { method: 'POST', body });
  };
  const wrong = await post('broken');
  expect(wrong.status).toBe(422);
  expect(await wrong.text()).toContain('value="broken"');
  expect((await post('abc')).status).toBe(200);
  expect((globalThis as { seenBySpamCheck?: unknown }).seenBySpamCheck).toEqual({ level: 3 });
  expect((await post('abcd')).status).toBe(200);
  const entries = await db
    .selectFrom('formEntries')
    .select(['answers', 'spam'])
    .where('formId', '=', id)
    .orderBy('id')
    .execute();
  expect(entries.map(({ spam }) => spam)).toEqual([null, ['levels:all']]);
  expect(JSON.stringify(sure(entries[0]).answers)).toContain('3');
});

const card = { key: 'card', title: 'Card' };
const question = { key: 'scale', title: 'Scale', base: 'number' };
const greet = { key: 'greet', title: 'Greet', description: 'Greet someone.' };
const step = { key: 'call', title: 'Call' };
test.each([
  ['a key twice', { permissions: [greet, greet] }, '"greet" is there twice'],
  ['a strange key', { permissions: [{ ...greet, key: '../users' }] }, 'cannot be the key'],
  ['no title', { permissions: [{ ...greet, title: '' }] }, 'has no title'],
  ['no description', { permissions: [{ ...greet, description: '' }] }, 'has no description'],
  ['no such category', { permissions: [{ ...greet, category: 'typo' }] }, 'no category "typo"'],
  ['no such menu', { menu: { category: 'typo' } }, 'no category "typo" in the menu'],
  ['a menu without a name', { menu: { category: {} } }, 'in the menu has no title'],
  ['a strange path', { menu: { items: [{ path: '../users', title: 'X' }] } }, 'cannot be a path'],
  ['a path twice', { menu: { items: [{ title: 'X' }, { title: 'Y' }] } }, 'in the menu twice'],
  ['an item without a title', { menu: { items: [{ path: 'x' }] } }, 'has no title in the menu'],
  [
    'an item for no permission',
    { permissions: [greet], menu: { items: [{ title: 'X', permission: 'view' }] } },
    'no permission "view" for the menu',
  ],
  ['a block without a title', { blocks: [{ key: 'card' }] }, 'The block "card" has no title'],
  ['a block twice', { blocks: [card, card] }, 'The block "card" is there twice'],
  ['a strange block', { blocks: [{ ...card, key: '../x' }] }, 'cannot be the key of a block'],
  [
    'a block for no permission',
    { blocks: [{ ...card, permission: 'view' }] },
    'no permission "view" for the block "card"',
  ],
  [
    'a block nowhere',
    { blocks: [{ ...card, on: ['sms'] }] },
    'has to be on "email", "page" or both',
  ],
  ['a script in an email', { blocks: [{ ...card, script: true }] }, 'cannot have a script'],
  [
    'a strange website',
    {
      blocks: [
        { ...card, on: ['page'], websites: { data: ["https://a.test; script-src 'self'"] } },
      ],
    },
    'is not a website for the block "card"',
  ],
  [
    'a question without a title',
    { questions: [{ key: 'x', base: 'text' }] },
    'The question "x" has no title',
  ],
  ['a question twice', { questions: [question, question] }, 'The question "scale" is there twice'],
  [
    'a question with a strange answer',
    { questions: [{ ...question, base: 'stars' }] },
    'There is no type "stars" for the question "scale"',
  ],
  [
    'a step without a title',
    { campaignSteps: [{ ...step, title: '' }] },
    'The step "call" has no title',
  ],
  ['a step twice', { campaignSteps: [step, step] }, 'The step "call" is there twice'],
  ['a strange step', { campaignSteps: [{ ...step, key: '../x' }] }, 'cannot be the key of a step'],
  [
    'a step for no permission',
    { campaignSteps: [{ ...step, permission: 'view' }] },
    'no permission "view" for the step "call"',
  ],
  [
    'a strange start',
    { campaignStarts: [{ ...step, key: '../x' }] },
    'cannot be the key of a start',
  ],
  [
    'a start with a strange field',
    { campaignStarts: [{ ...step, fields: [{ name: 'total', title: 'Total', type: 'money' }] }] },
    'no type "money" for the field "total" of the start "call"',
  ],
  [
    'a strange rule',
    { scoreRules: [{ ...step, key: '../x' }] },
    'cannot be the key of a rule of a score',
  ],
  ['a part without a title', { parts: [{ ...part, title: '' }] }, 'The part "orders" has no title'],
  ['a part twice', { parts: [part, part] }, 'The part "orders" is there twice'],
  ['a strange part', { parts: [{ ...part, key: '../x' }] }, 'cannot be the key of a part'],
  ['a part nowhere', { parts: [{ ...part, place: 'x' }] }, 'There is no place "x"'],
  [
    'a part of the dashboard without a description',
    { parts: [{ ...part, place: 'dashboard.part' }] },
    'The part "orders" has no description',
  ],
  [
    'a part for no permission',
    { parts: [{ ...part, permission: 'view' }] },
    'no permission "view" for the part "orders"',
  ],
  [
    'a step of the setup without a title',
    { setupSteps: [{ key: 'connect' }] },
    'The step of the setup "connect" has no title',
  ],
  [
    'a step of the setup without files',
    { setupSteps: [{ key: 'connect', title: 'Connect' }] },
    'needs both server.ts and screen.tsx',
  ],
  ['a part without a screen', { parts: [part] }, 'A plugin with parts needs screen.tsx'],
  ['a category of Vocator', { categories: [{ id: 'users', title: 'Mine' }] }, 'already a category'],
])(
  'a plugin with %s is not installed, and does not stop Vocator',
  async (_name, extra, message) => {
    const mistake = { vocator: { id: 'mistake', title: 'Mistake', ...extra } };
    const source = makePackage('mistake', mistake);
    expect(() => addPlugin(pluginsDir, source)).toThrow(message);

    // Also when it gets there in another way, such as an update with npm.
    makePackage('mistake', { vocator: { id: 'mistake', title: 'Mistake' } });
    addPlugin(pluginsDir, source);
    onTestFinished(() => removePlugin(pluginsDir, 'mistake'));
    writeFileSync(
      join(pluginsDir, 'node_modules/mistake/package.json'),
      JSON.stringify({ name: 'mistake', version: '1.0.1', type: 'module', ...mistake }),
    );
    const get = await startApp();
    const plugins = await (await get('/auth/api/plugins')).json();
    expect(plugins).toContainEqual(
      expect.objectContaining({ id: 'mistake', error: expect.stringContaining(message) }),
    );
    const { groups } = await (await get('/auth/api/roles')).json();
    expect(groups.map(({ id }: { id: string }) => id)).not.toContain('mistake');
  },
);

test('a plugin chooses where its screens are in the menu', async () => {
  const menu = {
    category: { title: 'Learning', titles: { nl: 'Leren' } },
    items: [
      { title: 'Courses', titles: { nl: 'Cursussen' } },
      { path: 'people/teachers', title: 'Teachers', permission: 'greet' },
    ],
  };
  const packages = [
    ['courses', { menu, permissions: [greet] }],
    ['cards', { menu: { category: 'content' } }],
  ] as const;
  for (const [id, extra] of packages) {
    addPlugin(pluginsDir, makePackage(id, { vocator: { id, title: 'Mine', ...extra } }));
    onTestFinished(() => removePlugin(pluginsDir, id));
  }
  const plugins: { id: string; menu: PluginMenu }[] = await (
    await (
      await startApp()
    )('/auth/api/plugins')
  ).json();
  const menuOf = (id: string) => sure(plugins.find((plugin) => plugin.id === id)).menu;
  expect(menuOf('courses')).toEqual({
    category: menu.category,
    items: [
      { path: '', title: 'Courses', titles: { nl: 'Cursussen' } },
      { path: 'people/teachers', title: 'Teachers', titles: {}, permission: 'courses.greet' },
    ],
  });
  expect(menuOf('cards')).toEqual({
    category: 'content',
    items: [{ path: '', title: 'Mine', titles: {} }],
  });
  // One that says nothing about it is there too.
  expect(menuOf('hello')).toEqual({
    category: 'plugins',
    items: [{ path: '', title: 'Hello', titles: { nl: 'Hallo' } }],
  });
});

/** An email with the block of the example plugin, that nobody finished yet. */
const greeting = (text: object[] = []) => ({
  ...{ format: 3, preview: [], subject: [{ type: 'text', text: 'Hi' }] },
  blocks: [
    {
      ...{ id: 'greeting', type: 'plugin', plugin: 'hello', block: 'greeting' },
      ...{ name: 'Greeting', pluginName: 'Hello', settings: { text } },
    },
  ],
});
const written = greeting([{ type: 'text', text: 'Good day' }]);

test('a plugin adds a block to the email editor', async () => {
  const send = await startApp();
  const [plugin] = await (await send('/auth/api/plugins')).json();
  expect(plugin.blocks).toEqual([
    {
      ...{ key: 'greeting', title: 'Greeting', titles: { nl: 'Begroeting' } },
      ...{ on: ['email', 'page'], script: false, websites: { data: [], frames: [] } },
    },
    {
      ...{ key: 'countdown', title: 'Countdown', titles: { nl: 'Aftellen' } },
      ...{ on: ['page'], script: true, websites: { data: [], frames: [] } },
    },
  ]);
  const { id } = await (await send('/auth/api/emails', { json: { name: 'Mail' } })).json();
  const path = `/auth/api/emails/${id}`;
  const revisions = [(await (await send(path)).json()).revision];
  const save = async (content: object, send: Awaited<ReturnType<typeof startApp>>) => {
    const to = crypto.randomUUID().replaceAll('-', '');
    const json = { name: 'Mail', content, from: revisions, to };
    const answer = await (await send(path, { method: 'PUT', json })).json();
    revisions.push(to);
    return answer.problems;
  };
  const publish = (send: Awaited<ReturnType<typeof startApp>>) =>
    send(`${path}/publish`, { json: { revision: revisions.at(-1), note: '' } });

  expect(await save(greeting(), send)).toEqual([
    {
      ...{ at: 'greeting', problem: 'own', detail: 'write the greeting.' },
      details: { nl: 'schrijf de begroeting.' },
    },
  ]);
  expect((await publish(send)).status).toBe(400);
  expect(await save(written, send)).toEqual([]);
  const { id: version } = await (await publish(send)).json();
  const show = async (send: Awaited<ReturnType<typeof startApp>>, query = '') =>
    (await send(`${path}/preview${query}`)).text();
  const live = await show(send, `?version=${version}`);
  expect(live).toContain('<strong>Good day</strong>');

  // Also in a synced pattern.
  const { blocks } = written;
  const pattern = { name: 'P', synced: true, content: { format: 3, blocks } };
  const made = await send('/auth/api/patterns', { json: pattern });
  const { id: patternId } = await made.json();
  const inPattern = { ...written, blocks: [{ id: 'p', type: 'pattern', pattern: patternId }] };
  expect(await save(inPattern, send)).toEqual([]);
  await publish(send);

  // Without the plugin the block stays, and what is published too.
  removePlugin(pluginsDir, 'vocator-plugin-hello');
  onTestFinished(() => addPlugin(pluginsDir, `./${relative('.', helloDir)}`));
  const after = await startApp();
  const gone = { problem: 'plugin', detail: 'Hello' };
  expect(await save(inPattern, after)).toEqual([{ at: 'p', ...gone }]);
  expect(await save(written, after)).toEqual([{ at: 'greeting', ...gone }]);
  expect((await (await after(path)).json()).draft.blocks).toEqual(written.blocks);
  expect(await show(after)).not.toContain('Good day');
  expect((await publish(after)).status).toBe(400);
  expect(await show(after, `?version=${version}`)).toBe(live);

  // Another live version of the pattern would make the published email again, without the block.
  const other = [
    ...blocks,
    { id: 't', type: 'text', lines: [{ text: [{ type: 'text', text: 'x' }] }] },
  ];
  const at = `/auth/api/patterns/${patternId}`;
  const from = [(await (await after(at)).json()).revision];
  const json = { content: { format: 3, blocks: other.slice(1) }, from, to: 'a'.repeat(32) };
  await after(at, { method: 'PUT', json });
  const answer = await after(`${at}/publish`, { json: { revision: 'a'.repeat(32) } });
  expect(answer.status).toBe(200);
});

test('a plugin adds blocks to landing pages', async () => {
  const websites = { data: ['https://api.example.com'], frames: ['https://*.example.org'] };
  const source = makePackage(
    'seats',
    {
      vocator: {
        ...{ id: 'seats', title: 'Seats' },
        blocks: [{ key: 'left', title: 'Seats left', on: ['page'], script: true, websites }],
      },
    },
    `export default ({ addPageBlock }) =>
      addPageBlock('left', {
        settings: { parse: (settings) => settings },
        draw: ({ course }, { text, link, look }) => {
          if (course === 'broken') throw new Error('No course')
          return '<a class="seats" title="' + text(course) + '" href="' +
            link('https://example.com/?a=1&b=2') + '">' + look.align + '</a>'
        },
        css: '.seats{color:red}</style><script>',
      })`,
  );
  for (const part of ['screen', 'page']) {
    mkdirSync(join(source, 'dist', part), { recursive: true });
    writeFileSync(join(source, 'dist', part, 'index.js'), `// ${part}`);
  }
  addPlugin(pluginsDir, source);
  let isThere = true;
  const removeIt = () => {
    if (isThere) {
      removePlugin(pluginsDir, 'seats');
    }
    isThere = false;
  };
  onTestFinished(removeIt);

  const start = async () => {
    const vocator = await startVocator({ db, pluginsDir });
    onTestFinished(vocator.stop);
    return { vocator, send: await vocator.logInAsAdmin() };
  };
  const { vocator, send } = await start();
  const named = { json: { name: 'Seats', address: 'seats', language: 'en' } };
  const { id } = await (await send('/auth/api/pages', named)).json();
  const path = `/auth/api/pages/${id}`;
  const { draft, ...atFirst } = await (await send(path)).json();
  let { revision } = atFirst;
  const save = async (...blocks: object[]) => {
    const to = crypto.randomUUID().replaceAll('-', '');
    const json = { content: { ...draft, title: 'Seats', blocks }, from: [revision], to };
    const saved = await (await send(path, { method: 'PUT', json })).json();
    revision = to;
    return saved.problems;
  };
  const block = (plugin: string, block: string, settings: object) => ({
    ...{ id: `${plugin}-${block}`, type: 'plugin', plugin, block, settings },
    ...{ name: 'Block', pluginName: 'Plugin' },
  });
  const seats = (course: string) => block('seats', 'left', { course });

  // What is wrong is said at the block, and the preview goes without one that does not work.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const broken = { at: 'seats-left', problem: 'broken', detail: 'No course' };
  expect(await save(seats('broken'), block('hello', 'countdown', {}))).toEqual([
    broken,
    {
      ...{ at: 'hello-countdown', problem: 'own', detail: 'choose a day.' },
      details: { nl: 'kies een dag.' },
    },
  ]);
  vi.mocked(console.error).mockRestore();
  expect((await send(`${path}/publish`, { json: { revision } })).status).toBe(400);

  const day = block('hello', 'countdown', { day: '2099-05-01', label: '<b>Open' });
  const all = [seats('"<b>'), day, { ...day, id: 'twice' }];
  expect(await save(...all)).toEqual([]);
  expect((await send(`${path}/publish`, { json: { revision } })).status).toBe(200);
  const visit = () => fetch(`${vocator.publicUrl}/seats`);
  const page = await visit();
  const html = await page.text();
  expect(html).toContain('<div data-block="seats/left"><a class="seats" title="&#34;&#60;b&#62;"');
  expect(html).toContain('href="https://example.com/?a=1&#38;b=2">left</a>');
  // It works without JavaScript, and every plugin has one script, however many blocks there are.
  expect(html).toContain('<time datetime="2099-05-01">2099-05-01</time>');
  // What the CSS of a plugin says cannot end the styles.
  const outside = html.replace(/<style>.*?<\/style>/s, '');
  expect(outside.match(/<script[^>]*>/g)).toEqual([
    '<script type="module" src="/assets/plugins/seats/index.js">',
    '<script type="module" src="/assets/plugins/hello/index.js">',
  ]);
  expect(html.match(/hello-days\{/g)).toHaveLength(1);
  const policy = sure(page.headers.get('content-security-policy'));
  const from = `${new URL(vocator.publicUrl).origin}/assets/plugins`;
  expect(policy).toContain(`script-src ${from}/seats/ ${from}/hello/;`);
  expect(policy).toContain('connect-src https://api.example.com;');
  expect(policy).toContain('frame-src https://*.example.org;');
  expect(policy).not.toMatch(/unsafe|script-src[^;]*'self'/);

  const script = await fetch(`${from}/hello/index.js`);
  expect(script.status).toBe(200);
  expect(await script.text()).toContain('hello/countdown');
  // Only what is for pages, and not the screens or the server.
  for (const other of ['../screen/index.js', '..%2fscreen%2findex.js', 'server.js']) {
    const answer = await fetch(`${from}/hello/${other}`);
    expect(answer.headers.get('content-type')).not.toContain('javascript');
  }
  const preview = await send(`${path}/preview`);
  const sandbox = preview.headers.get('content-security-policy');
  expect(sandbox).toMatch(/sandbox allow-scripts allow-forms; script-src/);

  // An email says no to a block that is only for pages.
  const { id: email } = await (await send('/auth/api/emails', { json: { name: 'M' } })).json();
  const mail = await (await send(`/auth/api/emails/${email}`)).json();
  const json = {
    ...{ name: 'M', from: [mail.revision], to: 'b'.repeat(32) },
    content: { ...greeting(), blocks: [day] },
  };
  const saved = await send(`/auth/api/emails/${email}`, { method: 'PUT', json });
  expect((await saved.json()).problems).toEqual([{ at: 'hello-countdown', problem: 'only-pages' }]);

  // Without the plugin, the page keeps what it had, and nothing of the plugin may load any more.
  removeIt();
  const later = await start();
  const after = await fetch(`${later.vocator.publicUrl}/seats`);
  expect(await after.text()).toContain('class="seats"');
  const now = sure(after.headers.get('content-security-policy'));
  expect(now).not.toContain('seats');
  expect(now).not.toContain('example');
  expect(now).toContain('/assets/plugins/hello/');
});

test('a plugin adds a question to forms', async () => {
  const send = await startApp();
  const [plugin] = await (await send('/auth/api/plugins')).json();
  expect(plugin.questions).toEqual([
    { key: 'scale', title: 'Scale', titles: { nl: 'Schaal' }, base: 'number' },
  ]);
  const { id } = await (await send('/auth/api/forms', { json: { name: 'Form' } })).json();
  const path = `/auth/api/forms/${id}`;
  const { draft, revision } = await (await send(path)).json();
  const from = [revision];
  const save = async (change: object, send: Awaited<ReturnType<typeof startApp>>) => {
    const scale = {
      ...{ id: 'scale', type: 'plugin', plugin: 'hello', question: 'scale' },
      ...{ title: 'How was it?', name: 'scale', kind: 'Scale', pluginName: 'Hello' },
      ...{ settings: { low: 'Bad', high: 'Good' }, ...change },
    };
    const to = crypto.randomUUID().replaceAll('-', '');
    const json = { content: { ...draft, blocks: [scale] }, from, to };
    const { problems } = await (await send(path, { method: 'PUT', json })).json();
    from.push(to);
    return problems;
  };
  const publish = (send: Awaited<ReturnType<typeof startApp>>) =>
    send(`${path}/publish`, { json: { revision: from.at(-1) } });

  expect(await save({ settings: { low: 'Bad' } }, send)).toEqual([
    {
      ...{ at: 'scale', problem: 'own', detail: 'say what 1 and 5 mean.' },
      details: { nl: 'schrijf wat 1 en 5 betekenen.' },
    },
  ]);
  expect((await publish(send)).status).toBe(400);
  // The answer is a number, so it does not fit in a field for an email address.
  expect(await save({ field: 'email' }, send)).toEqual([{ at: 'scale', problem: 'field-type' }]);
  expect(await save({}, send)).toEqual([]);
  expect((await publish(send)).status).toBe(200);

  // Without the plugin the question stays, and what is published too.
  removePlugin(pluginsDir, 'vocator-plugin-hello');
  onTestFinished(() => addPlugin(pluginsDir, `./${relative('.', helloDir)}`));
  const after = await startApp();
  expect(await save({ help: 'New' }, after)).toEqual([
    { at: 'scale', problem: 'plugin', detail: 'Hello' },
  ]);
  const form = await (await after(path)).json();
  expect(form.published.blocks[0].settings).toEqual({ low: 'Bad', high: 'Good' });
  expect((await publish(after)).status).toBe(400);
});

test('a plugin adds a step to campaigns', async () => {
  const send = await startApp();
  const [plugin] = await (await send('/auth/api/plugins')).json();
  expect(plugin.campaignSteps).toMatchObject([{ key: 'greet', permission: 'hello.greet' }]);
  const json = { name: 'Greetings', start: { type: 'form' } };
  const { id } = await (await send('/auth/api/campaigns', { json })).json();
  const path = `/auth/api/campaigns/${id}`;
  const { revision } = await (await send(path)).json();
  const from = [revision];
  const save = async (words: string, send: Awaited<ReturnType<typeof startApp>>) => {
    const greet = { id: 'greet', type: 'hello:greet', kind: 'Greet', pluginName: 'Hello' };
    const steps = [{ ...greet, settings: { words } }];
    const to = crypto.randomUUID().replaceAll('-', '');
    const json = { content: { format: 1, start: { type: 'form' }, steps }, from, to };
    const { problems } = await (await send(path, { method: 'PUT', json })).json();
    from.push(to);
    return problems.filter(({ at }: { at: string }) => at === 'greet');
  };
  expect(await save('', send)).toEqual([
    {
      ...{ at: 'greet', problem: 'own', detail: 'Write what to say.' },
      details: { nl: 'Schrijf wat je wilt zeggen.' },
    },
  ]);
  expect(await save('Hi', send)).toEqual([]);

  // Without the plugin the step stays, with what someone wrote.
  removePlugin(pluginsDir, 'vocator-plugin-hello');
  onTestFinished(() => addPlugin(pluginsDir, `./${relative('.', helloDir)}`));
  const after = await startApp();
  expect(await save('Hi', after)).toEqual([{ at: 'greet', problem: 'plugin', detail: 'Hello' }]);
  const { draft } = await (await after(path)).json();
  expect(draft.steps[0].settings).toEqual({ words: 'Hi' });
});

test('the step of a plugin does something for a contact, once their turn has come', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const step = { id: 'greet', type: 'hello:greet', settings: { words: 'Welcome!' } };
  const content = { format: 1 as const, start: { type: 'form' as const }, steps: [step] };
  const { id: campaignId } = await db
    .insertInto('campaigns')
    .values({ name: 'Welcome', draft: content, revision: 'a', createdBy: null, changedBy: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: versionId } = await db
    .insertInto('campaignVersions')
    .values({ campaignId, number: 1, content, uses: '[]', liveBy: null, liveByName: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: contactId } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', email: 'ada.step@example.com' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const run = { campaignId, versionId, contactId, context: {}, once: null };
  await db
    .insertInto('campaignRuns')
    .values({ ...run, step: 'greet', dueAt: new Date() })
    .execute();
  const log = { log: vi.fn(), error: vi.fn() };
  expect(await vocator.app.campaigns.run(new AbortController().signal, log)).toBe(true);
  const send = await vocator.logInAsAdmin();
  const { events } = await (await send(`/auth/api/contacts/${contactId}/events`)).json();
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: 'hello:greeted',
      details: expect.objectContaining({ detail: 'Welcome!', why: 'Campaign Welcome' }),
    }),
  );
  expect(await db.selectFrom('campaignRuns').select(['reason', 'failed']).execute()).toEqual([
    { reason: 'end', failed: false },
  ]);
  await db.deleteFrom('contacts').where('id', '=', contactId).execute();
});

test('a plugin says what its step would do in a test, and does nothing', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const segment = await db
    .insertInto('segments')
    .values({ name: 'Newsletter' } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const step = { id: 'greet', type: 'hello:greet', settings: { words: 'Welcome!' } };
  const start = { type: 'segment' as const, segment: segment.id };
  const { id } = await db
    .insertInto('campaigns')
    .values({
      ...{ name: 'Test', revision: 'a', createdBy: null, changedBy: null },
      draft: { format: 1 as const, start, steps: [step] },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { id: contact } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', email: 'ada.test@example.com' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const began = new Date().toISOString();
  const json = { contact, began, time: began, revision: 'a', at: 'greet' };
  const tested = await send(`/auth/api/campaigns/${id}/test`, { json });
  expect(await tested.json()).toMatchObject({
    done: { text: 'Greets with "Welcome!"', texts: { nl: 'Groet met "Welcome!"' } },
    ended: 'end',
  });
  const { events } = await (await send(`/auth/api/contacts/${contact}/events`)).json();
  expect(events.filter(({ kind }: { kind: string }) => kind === 'hello:greeted')).toEqual([]);
  await db.deleteFrom('campaigns').where('id', '=', id).execute();
  await db.deleteFrom('segments').where('id', '=', segment.id).execute();
  await db.deleteFrom('contacts').where('id', '=', contact).execute();
});

test('a plugin starts campaigns, and the steps use what comes with it', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const start = { type: 'plugin' as const, start: 'hello:greeted', pluginName: 'Hello' };
  const { id } = await (
    await send('/auth/api/campaigns', { json: { name: 'After a greeting', start } })
  ).json();
  const path = `/auth/api/campaigns/${id}`;
  const { starts } = await (await send('/auth/api/campaigns/choices')).json();
  expect(starts).toMatchObject([{ id: 'hello:greeted', plugin: { title: 'Hello' } }]);

  const { revision } = await (await send(path)).json();
  // Who was greeted twice takes the first path.
  const often = { on: 'start:greetings', is: 'more', value: 1 };
  const greet = (id: string, words: string) => ({ id, type: 'hello:greet', settings: { words } });
  // Until they are greeted again, for the second time.
  const next = {
    ...{ id: 'next', type: 'until' },
    settings: { for: 'plugin', start: 'hello:greeted', amount: 1, unit: 'days' },
    paths: ['happened', 'else'].map((id) => ({ id, steps: [] })),
  };
  const split = {
    ...{ id: 'split', type: 'split' },
    settings: { paths: [{ id: 'often', rules: { match: 'all', rules: [often] } }] },
    paths: [
      { id: 'often', steps: [greet('again', 'Again!')] },
      { id: 'else', steps: [greet('first', 'First!'), next] },
    ],
  };
  const to = crypto.randomUUID().replaceAll('-', '');
  const save = { content: { format: 1, start, steps: [split] }, from: [revision], to };
  expect(await (await send(path, { method: 'PUT', json: save })).json()).toEqual({ problems: [] });
  const other = { ...save, content: { ...save.content, start: { type: 'form' } }, from: [to] };
  expect((await send(path, { method: 'PUT', json: other })).status).toBe(400);
  const live = await send(`${path}/live`, { json: { revision: to } });
  expect(live.status, await live.text()).toBe(200);

  const contact = await send('/auth/api/contacts', { json: { externalId: 'started' } });
  const { id: contactId } = await contact.json();
  const change = { kind: 'plugin', action: 'hello:greet' };
  await send('/auth/api/contacts/bulk', { json: { target: { ids: [contactId] }, change } });
  const run = await db
    .selectFrom('campaignRuns')
    .select('context')
    .where('campaignId', '=', id)
    .executeTakeFirstOrThrow();
  expect(run.context.given?.values).toEqual({ greetings: 1, at: expect.any(String) });
  const log = { log: vi.fn(), error: vi.fn() };
  expect(await vocator.app.campaigns.run(new AbortController().signal, log)).toBe(true);
  const { events } = await (await send(`/auth/api/contacts/${contactId}/events`)).json();
  expect(events).toContainEqual(
    expect.objectContaining({ details: expect.objectContaining({ detail: 'First!' }) }),
  );
  const started = events.find(({ kind }: { kind: string }) => kind === 'campaign.started');
  expect(started.details.began).toEqual({
    ...{ title: 'Someone was greeted', titles: { nl: 'Iemand is begroet' } },
  });

  const pathOfNext = () =>
    db.selectFrom('campaignRunSteps').select('path').where('step', '=', 'next').execute();
  expect(await pathOfNext()).toEqual([]);
  await send('/auth/api/contacts/bulk', { json: { target: { ids: [contactId] }, change } });
  await vocator.app.campaigns.run(new AbortController().signal, log);
  expect(await pathOfNext()).toEqual([{ path: 'happened' }]);
  await db.deleteFrom('contacts').where('id', '=', contactId).execute();
});

test('a plugin brings patterns, also with its own blocks', async () => {
  const send = await startApp();
  const ready = '/auth/api/patterns/ready';
  const list = await (await send(ready)).json();
  expect(list).toContainEqual({
    ...{ id: 'hello:welcome', name: 'Welcome', names: { nl: 'Welkom' }, category: 'Headers' },
    ...{ categories: { nl: 'Kopteksten' }, from: 'Hello', fromNames: { nl: 'Hallo' }, theme: null },
    ...{ types: ['plugin', 'text'], onlyEmails: false, onlyPages: false },
  });
  const { blocks } = await (await send(`${ready}/hello:welcome/blocks`)).json();
  expect(blocks[0]).toMatchObject({ plugin: 'hello', pluginName: 'Hello', name: 'Greeting' });
  const preview = await (await send(`${ready}/hello:welcome/preview`)).text();
  expect(preview).toContain('<strong>Welcome</strong>');
  expect((await send(`${ready}/hello:nothing/blocks`)).status).toBe(404);
});

test('a plugin with a wrong pattern does not start, and says what is wrong', async () => {
  const patterns = {
    'wrong-type': { format: 3, name: 'X', blocks: [{ type: 'typo' }] },
    'wrong-block': { format: 3, name: 'X', blocks: [{ type: 'plugin', block: 'none' }] },
    'wrong-color': { format: 3, name: 'X', blocks: [{ type: 'line', style: { color: 'sun' } }] },
  };
  for (const [id, pattern] of Object.entries(patterns)) {
    const code = `export default ({ addEmailPattern }) => addEmailPattern('one', ${JSON.stringify(pattern)})`;
    addPlugin(pluginsDir, makePackage(id, { vocator: { id, title: 'X' } }, code));
    onTestFinished(() => removePlugin(pluginsDir, id));
  }
  const send = await startApp();
  const plugins: { id: string; error: string }[] = await (await send('/auth/api/plugins')).json();
  const errorOf = (id: string) => sure(plugins.find((plugin) => plugin.id === id)).error;
  expect(errorOf('wrong-type')).toContain('pattern "one": blocks.0.type');
  expect(errorOf('wrong-block')).toContain('has a block "none" that is not there');
  expect(errorOf('wrong-color')).toContain('no-color');
  const list: { from: string }[] = await (await send('/auth/api/patterns/ready')).json();
  expect(list.some(({ from }) => from === 'X')).toBe(false);
});

test('a plugin with a block needs the code for it', async () => {
  const blocks = [{ key: 'card', title: 'Card' }];
  const add = (id: string, server: string) => {
    const source = makePackage(id, { vocator: { id, title: 'Cards', blocks } }, server);
    mkdirSync(join(source, 'dist/screen'), { recursive: true });
    writeFileSync(join(source, 'dist/screen/index.js'), '');
    addPlugin(pluginsDir, source);
    onTestFinished(() => removePlugin(pluginsDir, id));
  };
  add('no-block', 'export default () => {}');
  add('other-block', 'export default ({ addEmailBlock }) => addEmailBlock("typo", {})');
  const noScreen = makePackage('no-screen', { vocator: { id: 'no-screen', title: 'X', blocks } });
  expect(() => addPlugin(pluginsDir, noScreen)).toThrow('needs both server.ts and screen.tsx');
  const plugins: { id: string; error: string }[] = await (
    await (
      await startApp()
    )('/auth/api/plugins')
  ).json();
  const errorOf = (id: string) => sure(plugins.find((plugin) => plugin.id === id)).error;
  expect(errorOf('no-block')).toContain('does not add the block "card"');
  expect(errorOf('other-block')).toContain('"typo" is not under "blocks"');
});

test('refuses packages that are not plugins and ids that are taken', () => {
  expect(() => addPlugin(pluginsDir, makePackage('other', {}))).toThrow('not a Vocator plugin');
  const twin = makePackage('twin', { vocator: { id: 'hello', title: 'Twin' } });
  expect(() => addPlugin(pluginsDir, twin)).toThrow('already uses the id');
  // It would share the permissions of Vocator itself.
  const core = makePackage('core', { vocator: { id: 'users', title: 'Core' } });
  expect(() => addPlugin(pluginsDir, core)).toThrow('not a Vocator plugin');
  expect(listPlugins(pluginsDir).map(({ packageName }) => packageName)).toEqual([
    'vocator-plugin-hello',
  ]);
});

test('adding a plugin from a folder again takes its new files, also with the same version', () => {
  const vocator = { id: 'again', title: 'Before' };
  const source = makePackage('again', { vocator });
  addPlugin(pluginsDir, source);
  onTestFinished(() => removePlugin(pluginsDir, 'again'));
  const title = () => listPlugins(pluginsDir).find(({ id }) => id === 'again')?.title;
  expect(title()).toBe('Before');

  makePackage('again', { vocator: { ...vocator, title: 'After' } });
  addPlugin(pluginsDir, source);
  expect(title()).toBe('After');

  // When npm fails, the plugin that was there stays.
  makePackage('again', { vocator, dependencies: { nothing: 'file:./not-here.tgz' } });
  expect(() => addPlugin(pluginsDir, source)).toThrow('npm could not finish');
  expect(title()).toBe('After');
  expect(readdirSync(pluginsDir)).not.toContain('.previous');
});

/** The server part of a plugin that sends email with a file, so a test can see what it got. */
const providerPlugin = (id: string, env = `${id.toUpperCase()}_LOFT`, more = '') => `
  import { appendFileSync } from 'node:fs'
  export default ({ addMailProvider }) => {
    const provider = {
      title: 'Pigeon', titles: { nl: 'Duif' }, description: 'With a pigeon.',
      settings: {
        loft: { env: '${env}', title: 'Loft', pattern: /^[a-z]+$/ },
        key: { env: '${id.toUpperCase()}_KEY', title: 'Key', secret: true },
      },
      async send({ loft, key }, mail) {
        if (key === 'wrong') throw Object.assign(new Error(key), { problem: 'key' })
        appendFileSync('${join(dir, 'pigeon.txt')}', JSON.stringify({ loft, key, mail }))
      },
    }
    addMailProvider(provider)
    ${more}
  }`;

test('a plugin adds a service to send email with, which Vocator keeps like its own', async () => {
  const vocatorPart = { vocator: { id: 'pigeon', title: 'Pigeon' } };
  addPlugin(pluginsDir, makePackage('pigeon', vocatorPart, providerPlugin('pigeon')));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const read = async (one = send) => (await one('/auth/api/mail')).json();
  const ids = (await read()).kinds.map(({ id }: { id: string }) => id);
  expect(ids).toEqual(['smtp', 'ses', 'mailjet', 'plugin.pigeon']);

  const save = async (typed: object) => {
    const sender = { name: '', address: 'vocator@example.com' };
    const [now] = (await read()).services;
    const json = { kind: 'plugin.pigeon', name: '', typed, sender, version: now?.version };
    const path = `/auth/api/mail/services${now ? `/${now.id}` : ''}`;
    return (await send(path, { method: now ? 'PUT' : 'POST', json })).json();
  };
  expect(await save({ loft: 'roof', key: 'wrong' })).toMatchObject({ code: 'mail-key' });
  expect(await save({ loft: 'Roof 1', key: 'coo' })).toMatchObject({ code: 'check-setting:loft' });
  expect(await save({ loft: 'roof', key: 'coo coo' })).toMatchObject({ to: 'admin@example.com' });
  // Without a change it sends nothing. A second email would come behind the first in this file.
  expect(await save({ loft: 'roof', key: '' })).toEqual({});
  expect(await save({ loft: 'roof', key: 'coo coo' })).toEqual({});
  const { loft, key, mail } = JSON.parse(readFileSync(join(dir, 'pigeon.txt'), 'utf8'));
  expect({ loft, key, to: mail.to }).toEqual({
    loft: 'roof',
    key: 'coo coo',
    to: 'admin@example.com',
  });
  expect(mail.from).toEqual({ name: '', address: 'vocator@example.com' });
  expect(mail.attachments).toMatchObject([{ contentType: 'image/png', cid: 'header' }]);
  expect(mail.attachments[0].base64.length).toBeGreaterThan(100);
  const now = await read();
  expect(now.kinds[3]).toMatchObject({ titles: { nl: 'Duif' } });
  expect(now.services).toMatchObject([
    { kind: 'plugin.pigeon', gone: false, saved: { loft: 'roof' } },
  ]);
  const rows = await db.selectFrom('settings').selectAll().execute();
  expect(JSON.stringify([now, rows, warn.mock.calls])).not.toContain('coo coo');

  // Without the plugin there is no email, and the page says why.
  removePlugin(pluginsDir, 'pigeon');
  const next = await startVocator({ db, pluginsDir });
  onTestFinished(next.stop);
  expect(await read(await next.logInAsAdmin())).toMatchObject({
    services: [{ kind: 'plugin.pigeon', gone: true }],
  });
  expect((await (await next.visitor('/auth/api/session')).json()).canEmail).toBe(false);
  await db.deleteFrom('mailSenders').execute();
  await db.deleteFrom('mailServices').execute();
  await db.deleteFrom('settings').where('name', 'like', 'mail.%').execute();
});

test.each([
  ['dove', 'SMTP_URL', 'has to start with DOVE_', ''],
  // Called like a service of Vocator.
  ['ses', 'SES_REGION', 'SES_REGION is already the name', ''],
  ['owl', 'OWL_LOFT', 'one mail provider', 'addMailProvider(provider)'],
])('a plugin %s cannot take %s, or add two services', async (id, env, message, more) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const server = providerPlugin(id, env, more);
  addPlugin(pluginsDir, makePackage(id, { vocator: { id, title: 'Pigeon' } }, server));
  onTestFinished(() => removePlugin(pluginsDir, id));
  const get = await startApp();
  const plugins = await (await get('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({ id, error: expect.stringContaining(message) }),
  );
  const { kinds } = await (await get('/auth/api/mail')).json();
  expect(kinds.map(({ id }: { id: string }) => id)).toEqual(['smtp', 'ses', 'mailjet']);
});

test('a plugin adds parts to pages, such as a card and a column to contacts', async () => {
  const send = await startApp();
  const [plugin] = await (await send('/auth/api/plugins')).json();
  const words = { title: 'Greetings', titles: { nl: 'Groeten' }, permission: 'hello.greet' };
  expect(plugin.parts).toEqual([
    { place: 'contact.card', key: 'greet', ...words },
    { place: 'contacts.column', key: 'greetings', ...words },
    expect.objectContaining({ place: 'dashboard.part', key: 'latest' }),
    expect.objectContaining({ place: 'settings.page', key: 'settings' }),
    expect.objectContaining({ place: 'account.section', key: 'you' }),
    expect.objectContaining({ place: 'users.section', key: 'colleagues' }),
    expect.objectContaining({ place: 'email.section', key: 'email' }),
  ]);
  const json = { email: 'ada@example.com' };
  const { id } = await (await send('/auth/api/contacts', { json })).json();
  const greet = () => send(`/auth/api/plugins/hello/contacts/${id}/greet`, { method: 'POST' });
  const greeted = async () => {
    const answer = await send('/auth/api/plugins/hello/contacts', { json: { ids: [id] } });
    return answer.json();
  };
  await greet();
  expect(await (await greet()).json()).toEqual({ greetings: 2 });
  expect(await greeted()).toEqual({ [id]: 2 });

  // What the plugin has about a contact goes away with it.
  await send(`/auth/api/contacts/${id}`, { method: 'DELETE' });
  expect(await greeted()).toEqual({});
  expect((await greet()).status).toBe(404);
});

test('a plugin adds a rule for segments', async () => {
  const rules: PluginRules = new Map();
  const vocator = await startVocator({ db, pluginsDir, rules });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const add = async (email: string) =>
    (await (await send('/auth/api/contacts', { json: { email } })).json()).id;
  const [greeted] = [await add('greeted@example.com'), await add('quiet@example.com')];
  await send(`/auth/api/plugins/hello/contacts/${greeted}/greet`, { method: 'POST' });

  const { subjects } = await (await send('/auth/api/segments/about')).json();
  expect(subjects.find(({ on }: { on: string }) => on === 'hello:greetings')).toMatchObject({
    ...{ kind: 'number', title: 'Greetings', titles: { nl: 'Groeten' } },
    plugin: { title: 'Hello' },
  });
  const rule = { on: 'hello:greetings', is: 'more', value: 0 };
  const json = { name: 'Greeted', rules: { match: 'all', rules: [rule] } };
  const { id } = await (await send('/auth/api/segments', { json })).json();
  for await (const updated of updateAll(db, rules, 'UTC')) {
    expect(updated).not.toHaveProperty('problem');
  }
  const found = await send(`/auth/api/segments/${id}/people`, { json: {} });
  expect((await found.json()).people).toMatchObject([{ email: 'greeted@example.com' }]);
});

test('a plugin adds a rule that counts what people do', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const rules: PluginRules = new Map();
  const vocator = await startVocator({ db, pluginsDir, rules });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const add = async (email: string) =>
    (await (await send('/auth/api/contacts', { json: { email } })).json()).id;
  const [twice, once] = [await add('twice@example.com'), await add('once@example.com')];
  await add('never@example.com');
  for (const id of [twice, twice, once]) {
    await send(`/auth/api/plugins/hello/contacts/${id}/greet`, { method: 'POST' });
  }
  const { user } = await (await send('/auth/api/session')).json();

  const about = async (from = send) => {
    const { subjects } = await (await from('/auth/api/segments/about')).json();
    return subjects.find(({ on }: { on: string }) => on === 'hello:greeted');
  };
  const { details, ...subject } = await about();
  expect(subject).toMatchObject({ kind: 'event', titles: { nl: 'Is begroet' } });
  expect(details).toMatchObject([{ key: 'by', title: 'By', titles: { nl: 'Door' } }]);
  expect(details[0].options).toContainEqual({ value: user.id, label: user.name });

  const by = { by: { is: 'any', value: [user.id] } };
  const greeted = { on: 'hello:greeted', is: 'at-least', value: 2 };
  const save = (rule: object, from = send) =>
    from('/auth/api/segments', {
      json: { name: crypto.randomUUID(), rules: { match: 'all', rules: [rule] } },
    });
  const fits = async (rule: object) => {
    const answer = await save(rule);
    expect(answer.status).toBe(201);
    const { id } = await answer.json();
    for await (const updated of updateAll(db, rules, 'UTC', id)) {
      expect(updated).not.toHaveProperty('problem');
    }
    const found = await (await send(`/auth/api/segments/${id}/people`, { json: {} })).json();
    return found.people
      .map(({ email }: { email: string }) => email.split('@')[0])
      .filter((name: string) => ['twice', 'once', 'never'].includes(name))
      .toSorted();
  };
  expect(await fits(greeted)).toEqual(['twice']);
  expect(await fits({ ...greeted, value: 1, where: by })).toEqual(['once', 'twice']);
  expect(await fits({ ...greeted, when: { is: 'longer-ago', value: 3 } })).toEqual([]);
  expect(await fits({ on: 'hello:greeted', is: 'never' })).toEqual(['never']);
  // Nobody can choose what is not there.
  const other = { by: { is: 'any', value: [crypto.randomUUID()] } };
  expect((await save({ ...greeted, where: other })).status).toBe(400);

  const role = { 'segments.view': 'all', 'segments.edit': 'all', 'contacts.view': 'all' } as const;
  const noGreetings = await vocator.logInWithRole(role);
  expect(await about(noGreetings)).toMatchObject({ closed: true, details: [{ options: [] }] });
  expect((await save(greeted, noGreetings)).status).toBe(403);

  // A mistake in the plugin only empties what people can choose.
  const rule = rules.get('hello:greeted');
  if (rule && 'event' in rule) {
    rule.event.options = () => Promise.reject(new Error('Away'));
  }
  expect(await about()).toMatchObject({ details: [{ key: 'by', options: [] }] });
});

test('the code of a plugin has to fit the type of its rule', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const rules = [{ key: 'orders', title: 'Orders', type: 'number' }];
  const server = `export default ({ addContactEventRule }) => addContactEventRule('orders', {})`;
  addPlugin(
    pluginsDir,
    makePackage('orders', { vocator: { id: 'orders', title: 'Orders', rules } }, server),
  );
  onTestFinished(() => removePlugin(pluginsDir, 'orders'));
  const plugins = await (await (await startApp())('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({ id: 'orders', error: expect.stringContaining('type "event"') }),
  );
});

test.each([
  ['a key with a space', [{ key: 'my orders', title: 'Orders', type: 'number' }], 'cannot be'],
  [
    'the same key twice',
    Array(2).fill({ key: 'orders', title: 'Orders', type: 'number' }),
    'there twice',
  ],
  ['no title', [{ key: 'orders', type: 'number' }], 'no title'],
  ['a type that is not there', [{ key: 'orders', title: 'Orders', type: 'map' }], 'no type "map"'],
  ['a choice without options', [{ key: 'size', title: 'Size', type: 'choice' }], 'needs options'],
  [
    'details without an event',
    [{ key: 'size', title: 'Size', type: 'text', details: [{ key: 'by', title: 'By' }] }],
    'type is "event"',
  ],
  [
    'a detail without a title',
    [{ key: 'bought', title: 'Bought', type: 'event', details: [{ key: 'by' }] }],
    'no title',
  ],
  [
    'a permission that is not there',
    [{ key: 'bought', title: 'Bought', type: 'event', permission: 'see' }],
    'no permission "see"',
  ],
])('refuses a plugin with %s in its rules', (_, rules, message) => {
  const orders = makePackage('orders', { vocator: { id: 'orders', title: 'Orders', rules } });
  expect(() => addPlugin(pluginsDir, orders)).toThrow(message);
});

test('a field of a plugin is only added once, and stays when the plugin is gone', async () => {
  const add = (name: string) =>
    `export default ({ addContactField }) =>
      addContactField({ name: '${name}', title: 'Last order', type: 'date', searchable: true })`;
  const vocatorPart = { vocator: { id: 'web-shop', title: 'Webshop' } };
  addPlugin(pluginsDir, makePackage('web-shop', vocatorPart, add('web_shop_last_order')));
  onTestFinished(() => removePlugin(pluginsDir, 'web-shop'));
  const read = async (send: Awaited<ReturnType<typeof startApp>>) => {
    const { fields } = await (await send('/auth/api/contact-fields')).json();
    return fields.filter(({ pluginTitle }: { pluginTitle: string | null }) => pluginTitle);
  };
  const send = await startApp();
  const [field] = await read(send);
  expect(field).toMatchObject({ name: 'web_shop_last_order', pluginTitle: 'Webshop' });

  // What people change or delete is not undone at the next start.
  await send(`/auth/api/contact-fields/${field.id}`, { method: 'PATCH', json: { title: 'Order' } });
  expect(await read(await startApp())).toMatchObject([{ title: 'Order' }]);
  removePlugin(pluginsDir, 'web-shop');
  // Signing in again ended the first session.
  const later = await startApp();
  expect(await read(later)).toHaveLength(1);
  await later(`/auth/api/contact-fields/${field.id}`, { method: 'DELETE' });
  const erased = await later(`/auth/api/contact-fields/${field.id}/values`, { method: 'DELETE' });
  expect(erased.status).toBe(200);
  addPlugin(pluginsDir, makePackage('web-shop', vocatorPart, add('web_shop_last_order')));
  expect(await read(await startApp())).toEqual([]);
});

test('the name of a field shows which plugin added it', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => error.mockRestore());
  const server = `export default ({ addContactField }) =>
    addContactField({ name: 'country_code', title: 'Code', type: 'text' })`;
  addPlugin(pluginsDir, makePackage('atlas', { vocator: { id: 'atlas', title: 'Atlas' } }, server));
  onTestFinished(() => removePlugin(pluginsDir, 'atlas'));
  const plugins = await (await (await startApp())('/auth/api/plugins')).json();
  expect(plugins.find(({ id }: { id: string }) => id === 'atlas').error).toContain('"atlas_"');
});

test('a type of field of a plugin checks its values, and stays readable without the plugin', async () => {
  const fieldTypes = [{ key: 'stars', title: 'Stars', base: 'number' }];
  const source = makePackage(
    'rating',
    { vocator: { id: 'rating', title: 'Rating', fieldTypes } },
    `export default async ({ addContactField, checkFieldType }) => {
      checkFieldType('stars', (stars) => {
        if (stars > 5) throw new Error('Too many')
        return Math.round(stars)
      })
      const field = { type: 'number', fieldType: 'stars' }
      await addContactField({ ...field, name: 'rating_course', title: 'Course' })
    }`,
  );
  mkdirSync(join(source, 'dist/screen'), { recursive: true });
  writeFileSync(join(source, 'dist/screen/index.js'), '');
  addPlugin(pluginsDir, source);
  onTestFinished(() => {
    if (existsSync(join(pluginsDir, 'node_modules/rating'))) {
      removePlugin(pluginsDir, 'rating');
    }
  });

  const send = await startApp();
  const plugins = await (await send('/auth/api/plugins')).json();
  expect(plugins.find(({ id }: { id: string }) => id === 'rating')).toMatchObject({
    error: null,
    fieldTypes: [{ key: 'stars', base: 'number' }],
  });
  const field = { type: 'number', pluginType: 'rating:stars' };
  const make = (json: object) => send('/auth/api/contact-fields', { json: { ...field, ...json } });
  expect((await make({ name: 'teacher', title: 'Teacher' })).status).toBe(201);
  expect((await make({ name: 'secret', title: 'Secret', sensitive: true })).status).toBe(201);
  // The base has to be the one of the type, and the type has to be there.
  expect((await make({ name: 'wrong', title: 'Wrong', type: 'text' })).status).toBe(400);
  const unknown = await make({ name: 'wrong', title: 'Wrong', pluginType: 'rating:moons' });
  expect(await unknown.json()).toMatchObject({ code: 'no-field-type' });

  const save = (fields: object, one = send) =>
    one('/auth/api/contacts', { json: { externalId: crypto.randomUUID(), fields } });
  expect((await save({ teacher: 9 })).status).toBe(400);
  const { id } = await (await save({ teacher: 3.6, rating_course: 2 })).json();
  const read = async (one = send) => (await (await one(`/auth/api/contacts/${id}`)).json()).fields;
  expect(await read()).toEqual({ teacher: 4, rating_course: 2 });
  // The plugin never gets a sensitive value, so it cannot refuse one either.
  expect((await save({ secret: 9 })).status).toBe(201);

  removePlugin(pluginsDir, 'rating');
  const without = await startApp();
  expect(await read(without)).toEqual({ teacher: 4, rating_course: 2 });
  expect((await save({ teacher: 9 }, without)).status).toBe(201);
});

test.each([
  ['no title', { key: 'stars', base: 'number' }, 'has no title'],
  ['an unknown base', { key: 'stars', title: 'Stars', base: 'moon' }, 'There is no type "moon"'],
  ['no screen', { key: 'stars', title: 'Stars', base: 'number' }, 'needs screen.tsx'],
])('a type of field with %s is not installed', (_name, type, message) => {
  const vocator = { id: 'typo', title: 'Typo', fieldTypes: [type] };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

test('a plugin adds events to the timeline of a contact', async () => {
  const send = await startApp();
  const { id } = await (
    await send('/auth/api/contacts', { json: { email: 'timeline@example.com' } })
  ).json();
  const greet = `/auth/api/plugins/hello/contacts/${id}/greet`;
  expect((await send(greet, { method: 'POST' })).status).toBe(200);
  const { events } = await (await send(`/auth/api/contacts/${id}/events?only=plugins`)).json();
  expect(events).toMatchObject([{ kind: 'hello:greeted', userName: 'Admin', mayDelete: false }]);
  const plugins = await (await send('/auth/api/plugins')).json();
  expect(plugins.find((plugin: { id: string }) => plugin.id === 'hello')).toMatchObject({
    contactEvents: [{ key: 'greeted', title: 'Greeted' }],
  });
  await send(`/auth/api/contacts/${id}`, { method: 'DELETE' });
});

test('what a plugin has about two contacts comes together when someone merges them', async () => {
  const send = await startApp();
  const make = async (json: object) =>
    (await (await send('/auth/api/contacts', { json })).json()).id as string;
  const one = await make({ email: 'one@example.com' });
  const two = await make({ externalId: 'merge-2' });
  const greet = async (id: string) =>
    (await send(`/auth/api/plugins/hello/contacts/${id}/greet`, { method: 'POST' })).json();
  await greet(one);
  await greet(two);
  expect(await greet(two)).toEqual({ greetings: 2 });
  const merge = async () => {
    const seen = await Promise.all(
      [one, two].map(async (id) => (await send(`/auth/api/contacts/${id}`)).json()),
    );
    const contacts = seen.map(({ id, changedAt }) => ({ id, changedAt }));
    return send('/auth/api/contacts/merge', { json: { contacts } });
  };
  expect((await merge()).status).toBe(200);
  // Also with the old id.
  expect(await greet(two)).toEqual({ greetings: 4 });
  const { events } = await (await send(`/auth/api/contacts/${one}/events?only=plugins`)).json();
  expect(events).toHaveLength(4);
  await send(`/auth/api/contacts/${one}`, { method: 'DELETE' });
});

test('two contacts stay as they are when a plugin cannot move what it has', async () => {
  const server = `export default ({ whenContactsMerge }) =>
    whenContactsMerge(async () => { throw new Error('Not now') })`;
  const vocator = { id: 'merge-fails', title: 'Fails' };
  addPlugin(pluginsDir, makePackage('merge-fails', { vocator }, server));
  onTestFinished(() => removePlugin(pluginsDir, 'merge-fails'));
  const send = await startApp();
  const ids: string[] = [];
  for (const externalId of ['fails-1', 'fails-2']) {
    const answer = await send('/auth/api/contacts', { json: { externalId } });
    ids.push((await answer.json()).id);
  }
  const read = async (id: string) => (await send(`/auth/api/contacts/${id}`)).json();
  const contacts = (await Promise.all(ids.map(read))).map(({ id, changedAt }) => ({
    id,
    changedAt,
  }));
  const json = { contacts, main: { externalId: ids[0] } };
  expect((await send('/auth/api/contacts/merge', { json })).status).toBe(500);
  for (const id of ids) {
    expect(await read(id)).toMatchObject({ id });
    await send(`/auth/api/contacts/${id}`, { method: 'DELETE' });
  }
});

test('a plugin says what caused an event', async () => {
  const send = await startApp();
  const { id } = await (
    await send('/auth/api/contacts', { json: { email: 'why@example.com' } })
  ).json();
  const server = `export default ({ db, addContactEvent }) =>
    addContactEvent(db, { contactId: '${id}', kind: 'ordered', what: '7', why: 'Campaign Spring' })`;
  const contactEvents = [{ key: 'ordered', title: 'Ordered {what}' }];
  const vocator = { id: 'event-why', title: 'Why', contactEvents };
  addPlugin(pluginsDir, makePackage('event-why', { vocator }, server));
  onTestFinished(() => removePlugin(pluginsDir, 'event-why'));
  const again = await startApp();
  const { events } = await (await again(`/auth/api/contacts/${id}/events?only=plugins`)).json();
  expect(events).toMatchObject([
    { kind: 'event-why:ordered', details: { what: '7', why: 'Campaign Spring' } },
  ]);
  await again(`/auth/api/contacts/${id}`, { method: 'DELETE' });
});

test('a plugin can only add the contact events in its package.json', async () => {
  const contactId = crypto.randomUUID();
  const server = `export default ({ db, addContactEvent }) =>
    addContactEvent(db, { contactId: '${contactId}', kind: 'typo' })`;
  const contactEvents = [{ key: 'ordered', title: 'Ordered {what}' }];
  const vocator = { id: 'event-typo', title: 'Typo', contactEvents };
  addPlugin(pluginsDir, makePackage('event-typo', { vocator }, server));
  onTestFinished(() => removePlugin(pluginsDir, 'event-typo'));
  const send = await startApp();
  const plugins = await (await send('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({ id: 'event-typo', error: expect.stringContaining('"typo"') }),
  );
});

test.each([
  ['a wrong key', [{ key: '1', title: 'One' }], 'cannot be the key'],
  ['no title', [{ key: 'one' }], 'has no title'],
  ['the same key twice', [1, 2].map(() => ({ key: 'one', title: 'One' })), 'is there twice'],
])('a contact event with %s is not installed', (_name, contactEvents, message) => {
  const vocator = { id: 'typo', title: 'Typo', contactEvents };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

test('a plugin does something with many contacts at once', async () => {
  const send = await startApp();
  const ids: string[] = [];
  for (const externalId of ['many-1', 'many-2']) {
    const answer = await send('/auth/api/contacts', { json: { externalId } });
    ids.push((await answer.json()).id);
  }
  const start = (action: string) =>
    send('/auth/api/contacts/bulk', {
      json: { target: { ids }, change: { kind: 'plugin', action } },
    });
  expect(await (await start('hello:greet')).json()).toMatchObject({ changed: 2, ended: true });
  expect((await start('hello:unknown')).status).toBe(404);
  for (const id of ids) {
    const { events } = await (await send(`/auth/api/contacts/${id}/events?only=plugins`)).json();
    expect(events).toMatchObject([{ kind: 'hello:greeted', userName: 'Admin' }]);
    await send(`/auth/api/contacts/${id}`, { method: 'DELETE' });
  }
});

test('a plugin has to add the actions in its package.json', async () => {
  const contactActions = [{ key: 'gift', title: 'Give a gift card' }];
  const vocator = { id: 'no-gift', title: 'No gift', contactActions };
  addPlugin(pluginsDir, makePackage('no-gift', { vocator }, 'export default () => {}'));
  onTestFinished(() => removePlugin(pluginsDir, 'no-gift'));
  const send = await startApp();
  const plugins = await (await send('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({
      ...{ id: 'no-gift', error: expect.stringContaining('"Give a gift card"') },
    }),
  );
});

test.each([
  ['a wrong key', [{ key: '1', title: 'One' }], 'cannot be the key'],
  ['no title', [{ key: 'one' }], 'has no title'],
  ['the same key twice', [1, 2].map(() => ({ key: 'one', title: 'One' })), 'is there twice'],
  ['an unknown permission', [{ key: 'one', title: 'One', permission: 'x' }], 'no permission "x"'],
])('a contact action with %s is not installed', (_name, contactActions, message) => {
  const vocator = { id: 'typo', title: 'Typo', contactActions };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

test('a plugin has to say what happens with the kinds for the bin in its package.json', async () => {
  const permissions = [{ key: 'delete', title: 'Delete cards', description: 'Delete a card' }];
  const binKinds = [{ key: 'card', title: 'Gift card', permission: 'delete' }];
  const vocator = { id: 'no-bin', title: 'No bin', permissions, binKinds };
  addPlugin(pluginsDir, makePackage('no-bin', { vocator }, 'export default () => {}'));
  onTestFinished(() => removePlugin(pluginsDir, 'no-bin'));
  const send = await startApp();
  expect(await (await send('/auth/api/plugins')).json()).toContainEqual(
    expect.objectContaining({ id: 'no-bin', error: expect.stringContaining('card') }),
  );
});

const binCard = { key: 'card', title: 'Card', permission: 'delete' };
test.each([
  ['a wrong key', [{ ...binCard, key: '1' }], 'cannot be the key'],
  ['no title', [{ ...binCard, title: '' }], 'has no title'],
  ['the same key twice', [binCard, binCard], 'is there twice'],
  ['no permission', [{ ...binCard, permission: undefined }], 'needs a permission'],
])('a kind for the bin with %s is not installed', (_name, binKinds, message) => {
  const permissions = [{ key: 'delete', title: 'Delete cards', description: 'Delete a card' }];
  const vocator = { id: 'typo', title: 'Typo', permissions, binKinds };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

test('a plugin has to add the form actions in its package.json', async () => {
  const formActions = [{ key: 'gift', title: 'Send a gift card' }];
  const vocator = { id: 'no-card', title: 'No card', formActions };
  addPlugin(pluginsDir, makePackage('no-card', { vocator }, 'export default () => {}'));
  onTestFinished(() => removePlugin(pluginsDir, 'no-card'));
  const send = await startApp();
  const plugins = await (await send('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({
      ...{ id: 'no-card', error: expect.stringContaining('"Send a gift card"') },
    }),
  );
  expect(plugins.find(({ id }: { id: string }) => id === 'hello').formActions).toEqual([
    {
      ...{ key: 'greet', title: 'Say hello', titles: { nl: 'Hallo zeggen' }, needsContact: true },
      permission: 'hello.greet',
      fields: [
        {
          ...{ key: 'note', title: 'Note for your colleagues', required: false },
          titles: { nl: "Notitie voor je collega's" },
        },
      ],
    },
  ]);
});

test.each([
  ['a wrong key', [{ key: '1', title: 'One' }], 'cannot be the key'],
  ['no title', [{ key: 'one' }], 'has no title'],
  ['the same key twice', [1, 2].map(() => ({ key: 'one', title: 'One' })), 'is there twice'],
  ['an unknown permission', [{ key: 'one', title: 'One', permission: 'x' }], 'no permission "x"'],
  [
    'a field without a title',
    [{ key: 'one', title: 'One', fields: [{ key: 'a' }] }],
    'has no title',
  ],
])('a form action with %s is not installed', (_name, formActions, message) => {
  const vocator = { id: 'typo', title: 'Typo', formActions };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

test('a plugin makes a file of contacts, without sensitive fields', async () => {
  const send = await startApp();
  const json = { title: 'Diet', name: 'export_diet', type: 'text', sensitive: true };
  const field = await (await send('/auth/api/contact-fields', { json })).json();
  const details = { externalId: 'file-1', firstName: 'Anna', addTags: ['One', 'Two'] };
  const { id } = await (await send('/auth/api/contacts', { json: details })).json();
  const file = (...columns: string[]) =>
    send('/auth/api/contacts/export', {
      json: {
        ...{ target: { ids: [id] }, format: 'hello:json' },
        columns: columns.map((column) => ({ id: column, title: column })),
      },
    });
  const answer = await file('firstName', 'lastName', 'tags');
  expect(answer.headers.get('content-disposition')).toBe('attachment');
  expect(await answer.json()).toEqual([
    { firstName: 'Anna', lastName: null, tags: ['One', 'Two'] },
  ]);
  expect((await file('field:export_diet')).status).toBe(403);
  await send(`/auth/api/contacts/${id}`, { method: 'DELETE' });
  await send(`/auth/api/contact-fields/${field.id}`, { method: 'DELETE' });
});

test('a plugin has to add the export formats in its package.json', async () => {
  const exportFormats = [{ key: 'cards', title: 'Contact cards', extension: 'vcf' }];
  const vocator = { id: 'no-cards', title: 'No cards', exportFormats };
  addPlugin(pluginsDir, makePackage('no-cards', { vocator }, 'export default () => {}'));
  onTestFinished(() => removePlugin(pluginsDir, 'no-cards'));
  const send = await startApp();
  const plugins = await (await send('/auth/api/plugins')).json();
  expect(plugins).toContainEqual(
    expect.objectContaining({ id: 'no-cards', error: expect.stringContaining('"Contact cards"') }),
  );
});

const format = { key: 'one', title: 'One', extension: 'one' };
test.each([
  ['a wrong key', [{ ...format, key: '1' }], 'cannot be the key'],
  ['no title', [{ ...format, title: '' }], 'has no title'],
  ['the same key twice', [format, format], 'is there twice'],
  ['a wrong extension', [{ ...format, extension: '../x' }], 'needs an extension'],
  ['an unknown permission', [{ ...format, permission: 'x' }], 'no permission "x"'],
])('an export format with %s is not installed', (_name, exportFormats, message) => {
  const vocator = { id: 'typo', title: 'Typo', exportFormats };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

const event = {
  ...{ key: 'workshop', title: 'Event', titles: { nl: 'Evenement' } },
  fields: [{ name: 'title', title: 'Event title', sample: 'Wheel throwing' }],
};

test('a plugin only reaches another system at an address that is allowed', async () => {
  const system = createServer((request, response) =>
    response.end(`${request.method} ${request.url}`),
  );
  await new Promise<void>((resolve) => system.listen(0, '127.0.0.1', resolve));
  const own = `127.0.0.1:${(system.address() as AddressInfo).port}`;
  const server = `export default ({ router, allow, callSystem }) => {
    router.post('/call', allow('signed-in'), async (request, response) => {
      response.json(await callSystem(request.body).catch(({ message }) => ({ message })))
    })
  }`;
  addPlugin(
    pluginsDir,
    makePackage('caller', { vocator: { id: 'caller', title: 'Caller' } }, server),
  );
  const vocator = await startVocator({ db, pluginsDir, env: { ALLOWED_HOSTS: own } });
  onTestFinished(() => {
    removePlugin(pluginsDir, 'caller');
    vocator.stop();
    system.close();
  });
  const admin = await vocator.logInAsAdmin();
  const call = async (address: string) =>
    (await admin('/auth/api/plugins/caller/call', { json: { address, method: 'PUT' } })).json();
  expect(await call(`http://${own}/a`)).toEqual({ status: 200, content: 'PUT /a' });
  expect(await call('https://example.com/a')).toEqual({
    message: 'example.com is not one of the allowed hosts.',
  });
});

test('a plugin sends emails, fills in its own fields, and can hold an email back', async () => {
  const server = `export default ({ router, allow, db, sendEmail, holdBackEmails, whenEmailSent, whenEmailClicked, addMergeValues }) => {
    const told = []
    const clicks = []
    addMergeValues('workshop', () => ({ title: 'Throwing <clay>' }))
    holdBackEmails(async (_db, { contactId }) => {
      const { lastName } = await db.selectFrom('contacts').select('lastName').where('id', '=', contactId).executeTakeFirst()
      return lastName === 'Away' ? { text: 'Is on holiday', texts: { nl: 'Is op vakantie' } } : undefined
    })
    whenEmailSent(async (email) => void told.push(email))
    whenEmailClicked(async (click) => void clicks.push(click))
    router.get('/clicks', allow('signed-in'), async (_request, response) => response.json(clicks))
    router.post('/send', allow('signed-in'), async (request, response) => {
      response.json({ ...(await sendEmail(request.body)), told })
    })
  }`;
  const manifest = { vocator: { id: 'lessons', title: 'Lessons', mergeSources: [event] } };
  addPlugin(pluginsDir, makePackage('lessons', manifest, server));
  onTestFinished(() => removePlugin(pluginsDir, 'lessons'));
  const mails: { to: string; subject: string; html: string }[] = [];
  const vocator = await startVocator({
    ...{ db, pluginsDir, clickPatience: 100 },
    // Signing in again sends one too.
    sendMail: async (mail) => mail.to !== 'admin@example.com' && mails.push(mail),
  });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const read = async (path: string, init?: Parameters<typeof send>[1]) => {
    const response = await send(`/auth/api${path}`, init);
    expect(response.ok, await response.clone().text()).toBe(true);
    return response.json();
  };

  const { id: emailId } = await read('/emails', { json: { name: 'Reminder' } });
  const { draft, revision } = await read(`/emails/${emailId}`);
  const text = [{ type: 'field', field: 'workshop:title', fallback: '' }];
  const link = 'https://example.com/{{workshop:title}}';
  const blocks = [
    { id: 'a', type: 'heading', text },
    { id: 'b', type: 'button', text, link },
  ];
  const content = { ...draft, subject: text, blocks };
  const to = 'b'.repeat(32);
  const json = { name: 'Reminder', content, from: [revision], to };
  await read(`/emails/${emailId}`, { method: 'PUT', json });
  const seen = ['no-default:workshop:title'];
  await read(`/emails/${emailId}/publish`, { json: { revision: to, seen } });

  const person = async (email: string, lastName: string) =>
    (await read('/contacts', { json: { email, lastName } })).id;
  const contactId = await person('course@example.com', 'Here');
  const order = { contactId, emailId, why: 'Course 12', once: 'course-12' };
  const sent = await read('/plugins/lessons/send', { json: order });
  expect(sent).toMatchObject({ status: 'sent' });
  expect(sent.told).toEqual([
    {
      ...{ id: sent.id, contactId, emailId, name: 'Reminder', version: 1, kind: 'marketing' },
      source: 'plugin:lessons',
    },
  ]);
  expect((await read('/plugins/lessons/send', { json: order })).id).toBe(sent.id);
  expect(mails).toHaveLength(1);
  expect(sure(mails[0]).subject).toBe('Throwing <clay>');
  expect(sure(mails[0]).html).toContain('Throwing &#60;clay&#62;');
  const first = async (id: string) => (await read(`/contacts/${id}/events?only=emails`)).events[0];
  expect(await first(contactId)).toMatchObject({
    ...{ kind: 'email.sent', details: { plugin: 'Lessons', why: 'Course 12' } },
  });

  const [followed] = sure(sure(mails[0]).html.match(/http[^"]+\/r\/[^"]+/));
  const clicked = await fetch(followed.replaceAll('&#61;', '='), {
    ...{ redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 Safari/605' } },
  });
  expect(clicked.headers.get('Location')).toMatch(/^https:\/\/example\.com\/Throwing/);
  await expect
    .poll(() => read('/plugins/lessons/clicks'))
    .toEqual([
      {
        ...{ id: sent.id, contactId, emailId, name: 'Reminder', version: 1 },
        ...{ link, at: expect.any(String) },
      },
    ]);

  const away = await person('away@example.com', 'Away');
  const held = await read('/plugins/lessons/send', { json: { contactId: away, emailId } });
  expect(held.status).toBe('held');
  expect(mails).toHaveLength(1);
  expect(await first(away)).toMatchObject({
    kind: 'email.held',
    details: {
      plugin: 'Lessons',
      held: { text: 'Is on holiday', texts: { nl: 'Is op vakantie' } },
    },
  });
}, 30_000);

test('a mail service of a plugin tells what came back, and another plugin hears it', async () => {
  const provider = `export default ({ addMailProvider, whenEmailBounced, router, allow }) => {
    const bounces = []
    addMailProvider({
      ...{ title: 'Stork', description: 'By air' },
      settings: { key: { env: 'STORK_KEY', title: 'Key', secret: true } },
      send: async () => ({ id: 'feather' }),
      reports: {
        steps: ['Feed it'],
        async read({ key }, { headers, body }) {
          if (headers['x-key'] !== key) throw new Error('Not of the stork')
          return JSON.parse(body)
        },
      },
    })
    whenEmailBounced(async (bounce) => void bounces.push(bounce))
    router.get('/bounces', allow('signed-in'), (_request, response) => void response.json(bounces))
  }`;
  addPlugin(
    pluginsDir,
    makePackage('stork', { vocator: { id: 'stork', title: 'Stork' } }, provider),
  );
  onTestFinished(() => removePlugin(pluginsDir, 'stork'));
  const env = { STORK_KEY: 'grain', MAIL_FROM: 'news@example.com' };
  const vocator = await startVocator({ ...{ db, pluginsDir, env, clickPatience: 100 } });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const read = async (path: string, json?: object) => {
    const response = await send(`/auth/api${path}`, json && { json });
    expect(response.ok, await response.clone().text()).toBe(true);
    return response.json();
  };
  const { services } = await read('/mail');
  const { reports } = services.find(({ inEnv }: { inEnv: boolean }) => inEnv);
  expect(reports).toMatchObject({ steps: ['Feed it'], canTurnOn: false });

  const { id: emailId } = await read('/emails', { name: 'Coo', kind: 'service' });
  const { draft, revision } = await read(`/emails/${emailId}`);
  const text = [{ type: 'text', text: 'Coo' }];
  const content = { ...draft, subject: text, blocks: [{ id: 'a', type: 'heading', text }] };
  const to = 'c'.repeat(32);
  const json = { name: 'Coo', content, from: [revision], to };
  await send(`/auth/api/emails/${emailId}`, { method: 'PUT', json });
  await read(`/emails/${emailId}/publish`, { revision: to, note: '' });
  const { id: contactId } = await read('/contacts', { email: 'roof@example.com' });
  const sent = await read(`/contacts/${contactId}/emails`, {
    email: emailId,
    once: 'd'.repeat(32),
  });

  const bounce = { reason: 'no-mailbox', permanent: true, answer: 'No roof' };
  const report = (key: string) =>
    fetch(reports.address, {
      ...{ method: 'POST', headers: { 'x-key': key } },
      body: JSON.stringify([{ id: 'feather', kind: 'bounced', ...bounce }]),
    });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect((await report('stone')).status).toBe(400);
  expect(await read('/plugins/stork/bounces')).toEqual([]);
  expect((await report('grain')).status).toBe(200);
  expect(await read('/plugins/stork/bounces')).toEqual([
    { id: sent.id, contactId, emailId, name: 'Coo', version: 1, bounce },
  ]);
  expect(await read(`/contacts/${contactId}`)).toMatchObject({ bouncedReason: 'no-mailbox' });
}, 30_000);

test('a plugin adds a source of merge tags, and an email can keep it without the plugin', async () => {
  addPlugin(
    pluginsDir,
    makePackage('events', { vocator: { id: 'events', title: 'Events', mergeSources: [event] } }),
  );
  onTestFinished(() => {
    if (existsSync(join(pluginsDir, 'node_modules/events'))) {
      removePlugin(pluginsDir, 'events');
    }
  });
  const send = await startApp();
  const sources = await (await send('/auth/api/merge-sources')).json();
  expect(sources.find(({ id }: { id: string }) => id === 'workshop')).toEqual({
    ...{ id: 'workshop', title: 'Event', titles: { nl: 'Evenement' } },
    fields: [{ id: 'workshop:title', title: 'Event title', titles: {} }],
  });

  const { id } = await (await send('/auth/api/emails', { json: { name: 'Invitation' } })).json();
  const email = async (one = send) => (await one(`/auth/api/emails/${id}`)).json();
  const { draft, revision } = await email();
  const text = [{ type: 'field', field: 'workshop:title', fallback: '' }];
  const content = { ...draft, subject: text, blocks: [{ id: 'a', type: 'heading', text }] };
  const json = { name: 'Invitation', content, from: [revision], to: 'a'.repeat(32) };
  expect(await (await send(`/auth/api/emails/${id}`, { method: 'PUT', json })).json()).toEqual({
    problems: [],
  });
  const page = await send(`/auth/api/emails/${id}/preview?person=sample`);
  expect(await page.text()).toContain('Wheel throwing');

  removePlugin(pluginsDir, 'events');
  // People then read the words for an empty field.
  expect((await email(await startApp())).problems).toEqual([]);
});

test.each([
  ['the key of Vocator', { ...event, key: 'contact' }, 'There is already a source'],
  ['a key of another plugin', { ...event, key: 'greeting' }, 'already has the source'],
  ['a wrong key', { ...event, key: 'My event' }, 'cannot be the key'],
  ['no fields', { ...event, fields: [] }, 'has no fields'],
  ['a wrong answer about pages', { ...event, pages: 'yes' }, 'has to be true or false'],
  ['a wrong field', { ...event, fields: [{ name: 'a.value', title: 'A' }] }, 'cannot be the name'],
])('a source of merge tags with %s is not installed', (_name, source, message) => {
  const vocator = { id: 'typo', title: 'Typo', mergeSources: [source] };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow(message);
});

test('a landing page only gets the merge tags of a plugin that says so', async () => {
  const open = { ...event, key: 'open', pages: true };
  const vocator = { id: 'both', title: 'Both', mergeSources: [event, open] };
  addPlugin(pluginsDir, makePackage('both', { vocator }));
  onTestFinished(() => removePlugin(pluginsDir, 'both'));
  const send = await startApp();
  const sources = await (await send('/auth/api/merge-sources?for=page')).json();
  const ids = sources.map(({ id }: { id: string }) => id);
  expect(ids).toEqual(expect.arrayContaining(['contact', 'open']));
  expect(ids).not.toContain('workshop');
});

test('a plugin adds a source to import contacts from', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const json = { source: 'hello:people' };
  const mayEdit = { 'contacts.view': 'all', 'contacts.edit': 'all' } as const;
  const other = await vocator.logInWithRole(mayEdit);
  expect((await other('/auth/api/imports/source', { json })).status).toBe(403);

  const send = await vocator.logInWithRole({ ...mayEdit, 'hello.greet': 'all' });
  const { id } = await (await send('/auth/api/imports/source', { json })).json();
  expect(await (await send(`/auth/api/imports/${id}`)).json()).toMatchObject({
    ...{ name: 'Example people', status: 'ready', columns: 3 },
    sample: [
      ['Email', 'First name', 'City'],
      ['ada@example.com', 'Ada', 'London'],
      ['grace@example.com', 'Grace', ''],
    ],
  });
});

test.each([
  ['a wrong key', { key: 'My people', title: 'People' }],
  ['no title', { key: 'people' }],
])('an import source with %s is not installed', (_name, source) => {
  const vocator = { id: 'typo', title: 'Typo', importSources: [source] };
  expect(() => addPlugin(pluginsDir, makePackage('typo', { vocator }))).toThrow('Not installed');
});

test('a plugin adds a part to the dashboard and something that needs attention', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  await db.deleteFrom('helloGreetings' as never).execute();
  const admin = await vocator.logInAsAdmin();
  const count = async (send: typeof vocator.visitor, id: string) => {
    const path = `/auth/api/dashboard/parts/${encodeURIComponent(id)}/count`;
    const response = await send(path, { json: { force: true } });
    return { status: response.status, ...(await response.json()) };
  };
  const { columns } = await (await admin('/auth/api/dashboard')).json();
  expect(columns).toEqual([
    ['attention', 'campaigns', 'imports', 'activity'],
    ['segments', 'views', 'form-entries', 'hello:latest'],
  ]);
  expect((await count(admin, 'hello:latest')).data).toEqual([]);
  const greeter = await vocator.logInWithRole({ 'hello.greet': 'all', 'hello.view': 'own' });
  const { rows } = (await count(greeter, 'attention')).data;
  expect(rows).toMatchObject([{ text: 'Nobody is greeted yet', to: '/plugins/hello' }]);

  await admin('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } });
  await greeter('/auth/api/plugins/hello/greetings', { json: { name: 'Bob' } });
  const names = async (send: typeof vocator.visitor) =>
    (await count(send, 'hello:latest')).data.map(({ name }: { name: string }) => name);
  expect(await names(admin)).toEqual(['Bob', 'Ada']);
  // Someone who only sees their own greetings has numbers of their own.
  expect(await names(greeter)).toEqual(['Bob']);
  expect((await count(greeter, 'attention')).data.rows).toEqual([]);
  expect((await count(await vocator.logInWithRole({}), 'hello:latest')).status).toBe(403);
});

test('a plugin adds lines to what is planned for a contact', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const server = `export default ({ addPlanned }) => {
    const line = {
      icon: 'calendar', title: 'Pottery class', detail: 'Class', action: 'Go to class',
      to: '/plugins/planner',
    };
    const soon = (days) => new Date(Date.now() + days * 86_400_000);
    addPlanned('class', {
      permission: 'planner.view',
      load: async ({ db, contactId, reach }) => {
        await db.selectFrom('contacts').select('id').where(reach('planner.view', 'ownerId')).execute();
        return [
          { ...line, title: 'Someday' },
          { ...line, title: 'Later', at: soon(9) },
          { ...line, titles: { nl: 'Les pottenbakken' }, at: soon(2), choices: ['cancel'], item: '7' },
          { ...line, title: contactId, at: soon(1), paused: true },
        ];
      },
    });
    addPlanned('forgot', { permission: 'planner.view', load: async () => [{ ...line, title: 'All' }] });
    addPlanned('broken', { load: async () => { throw new Error('broken') } });
    addPlanned('unknown', { load: async () => [{ ...line, choices: ['gone'] }] });
    addPlanned('elsewhere', { load: async () => [{ ...line, to: 'https://example.com' }] });
  };`;
  const permissions = [{ key: 'view', description: 'See classes.', owned: true }];
  const parts = [{ place: 'planned.action', key: 'cancel', title: 'Cancel class' }];
  const planner = { id: 'planner', title: 'Planner', permissions, parts };
  const source = makePackage('planner', { vocator: planner }, server);
  mkdirSync(join(source, 'dist/screen'), { recursive: true });
  writeFileSync(join(source, 'dist/screen/index.js'), 'export default () => null;');
  addPlugin(pluginsDir, source);
  onTestFinished(() => removePlugin(pluginsDir, 'planner'));
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const admin = await vocator.logInAsAdmin();
  const { id } = await (
    await admin('/auth/api/contacts', { json: { email: 'planned@example.com' } })
  ).json();
  const planned = async (send: typeof vocator.visitor) =>
    (await send(`/auth/api/contacts/${id}/planned`)).json();
  const titles = async (send: typeof vocator.visitor) =>
    (await planned(send)).map(({ title }: { title: string }) => title);

  const [first] = await planned(admin);
  expect(first).toMatchObject({
    ...{ type: 'plugin', title: 'Pottery class', titles: { nl: 'Les pottenbakken' } },
    ...{ state: 'planned', at: expect.any(String), to: '/plugins/planner' },
    ...{ choices: ['planner:cancel'], item: '7' },
  });
  // What is broken, has a choice that is not there, or leads to another website, is left out. Without a time it comes last.
  const own = ['Pottery class', 'Later'];
  expect((await titles(admin)).slice(0, 2)).toEqual(own);
  expect((await titles(admin)).toSorted()).toEqual([...own, 'Someday', id, 'All'].toSorted());
  expect(await planned(admin)).toContainEqual(
    expect.objectContaining({ title: id, state: 'paused', at: null }),
  );
  // Someone with a limited role never gets lines that could be of others.
  const limited = { 'contacts.view': 'all', 'planner.view': 'own' } as const;
  expect(await titles(await vocator.logInWithRole(limited))).not.toContain('All');
  expect(await titles(await vocator.logInWithRole(limited))).toContain('Later');
  expect(await titles(await vocator.logInWithRole({ 'contacts.view': 'all' }))).toEqual([]);
  expect(error).toHaveBeenCalled();
});

test('a plugin adds a step to the setup and a line to the server check', async () => {
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  await db.deleteFrom('helloGreetings' as never).execute();
  await db.updateTable('setup').set({ finishedAt: new Date() }).execute();
  const admin = await vocator.logInAsAdmin();
  await admin('/auth/api/setup/open', { json: {} });
  const steps = async () => (await (await admin('/auth/api/session')).json()).setup;
  const added = async () => (await (await admin('/auth/api/setup/check')).json()).added;

  const words = { title: 'First greeting', titles: { nl: 'Eerste begroeting' } };
  const step = { key: 'hello:first', ...words, optional: true, skipped: false };
  // After those of Vocator, and before the server check.
  expect((await steps()).slice(-2)).toEqual([
    { ...step, done: false },
    expect.objectContaining({ key: 'server' }),
  ]);
  expect(await added()).toMatchObject([{ id: 'hello:greetings', fine: false }]);
  await admin('/auth/api/setup/skip', { json: { step: 'hello:first' } });
  expect(await steps()).toContainEqual({ ...step, done: false, skipped: true });

  await admin('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } });
  expect(await steps()).toContainEqual({ ...step, done: true });
  expect(await added()).toMatchObject([{ id: 'hello:greetings', fine: true }]);
});

test('a mistake in the step of a plugin does not keep anyone from the setup', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const server = `export default ({ addSetupStep, addServerCheck }) => {
    addSetupStep('connect', { done() { throw new Error('broken'); } });
    addServerCheck('connect', async () => { throw new Error('broken'); });
  };`;
  const setupSteps = [{ key: 'connect', title: 'Connect' }];
  const vocator = { id: 'broken', title: 'Broken', setupSteps };
  const source = makePackage('broken', { vocator }, server);
  mkdirSync(join(source, 'dist/screen'), { recursive: true });
  writeFileSync(join(source, 'dist/screen/index.js'), 'export default () => null;');
  addPlugin(pluginsDir, source);
  onTestFinished(() => removePlugin(pluginsDir, 'broken'));
  const send = await startApp();
  await send('/auth/api/setup/open', { json: {} });
  const { setup } = await (await send('/auth/api/session')).json();
  expect(setup).toContainEqual(expect.objectContaining({ key: 'broken:connect', done: false }));
  expect((await send('/auth/api/setup/check')).status).toBe(200);
  expect(error).toHaveBeenCalled();
});

test('a plugin adds visits, hears about all of them, and says who a visitor is', async () => {
  const server = `export default ({ router, allow, whenContactVisits, addVisit, recognizeVisitor }) => {
    const heard = []
    whenContactVisits(async () => { throw new Error('This changes nothing') })
    whenContactVisits(async (visit) => void heard.push(visit))
    router.get('/heard', allow('signed-in'), async (_request, response) => response.json(heard))
    router.post('/visit', allow('signed-in'), async ({ body }, response) => {
      response.json({ added: await addVisit({ ...body, ...(body.at && { at: new Date(body.at) }) }) })
    })
    router.post('/recognize', allow('signed-in'), async ({ body }, response) => {
      response.json({ found: await recognizeVisitor(body) })
    })
  }`;
  addPlugin(pluginsDir, makePackage('app', { vocator: { id: 'app', title: 'Our app' } }, server));
  onTestFinished(() => removePlugin(pluginsDir, 'app'));
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => quiet.mockRestore());
  const vocator = await startVocator({ db, pluginsDir });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const call = async (path: string, json?: object, status = 200) => {
    const response = await send(`/auth/api${path}`, json && { json });
    expect([response.status, await response.clone().text()]).toEqual([status, expect.anything()]);
    return response.json();
  };
  const { id: contactId } = await call('/contacts', { email: 'app@example.com' }, 201);
  const visit = { contactId, website: 'app.example.com' };
  const page = { address: '/lessons?token=secret', title: ' Lessons ' };
  expect(await call('/plugins/app/visit', { ...visit, page })).toEqual({ added: false });

  const setting = { on: 'on', websites: 'example.com', mode: 'follow' };
  const json = Object.fromEntries(
    Object.entries(setting).map(([key, value]) => [key, { value, version: 0 }]),
  );
  expect((await send('/auth/api/tracking', { method: 'PUT', json })).ok).toBe(true);
  onTestFinished(async () => {
    await db.deleteFrom('settings').where('name', 'like', 'tracking.%').execute();
  });
  const early = '2026-01-14T09:30:00.000Z';
  const event = { name: 'Finished a lesson', details: { lesson: '4' } };
  expect(await call('/plugins/app/visit', { ...visit, page })).toEqual({ added: true });
  await call('/plugins/app/visit', { ...visit, event });
  await call('/plugins/app/visit', { ...visit, event, at: early });
  const timeline = async () =>
    (await call(`/contacts/${contactId}/events?only=visits`)).events.map(
      ({
        kind,
        at,
        details,
        visit: shown,
      }: {
        kind: string;
        at: string;
        details: { plugin?: string };
        visit?: { pages: unknown[]; events: unknown[] };
      }) => ({
        ...{ kind, plugin: details.plugin, isEarly: at === early },
        ...{ pages: shown?.pages.length, events: shown?.events.length },
      }),
    );
  const visited = { kind: 'visitor.visited', plugin: 'Our app' };
  expect(await timeline()).toEqual([
    { ...visited, isEarly: false, pages: 1, events: 1 },
    { ...visited, isEarly: true, pages: 0, events: 1 },
  ]);
  await expect
    .poll(() => call('/plugins/app/heard'))
    .toEqual([
      {
        ...{ ...visit, at: expect.any(String), plugin: 'app' },
        page: { address: '/lessons', title: 'Lessons', utm: {} },
      },
      {
        ...{ ...visit, at: expect.any(String), plugin: 'app' },
        event: { kind: 'event', address: '/', ...event },
      },
      { ...visit, at: early, plugin: 'app', event: { kind: 'event', address: '/', ...event } },
    ]);

  // What the script sends comes there in the same way.
  const visitor = 'c'.repeat(32);
  const view = { type: 'view', address: '/pots', title: 'Pots', visitor };
  await fetch(`${vocator.publicUrl}/vo.js`, {
    ...{ method: 'POST', body: JSON.stringify(view) },
    headers: { Origin: 'https://www.example.com', 'User-Agent': 'Mozilla/5.0 Chrome/143.0.0.0' },
  });
  await expect.poll(async () => (await call('/plugins/app/heard')).length).toBe(4);
  expect((await call('/plugins/app/heard'))[3]).toMatchObject({
    ...{ website: 'example.com', page: { address: '/pots', title: 'Pots' } },
  });
  const known = { visitor, contactId, website: 'example.com' };
  expect(await call('/plugins/app/recognize', known)).toEqual({ found: true });
  expect((await timeline())[0]).toMatchObject({ kind: 'visitor.recognized', plugin: 'Our app' });
  expect(await timeline()).toHaveLength(4);
}, 30_000);
