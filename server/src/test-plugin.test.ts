import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import { sql } from 'kysely';
import ts from 'typescript';
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { FieldType } from './field-types.ts';
import { formAfter, formTexts } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import { addPlugin, partPlaces } from './plugins.ts';
import type { PluginRules } from './rule-query.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  setTestMode,
  startVocator,
  testSecret,
  type Send,
} from './testing.ts';

/**
 * The test plugin in `examples/test-plugin` uses everything that a plugin can add. The first tests
 * fail when Vocator can do something for plugins that is not in it yet. The others try each part.
 */
const root = resolve(import.meta.dirname, '../..');
const source = join(root, 'examples/test-plugin');
const dir = mkdtempSync(join(tmpdir(), 'vocator-test-plugin-'));
const pluginsDir = join(dir, 'plugins');
const rules: PluginRules = new Map();
const { db, drop } = await createTestDatabase();
const system = createServer((request, response) => response.end(request.method));
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  const build = spawnSync('pnpm', ['build'], { cwd: source, encoding: 'utf8' });
  expect(build.status, build.stdout + build.stderr).toBe(0);
  addPlugin(pluginsDir, `./${relative('.', source)}`);
  await new Promise<void>((done) => {
    system.listen(0, '127.0.0.1', done);
  });
  vocator = await startVocator({
    ...{ db, pluginsDir, rules, clickPatience: 100 },
    env: {
      ...{ TEST_PLUGIN_BOX: 'attic', TEST_PLUGIN_KEY: 'open', MAIL_FROM: 'news@example.com' },
      ALLOWED_HOSTS: hostOfSystem(),
    },
  });
  admin = await vocator.logInAsAdmin();
}, 120_000);

afterAll(async () => {
  vocator.stop();
  system.close();
  await drop();
  rmSync(dir, { recursive: true });
});

const hostOfSystem = () => `127.0.0.1:${(system.address() as AddressInfo).port}`;

async function read(path: string, init?: Parameters<Send>[1], send = admin): Promise<Json> {
  const response = await send(`/auth/api${path}`, init);
  const text = await response.text();
  expect(response.ok, `${path}: ${response.status} ${text}`).toBe(true);
  return text ? JSON.parse(text) : undefined;
}
const own = (path: string, json?: object, method = json ? 'POST' : 'GET') =>
  read(`/plugins/test-plugin${path}`, { method, ...(json && { json }) });
const makeContact = async (details: object): Promise<string> =>
  (await read('/contacts', { json: details })).id;
const revision = () => crypto.randomUUID().replaceAll('-', '');
const hooks = async (contactId: string) => {
  const rows = await db
    .selectFrom('testPluginLog' as never)
    .select(['hook', 'detail'] as never)
    .where('contactId' as never, '=', contactId as never)
    .execute();
  return (rows as { hook: string; detail: string }[]).map(({ hook, detail }) => [hook, detail]);
};
const eventsOf = async (contactId: string): Promise<Json[]> =>
  (await read(`/contacts/${contactId}/events`)).events;

/** The names in an interface, also those in the objects in it: `blocks.websites.data`. */
function namesIn(file: string, name: string) {
  const code = ts.createSourceFile(
    file,
    readFileSync(join(root, file), 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const found = code.statements.find(
    (statement) => ts.isInterfaceDeclaration(statement) && statement.name.text === name,
  );
  const names: string[] = [];
  const walk = (node: ts.Node, before: string) => {
    const isMember = ts.isPropertySignature(node) || ts.isMethodSignature(node);
    const path = isMember ? `${before}${node.name.getText(code)}` : before;
    if (isMember) {
      names.push(path);
    }
    // What a function gets is not something that a plugin gives.
    if (ts.isMethodSignature(node) || ts.isFunctionTypeNode(node)) {
      return;
    }
    ts.forEachChild(node, (child) => walk(child, isMember ? `${path}.` : before));
  };
  walk(sure(found), '');
  return names;
}

const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).vocator as Json;
const code = readdirSync(join(source, 'src'))
  .map((file) => readFileSync(join(source, 'src', file), 'utf8'))
  .join('\n');
const isUsed = (name: string) => new RegExp(`\\b${name}\\b`).test(code);

test('the test plugin starts, with everything in its package.json', async () => {
  const [plugin] = await read('/plugins');
  expect(plugin).toMatchObject({ id: 'test-plugin', error: null });
});

test('it uses every key that the package.json of a plugin can have', () => {
  const has = (value: Json, [key, ...rest]: string[]): boolean => {
    if (Array.isArray(value)) {
      return value.some((one) => has(one, [sure(key), ...rest]));
    }
    const inside = value?.[sure(key)];
    return inside !== undefined && (!rest.length || has(inside, rest));
  };
  const names = namesIn('server/src/plugins.ts', 'Manifest');
  expect(names).toContain('blocks.websites.data');
  expect(names.filter((name) => !has(manifest, name.split('.')))).toEqual([]);
  // And every place and type that there is.
  const places = manifest.parts.map(({ place }: Json) => place);
  expect(partPlaces.filter((place) => !places.includes(place))).toEqual([]);
});

test('it uses every function that Vocator gives to a plugin', () => {
  const names = namesIn('plugin-kit/src/server.ts', 'PluginContext');
  expect(names).toContain('addSpamCheck');
  expect(names.filter((name) => !isUsed(name))).toEqual([]);
});

test.each([
  ['server', 'ActivityEntry'],
  ['server', 'NewContactEvent'],
  ['server', 'ScoreChange'],
  ['server', 'ContactEventRule'],
  ['server', 'MailSetting'],
  ['server', 'MailReports', 'steps', 'stepsIn'],
  ['server', 'MailProvider'],
  ['server', 'EmailBlock'],
  ['server', 'PageBlock'],
  ['server', 'DrawTools'],
  ['server', 'EmailWarning'],
  ['server', 'FormQuestion'],
  ['server', 'FormTools'],
  ['server', 'CampaignStep'],
  ['server', 'CampaignStepTest'],
  ['server', 'CampaignStart'],
  ['server', 'EmailPattern'],
  ['server', 'NewContactField'],
  ['server', 'Comparison'],
  ['server', 'DashboardSource'],
  ['server', 'AttentionRow'],
  ['server', 'PlannedLine'],
  ['server', 'PlannedSource'],
  ['server', 'CategoryKind'],
  ['server', 'CategoryItem'],
  ['server', 'SearchGroup'],
  ['server', 'SearchResult'],
  ['server', 'ApiRequest'],
  ['server', 'BinKind'],
  ['server', 'NewBinItem'],
  ['server', 'SetupStep'],
  ['server', 'ServerCheckLine'],
  ['server', 'FixedLink'],
  ['server', 'ContactVisit'],
  ['server', 'NewContactVisit'],
  ['screen', 'CategoryFieldProps'],
  ['screen', 'CategoryFilter'],
  ['screen', 'EmailBlockScreen'],
  ['screen', 'FormQuestionScreen'],
  ['screen', 'CampaignStepScreen'],
  ['screen', 'FieldInputProps', 'name', 'label', 'hint', 'error', 'required'],
])('it uses all of %s: %s', (file, name, ...without) => {
  const names = namesIn(`plugin-kit/src/${file}.ts`, name).map((path) => path.split('.').at(-1));
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((name) => !without.includes(sure(name)) && !isUsed(sure(name)))).toEqual([]);
});

test('it shows Dot in an empty list', () => {
  expect(code).toMatch(/<Empty dot\b/);
});

test('its screens and scripts are there, with what they add', async () => {
  const [{ screen, style }] = await read('/plugins');
  const script = await (await admin(screen)).text();
  for (const name of [
    'emailBlocks',
    'formQuestions',
    'campaignSteps',
    'parts',
    'fieldTypes',
    'setupSteps',
  ]) {
    expect(script).toMatch(new RegExp(`export ?\\{[^}]*\\b${name}\\b`));
  }
  expect(await (await admin(style)).text()).toContain('test-plugin-mark');
});

test('it adds a field of every type, and checks its own', async () => {
  const { fields } = await read('/contact-fields');
  const added = fields.filter(({ name }: Json) => name.startsWith('test_plugin_'));
  const types = new Set(added.map(({ type }: Json) => type));
  expect(FieldType.options.filter((type) => !types.has(type))).toEqual([]);
  expect(added).toContainEqual(expect.objectContaining({ pluginType: 'test-plugin:percent' }));

  const save = (percent: number) =>
    admin('/auth/api/contacts', {
      json: { externalId: crypto.randomUUID(), fields: { test_plugin_percent: percent } },
    });
  expect((await save(101)).status).toBe(400);
  const { id } = await (await save(49.6)).json();
  expect((await read(`/contacts/${id}`)).fields).toEqual({ test_plugin_percent: 50 });
});

test('its points are in the timeline, the column, the rules and the dashboard', async () => {
  const email = 'points@example.com';
  const id = await makeContact({ email });
  await own(`/contacts/${id}/points`, {});
  await read('/contacts/bulk', {
    json: { target: { ids: [id] }, change: { kind: 'plugin', action: 'test-plugin:points' } },
  });
  expect(await own('/points', { ids: [id] })).toEqual({ [id]: 2 });
  expect(await read(`/contacts/${id}/planned`)).toMatchObject([
    {
      ...{ type: 'plugin', title: 'Test points end: 2', state: 'planned', item: '2' },
      ...{ to: '/plugins/test-plugin', choices: ['test-plugin:end'] },
    },
  ]);
  await own(`/contacts/${id}/notes`, { text: 'Hi' });
  const kinds = (await eventsOf(id)).map(({ kind }) => kind);
  expect(kinds.filter((kind) => kind === 'test-plugin:points')).toHaveLength(2);
  expect(kinds).toContain('test-plugin:note');

  const { subjects } = await read('/segments/about');
  const added = subjects.filter(({ on }: Json) => on.startsWith('test-plugin:'));
  expect(added).toHaveLength(manifest.rules.length);
  const got = { on: 'test-plugin:got', is: 'exactly', value: 1 };
  const all = [
    { on: 'test-plugin:reason', is: 'is', value: 'List' },
    { on: 'test-plugin:points', is: 'more', value: 1 },
    { on: 'test-plugin:day', is: 'last', value: 2 },
    { on: 'test-plugin:at', is: 'last', value: 2 },
    { on: 'test-plugin:any', is: 'is', value: true },
    { on: 'test-plugin:level', is: 'any', value: ['low'] },
    { ...got, where: { reason: { is: 'any', value: ['Button'] } } },
  ];
  expect(all.map(({ on }) => on).toSorted()).toEqual(added.map(({ on }: Json) => on).toSorted());
  for (const rule of all) {
    const json = { name: rule.on, rules: { match: 'all', rules: [rule] } };
    const { id } = await read('/segments', { json });
    for await (const updated of updateAll(db, rules, 'UTC', id)) {
      expect(updated).not.toHaveProperty('problem');
    }
    const { people } = await read(`/segments/${id}/people`, { json: {} });
    expect(people, rule.on).toMatchObject([{ email }]);
  }

  const count = (part: string) =>
    read(`/dashboard/parts/${encodeURIComponent(part)}/count`, { json: { force: true } });
  expect((await count('test-plugin:top')).data).toEqual([{ id, email, points: 2 }]);
  expect((await count('test-plugin:used')).data).toContainEqual({ hook: 'points', times: 2 });
  expect((await count('attention')).data.rows).toContainEqual(
    expect.objectContaining({ text: 'The test plugin is installed' }),
  );
  const { columns } = await read('/dashboard');
  expect(columns.flat()).toContain('test-plugin:top');
  // People have to add this one themselves.
  expect(columns.flat()).not.toContain('test-plugin:used');
});

test('a rule of a score gives points for its points, on the line that it adds', async () => {
  const { scores } = await read('/scores');
  const rule = { kind: 'test-plugin:points', points: 5, often: 'day' };
  const change = { method: 'PATCH', json: { rules: { saved: [rule] } } };
  await read(`/scores/${scores[0].id}`, change);
  const id = await makeContact({ email: 'scored@example.com' });
  await own(`/contacts/${id}/points`, {});
  await own(`/contacts/${id}/points`, {});
  const lines = (await eventsOf(id)).flatMap(({ kind, details }) =>
    details.points ? [[kind, details.points]] : [],
  );
  expect(lines).toEqual([['test-plugin:points', [{ title: 'Engagement', add: 5 }]]]);
});

test('its choice in the menu of the planned line ends the points', async () => {
  const id = await makeContact({ email: 'ended@example.com' });
  await own(`/contacts/${id}/points`, {});
  expect(await read(`/contacts/${id}/planned`)).toHaveLength(1);
  await own(`/contacts/${id}/points`, undefined, 'DELETE');
  expect(await read(`/contacts/${id}/planned`)).toEqual([]);
  expect((await eventsOf(id)).map(({ kind }) => kind)).toContain('test-plugin:ended');
});

test('its items go in categories, and a copy too', async () => {
  const { id: category } = await read('/categories', { json: { name: 'Open day' } });
  const kind = 'test-plugin:things';
  const { id } = await own('/things', { name: 'Poster' });
  await read(`/categories/${category}/items`, { json: { items: [{ kind, id }] } });
  const itemsOf = async (): Promise<Json[]> =>
    (await read(`/categories/${category}`)).groups.flatMap(({ items }: Json) => items);
  expect((await read(`/categories/${category}`)).groups).toMatchObject([
    { kind, plugin: { title: 'Test items', icon: 'file' }, mayEdit: true },
  ]);
  expect(await itemsOf()).toMatchObject([{ id, name: 'Poster', detail: 'From the test plugin' }]);

  const copy = await own(`/things/${id}/copy`, {});
  expect((await itemsOf()).map(({ id }) => id).toSorted()).toEqual([id, copy.id].toSorted());
  await own(`/things/${id}`, undefined, 'DELETE');
  expect((await itemsOf()).map(({ id }) => id)).toEqual([copy.id]);
  expect(await read(`/categories/kinds/${kind}`)).toMatchObject({
    items: { [copy.id]: [category] },
  });
});

test('its items and what it can start are in "Find anything"', async () => {
  const { id } = await own('/things', { name: 'Blue poster' });
  const find = (typed: string, who = admin): Promise<Json> =>
    who('/auth/api/search', { method: 'POST', json: { typed } }).then((answer) => answer.json());
  const group = { id: 'test-plugin:things', title: 'Test items', icon: 'file' };
  const results = [{ title: 'Blue poster', to: '/plugins/test-plugin/things' }];
  expect((await find('pos blue')).groups).toMatchObject([{ ...group, results }]);
  expect((await find(id)).groups).toEqual([]);
  expect((await find('test-plugin-slow')).groups).toMatchObject([{ ...group, failed: true }]);
  const other = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await find('blue', other)).groups).toEqual([]);

  const [{ quickActions }] = await read('/plugins');
  expect(quickActions).toMatchObject([{ path: 'things', permission: 'test-plugin.edit' }]);
  await own(`/things/${id}`, undefined, 'DELETE');
});

test('it saves, changes and merges contacts', async () => {
  const { status, id } = await own('/people', { email: 'saved@example.com', firstName: 'Anna' });
  expect(status).toBe('added');
  const contact = await read(`/contacts/${id}`);
  expect(contact).toMatchObject({ tags: ['Test plugin'], activeAt: null });
  await own(`/contacts/${id}/active`, {});
  expect((await read(`/contacts/${id}`)).activeAt).not.toBeNull();
  for (const way of ['unsubscribed', 'subscribed', 'blocked', 'unblocked']) {
    expect(await own(`/contacts/${id}/contactable`, { way })).toEqual({ changed: true });
    expect(await own(`/contacts/${id}/contactable`, { way })).toEqual({ changed: false });
  }

  const other = await makeContact({ externalId: 'merged', firstName: 'Onno' });
  const fields = [{ name: 'first_name', match: 'test-plugin:consonants', emptyIsSame: false }];
  const tried = await read('/duplicates/rules/try', { json: { action: 'show', fields } });
  expect(tried.examples).toHaveLength(1);

  await own(`/contacts/${id}/points`, {});
  await own(`/contacts/${other}/points`, {});
  const contacts = await Promise.all(
    [id, other].map(async (id) => {
      const { changedAt } = await read(`/contacts/${id}`);
      return { id, changedAt };
    }),
  );
  await read('/contacts/merge', { json: { contacts, main: { firstName: id } } });
  // Also with the ID of before.
  expect(await own(`/contacts/${other}/points`, {})).toEqual({ points: 3 });
  expect(await hooks(id)).toContainEqual(['whenContactsMerge', null]);
});

test('it changes scores, with its name and the reason in the timeline', async () => {
  const id = await makeContact({ email: 'scores@example.com' });
  expect(await own(`/contacts/${id}/scores`, {})).toMatchObject({ scores: { engagement: 15 } });
  const [event] = await eventsOf(id);
  expect(event).toMatchObject({
    kind: 'score.changed',
    details: { plugin: 'Test plugin', why: 'Test plugin', points: [{ set: 15 }] },
  });
  expect(await hooks(id)).toEqual([['changeScores', '{"engagement":15}']]);

  await read(`/contacts/${id}/scores/left-out`, { method: 'PUT', json: { leftOut: true } });
  expect((await own(`/contacts/${id}/scores`, {})).scores).toEqual({});
  const anonymous = await db
    .insertInto('contacts')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  const refused = await admin(`/auth/api/plugins/test-plugin/contacts/${anonymous.id}/scores`, {
    json: {},
  });
  expect([refused.status, (await refused.json()).code]).toEqual([409, 'contact-anonymous']);
});

test('it imports and exports contacts', async () => {
  const { id } = await read('/imports/source', { json: { source: 'test-plugin:people' } });
  expect(await read(`/imports/${id}`)).toMatchObject({ name: 'Test people for Admin', columns: 4 });
  const contact = await makeContact({ externalId: 'exported', firstName: 'Ada' });
  const file = await admin('/auth/api/contacts/export', {
    json: {
      ...{ target: { ids: [contact] }, format: 'test-plugin:lines' },
      columns: ['firstName', 'externalId'].map((id) => ({ id, title: id })),
    },
  });
  expect(await file.text()).toBe('firstName | externalId\nAda | exported\n');
});

const text = (text: string) => [{ type: 'text', text }];
const badge = {
  ...{ id: 'badge', type: 'plugin', plugin: 'test-plugin', block: 'badge' },
  ...{ name: 'Badge', pluginName: 'Test plugin' },
};
const points = { type: 'field', field: 'test-plugin:points', fallback: 'no' };

async function publishEmail(name: string) {
  const { id } = await read('/emails', { json: { name } });
  const { draft, ...email } = await read(`/emails/${id}`);
  const settings = { text: [points, ...text(' points')], link: 'https://example.com' };
  const content = { ...draft, subject: text(name), blocks: [{ ...badge, settings }] };
  const to = revision();
  const json = { name, content, from: [email.revision], to };
  expect(await read(`/emails/${id}`, { method: 'PUT', json })).toMatchObject({ problems: [] });
  await read(`/emails/${id}/publish`, { json: { revision: to, note: '' } });
  return id as string;
}

test('it brings a theme and patterns for emails', async () => {
  expect(JSON.stringify(await read('/themes'))).toContain('"Test theme"');
  const patterns = JSON.stringify(await read('/patterns/ready'));
  expect(patterns).toContain('"Test pattern"');
  expect(patterns).toContain('"Test lines"');
});

test('it warns before someone publishes an email', async () => {
  const { id } = await read('/emails', { json: { name: 'For test-plugin' } });
  expect(await read(`/emails/${id}/warnings`)).toMatchObject([
    { kind: 'plugin', keys: ['test-plugin:name'], plugin: 'Test plugin', at: 'subject' },
  ]);
});

test('it keeps emails, and hears what happens to them', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  const { kinds, services } = await read('/mail');
  expect(kinds.map(({ id }: Json) => id)).toContain('plugin.test-plugin');
  const emailId = await publishEmail('Points');
  const id = await makeContact({ email: 'mail@example.com' });
  await own(`/contacts/${id}/points`, {});
  expect(await own(`/contacts/${id}/emails`, { emailId })).toMatchObject({ status: 'sent' });
  const [kept] = await own('/emails');
  expect(kept).toMatchObject({ recipient: 'mail@example.com', subject: 'Points' });
  await expect.poll(() => hooks(id)).toContainEqual(['whenEmailSent', 'Points']);

  // The block, the merge tag and the link are in what this person got.
  const sent = (await eventsOf(id)).find(({ kind }) => kind === 'email.sent');
  expect(sent?.details).toMatchObject({ plugin: 'Test plugin', why: 'Test with 1 points' });
  const html = await (await admin(`/auth/api/emails/${emailId}/preview`)).text();
  expect(html).toContain('class="test-plugin-badge"');

  const fix = { link: 'https://example.com', address: 'https://example.com/new' };
  expect(await own(`/emails/${emailId}/links`, fix)).toEqual({ fixed: 1, inPattern: 0 });
  // The link is another one by now.
  expect(await own(`/emails/${emailId}/links`, fix)).toEqual({ fixed: 0, inPattern: 0 });

  const { reports } = services.find(({ inEnv }: Json) => inEnv);
  expect(reports.canTurnOn).toBe(true);
  await db
    .insertInto('testPluginReports' as never)
    .values({ address: reports.address } as never)
    .execute();
  const report = await own(`/emails/${kept.id}/report`, { kind: 'bounced' });
  const send = (signature: string) =>
    fetch(report.address, {
      ...{ method: 'POST', body: report.body },
      headers: { 'X-Test-Plugin-Signature': signature },
    });
  expect((await send('wrong')).status).toBe(400);
  expect((await send(report.signature)).status).toBe(200);
  await expect.poll(() => hooks(id)).toContainEqual(['whenEmailBounced', 'full']);

  // Only totals: the code of the open comes back, and the contact stays out of it.
  const opened = await own(`/emails/${kept.id}/report`, { kind: 'opened' });
  expect(JSON.parse(opened.body)).toMatchObject({ kind: 'opened', code: expect.any(String) });
  const headers = { 'X-Test-Plugin-Signature': opened.signature };
  await fetch(opened.address, { method: 'POST', body: opened.body, headers });
  expect((await read(`/emails/${emailId}/results`)).numbers).toMatchObject({ opened: 1 });

  const wrong = await makeContact({ email: 'bounce@example.com' });
  expect(await own(`/contacts/${wrong}/emails`, { emailId })).toMatchObject({ status: 'failed' });
  expect(await read(`/contacts/${wrong}`)).toMatchObject({ bouncedReason: 'no-mailbox' });
  const held = await makeContact({
    ...{ email: 'held@example.com', fields: { test_plugin_hold: true } },
  });
  expect(await own(`/contacts/${held}/emails`, { emailId })).toMatchObject({ status: 'held' });

  const { check } = await read('/mail/domain?sender=env');
  const parts = check.parts.map(({ part, state }: Json) => [part, state]);
  expect(parts).toEqual(
    expect.arrayContaining([
      ['spf', 'good'],
      ['dkim', 'wrong'],
    ]),
  );
});

test('what it deletes goes in the bin, and comes back or goes away for good', async () => {
  const { id } = await db
    .insertInto('testPluginEmails' as never)
    .values({ recipient: 'bin@example.com', subject: 'Binned' } as never)
    .returning('id' as never)
    .executeTakeFirstOrThrow();
  const subjects = async () => (await own('/emails')).map(({ subject }: Json) => subject);
  const remove = () => own(`/emails/${id}`, undefined, 'DELETE');
  const inBin = async () => (await read('/bin?kind=test-plugin:email')).items;
  await remove();
  expect(await subjects()).not.toContain('Binned');
  expect(await inBin()).toMatchObject([{ id, name: 'Binned', userName: 'Admin', daysLeft: 30 }]);
  await read(`/bin/test-plugin:email/${id}/restore`, { method: 'POST' });
  expect(await subjects()).toContain('Binned');

  await remove();
  await db
    .updateTable('binItems')
    .set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) })
    .execute();
  const log = { log: vi.fn(), error: vi.fn() };
  expect(await vocator.app.cleanUpBin(new AbortController().signal, log)).toBe(true);
  expect(await inBin()).toEqual([]);
  const { rows } = await sql`select from test_plugin_emails where id = ${id}`.execute(db);
  expect(rows).toEqual([]);
});

test('its blocks are on a landing page, with the script and the websites', async () => {
  const { id } = await read('/pages', {
    json: { name: 'Test', address: 'test', language: 'en' },
  });
  const { draft, ...page } = await read(`/pages/${id}`);
  const live = {
    ...{ ...badge, id: 'live', block: 'live' },
    settings: { without: 'No script', works: 'It works', frame: true },
  };
  const settings = { text: text('Hello'), link: '' };
  const content = { ...draft, title: 'Test', blocks: [{ ...badge, settings }, live] };
  const to = revision();
  const json = { content, from: [page.revision], to };
  expect(await read(`/pages/${id}`, { method: 'PUT', json })).toMatchObject({ problems: [] });
  await read(`/pages/${id}/publish`, { json: { revision: to } });
  const response = await fetch(`${vocator.publicUrl}/test`);
  const html = await response.text();
  expect(html).toContain('<p class="test-plugin-badge">Hello</p>');
  expect(html).toContain('data-works="It works">No script</p>');
  expect(html).toContain('class="test-plugin-follow"');
  expect(html).toContain('/assets/plugins/test-plugin/index.js');
  const policy = response.headers.get('content-security-policy');
  expect(policy).toContain('connect-src https://api.example.com');
  expect(policy).toContain('frame-src https://example.com');
});

test('its question, spam check and actions work in a form', async () => {
  const question = {
    ...{ id: 'colors', type: 'plugin', plugin: 'test-plugin', question: 'colors' },
    ...{ title: 'Colors', name: 'colors', kind: 'Colors', pluginName: 'Test plugin' },
    settings: { choices: 'Red\nBlue' },
  };
  const action = (key: string, settings: object) => ({
    ...{ id: key, type: 'plugin', plugin: 'test-plugin', action: key, name: key },
    ...{ pluginName: 'Test plugin', settings },
  });
  const content = {
    ...{ format: 1, texts: formTexts.en, after: formAfter.en },
    blocks: [
      { id: 'email', type: 'email', title: 'Email', name: 'email', field: 'email' },
      { id: 'words', type: 'text', title: 'Words', name: 'words' },
      question,
    ],
    actions: [action('points', { points: '4', reason: 'Fair' }), action('log', {})],
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Test', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const address = `${vocator.publicUrl}/e/forms/${id}`;
  expect(await (await fetch(address)).text()).toContain('<option value="Red"');
  const post = async (words: string, ...colors: string[]) => {
    // As if someone opened the form a minute ago.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 60_000);
    const { token } = createVisits(testSecret).open(id);
    clock.mockRestore();
    const body = new URLSearchParams({ _token: token, email: 'form@example.com', words });
    colors.forEach((color) => body.append('colors', color));
    return (await fetch(address, { method: 'POST', body })).status;
  };
  expect(await post('Hi', 'Green')).toBe(422);
  expect(await post('Hi', 'Red', 'Blue')).toBe(200);
  expect(await own('/settings')).toEqual({ spamWord: 'test-plugin-spam' });
  await own('/settings', { spamWord: 'cheap' }, 'PUT');
  expect(await post('Very cheap', 'Red')).toBe(200);
  const entries = await db
    .selectFrom('formEntries')
    .select(['answers', 'spam', 'contactId'])
    .where('formId', '=', id)
    .orderBy('id')
    .execute();
  expect(entries.map(({ spam }) => spam)).toEqual([null, ['test-plugin:word']]);
  expect(JSON.stringify(entries[0]?.answers)).toContain('["Red","Blue"]');
  const contactId = sure(entries[0]?.contactId);
  await expect
    .poll(() => hooks(contactId))
    .toEqual(
      expect.arrayContaining([
        ['points', 'Fair'],
        ['addFormAction', 'Test'],
      ]),
    );
});

test('it starts a campaign, and its steps split and do something', async () => {
  const start = { type: 'plugin', start: 'test-plugin:points', pluginName: 'Test plugin' };
  const { id } = await read('/campaigns', { json: { name: 'Test', start } });
  const { revision: from } = await read(`/campaigns/${id}`);
  const give = (id: string, reason: string) => ({
    ...{ id, type: 'test-plugin:points', kind: 'Points', pluginName: 'Test plugin' },
    settings: { points: 2, reason },
  });
  const split = {
    ...{ id: 'split', type: 'test-plugin:enough', kind: 'Enough', pluginName: 'Test plugin' },
    settings: { least: 1, field: 'contact:test_plugin_text' },
    paths: [
      { id: 'yes', steps: [give('more', 'Campaign')] },
      { id: 'no', steps: [] },
    ],
  };
  const to = revision();
  const json = { content: { format: 1, start, steps: [split] }, from: [from], to };
  expect(await read(`/campaigns/${id}`, { method: 'PUT', json })).toEqual({ problems: [] });
  await read(`/campaigns/${id}/live`, { json: { revision: to } });
  const filled = { test_plugin_text: 'Ada' };
  const named = await makeContact({ externalId: 'named', fields: filled });
  const nameless = await makeContact({ externalId: 'nameless' });
  await own(`/contacts/${named}/points`, {});
  await own(`/contacts/${nameless}/points`, {});
  const { context } = await db
    .selectFrom('campaignRuns')
    .select('context')
    .where('contactId', '=', named)
    .executeTakeFirstOrThrow();
  expect(context.given?.values).toEqual({
    ...{ reason: 'Button', points: 1, first: true },
    ...{ day: expect.any(String), at: expect.any(String) },
  });
  const log = { log: vi.fn(), error: vi.fn() };
  await vocator.app.campaigns.run(new AbortController().signal, log);
  expect(await own('/points', { ids: [named, nameless] })).toEqual({ [named]: 3, [nameless]: 1 });
  expect(await eventsOf(named)).toContainEqual(
    expect.objectContaining({
      kind: 'test-plugin:points',
      details: expect.objectContaining({ what: '2', why: 'Campaign Test' }),
    }),
  );
});

test('it adds visits, hears about them, and says whose browser it is', async () => {
  const id = await makeContact({ email: 'visits@example.com' });
  expect(await own(`/contacts/${id}/visit`, {})).toEqual({ isDone: false });

  const setting = { on: 'on', websites: 'example.com', mode: 'follow' };
  const json = Object.fromEntries(
    Object.entries(setting).map(([key, value]) => [key, { value, version: 0 }]),
  );
  await read('/tracking', { method: 'PUT', json });
  onTestFinished(async () => {
    await db.deleteFrom('settings').where('name', 'like', 'tracking.%').execute();
  });
  expect(await own(`/contacts/${id}/visit`, {})).toEqual({ isDone: true });
  await expect.poll(async () => (await hooks(id)).length).toBe(2);
  const heard = (await hooks(id)).map(([, detail]) => detail).join();
  expect(heard).toContain('Test page, /test, example.com, test-plugin, test-plugin');
  expect(heard).toContain('event, Test event, /test, {"color":"red"}, test-plugin');

  const visitor = 'd'.repeat(32);
  await fetch(`${vocator.publicUrl}/vo.js`, {
    method: 'POST',
    body: JSON.stringify({ type: 'view', address: '/pots', title: 'Pots', visitor }),
    headers: { Origin: 'https://www.example.com', 'User-Agent': 'Mozilla/5.0 Chrome/143.0.0.0' },
  });
  expect(await own(`/contacts/${id}/browser`, { visitor })).toEqual({ isDone: true });
  expect((await eventsOf(id)).map(({ kind }) => kind)).toContain('visitor.recognized');
});

test('it adds a step to the setup, and a line to the server check', async () => {
  await read('/setup/open', { json: {} });
  const step = async () =>
    (await read('/session')).setup.find(({ key }: Json) => key === 'test-plugin:try');
  const line = async () => (await read('/setup/check')).added[0];
  expect(await step()).toMatchObject({ title: 'Test step', optional: true, done: false });
  expect(await line()).toMatchObject({ id: 'test-plugin:step', fine: false });
  await own('/setup', {});
  expect(await step()).toMatchObject({ done: true });
  expect(await line()).toMatchObject({ fine: true });
});

test('apps can send it every kind of request', async () => {
  const permissions = ['test-plugin.view', 'test-plugin.edit', 'contacts.view'];
  const ask = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Tester', permissions);
  const nobody = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Nobody', []);
  const place = '/plugins/test-plugin';
  expect((await nobody('GET', `${place}/ping`)).json).toEqual({ app: 'Nobody' });
  expect((await nobody('GET', `${place}/log`)).status).toBe(403);

  const id = await makeContact({ email: 'api@example.com' });
  const contact = `${place}/contacts/${id}/points`;
  expect(await ask('POST', contact, { points: 2 })).toEqual({
    ...{ status: 202, json: { id, points: 2 } },
  });
  expect((await ask('PUT', contact, { points: 9 })).json).toEqual({ id, points: 9 });
  expect((await ask('PATCH', contact, { points: 5 })).json).toEqual({ id, points: 5 });
  const find = await ask('POST', `${place}/points/find`, { email: 'api@example.com' });
  expect(find.json).toEqual({ data: [{ id, points: 5 }] });
  expect((await ask('DELETE', contact)).status).toBeLessThan(300);
  expect(await own('/points', { ids: [id] })).toEqual({});
  expect(await hooks(id)).toEqual([['addApiRequest', 'Tester']]);
  const { json } = await ask('GET', `${place}/log?size=1`);
  expect(json).toEqual({ data: [{ id: expect.any(String), hook: 'addApiRequest' }] });
  const unknown = `${place}/contacts/${crypto.randomUUID()}/points`;
  expect((await ask('POST', unknown, { points: 1 })).status).toBe(404);
});

test('it calls another system, only at a host that is allowed', async () => {
  expect(await own('/call', { address: `http://${hostOfSystem()}` })).toEqual({ status: 200 });
  expect((await own('/call', { address: 'https://example.com' })).problem).toContain('allowed');
});

test('it knows whether test mode is on, which also stops its requests', async () => {
  expect(await own('/test-mode')).toEqual({ isOn: false, sendsData: true });
  await setTestMode(admin, []);
  expect(await own('/test-mode')).toEqual({ isOn: true, sendsData: false });
  expect((await own('/call', { address: `http://${hostOfSystem()}` })).problem).toBeTruthy();
  await setTestMode(admin, undefined, { pause: false });
});

test('its permissions decide who sees what, and emptying the log is in the activity', async () => {
  const statusFor = async (permissions: Permissions, path: string) =>
    (await (await vocator.logInWithRole(permissions))(`/auth/api/plugins/test-plugin${path}`))
      .status;
  expect(await statusFor({}, '/me')).toBe(200);
  expect(await statusFor({}, '/log')).toBe(403);
  expect(await statusFor({ 'test-plugin.view': 'own' }, '/log')).toBe(200);
  expect(await statusFor({ 'test-plugin.view': 'all' }, '/emails')).toBe(403);
  expect(await statusFor({ 'test-plugin.mail.view': 'all' }, '/emails')).toBe(200);

  await own('/log', undefined, 'DELETE');
  expect(await own('/log')).toEqual([]);
  const { entries } = await read('/activity?kind=test-plugin:cleared');
  expect(entries).toMatchObject([{ subjectName: 'Test plugin' }]);
});
