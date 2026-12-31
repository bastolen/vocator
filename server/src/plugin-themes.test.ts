import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { afterAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { ownLook } from './email-style.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator } from './testing.ts';
import { writeZip } from './zip.ts';

const { db, drop } = await createTestDatabase();
const dir = mkdtempSync(join(tmpdir(), 'vocator-'));
const example = resolve(import.meta.dirname, '../../examples/hello/themes/harbor');
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

afterAll(async () => {
  await drop();
  rmSync(dir, { recursive: true });
});

beforeEach(async () => {
  rmSync(join(dir, 'plugins'), { recursive: true, force: true });
  for (const table of ['emails', 'emailTemplates', 'themes'] as const) {
    await db.deleteFrom(table).execute();
  }
});

/** The folder of an installed plugin, without waiting for npm. */
function install(id: string, files: Record<string, string | Buffer> = {}) {
  const folder = join(dir, 'plugins/node_modules', id);
  mkdirSync(folder, { recursive: true });
  installed([id]);
  const vocator = { id, title: 'Boats', titles: { nl: 'Boten' } };
  write(folder, {
    'package.json': JSON.stringify({ name: id, version: '1.0.0', type: 'module', vocator }),
    ...files,
  });
  return folder;
}

const installed = (ids: string[]) =>
  writeFileSync(
    join(dir, 'plugins/package.json'),
    JSON.stringify({ dependencies: Object.fromEntries(ids.map((id) => [id, '1.0.0'])) }),
  );

function write(folder: string, files: Record<string, string | Buffer>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
}

const themeOf = (name: string, main = '#17496b') =>
  JSON.stringify({
    ...{ ...ownLook, name },
    colors: ownLook.colors.map((color) =>
      color.key === 'main' ? { ...color, value: main } : color,
    ),
  });

async function start() {
  const vocator = await startVocator({ db, pluginsDir: join(dir, 'plugins') });
  onTestFinished(vocator.stop);
  const send = await vocator.logInAsAdmin();
  const get = async (path: string) => (await send(`/auth/api${path}`)).json();
  return {
    send,
    get,
    /** Without the look of Vocator itself. */
    themes: async () => (await get('/themes')).themes.slice(1),
    problem: async () => (await get('/plugins'))[0].error,
  };
}

const quiet = () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => spy.mockRestore());
};

test('a plugin brings a theme with templates, patterns and pictures, without any code', async () => {
  const folder = install('boats');
  cpSync(example, join(folder, 'themes/harbor'), { recursive: true });
  write(folder, {
    'themes/harbor/pictures/boat.png': picture,
    'themes/harbor/templates/boat.json': JSON.stringify({
      ...{ format: 3, subject: [], preview: [] },
      blocks: [{ type: 'image', picture: 'pictures/boat.png', alt: 'A boat' }],
    }),
  });
  const { send, get, themes } = await start();
  const [theme] = await themes();
  expect(theme).toMatchObject({
    ...{ theme: { name: 'Harbor' }, isDefault: false, changedBy: null },
    plugin: { title: 'Boats', titles: { nl: 'Boten' } },
    templates: [{ name: 'Boat' }, { name: 'Welcome aboard' }],
  });
  expect(await get('/patterns/ready')).toMatchObject([
    { name: 'Opening hours', from: 'Harbor', theme: theme.id },
  ]);

  const json = { name: 'Hello', kind: 'marketing', template: theme.templates[0].id };
  const made = await (await send('/auth/api/emails', { json })).json();
  const { draft, content = draft } = await get(`/emails/${made.id}`);
  expect(content.theme).toBe(theme.id);
  expect(await db.selectFrom('mediaFiles').select('id').execute()).toContainEqual({
    id: content.blocks[0].picture,
  });
});

test('people can choose and download it, and only the plugin can change it', async () => {
  install('boats', { 'themes/harbor/theme.json': themeOf('Harbor') });
  const { send, themes } = await start();
  const [{ id }] = await themes();
  const at = `/auth/api/themes/${id}`;
  expect((await send('/auth/api/themes/default', { method: 'PUT', json: { id } })).status).toBe(
    200,
  );
  expect((await send(`${at}/file`)).status).toBe(200);

  const replaced = await send(at, {
    method: 'PUT',
    body: writeZip({ 'theme.json': themeOf('Mine') }) as BodyInit,
    headers: { 'Content-Type': 'application/zip' },
  });
  expect([replaced.status, (await replaced.json()).code]).toEqual([409, 'plugin-theme']);
  const deleted = await send(at, { method: 'DELETE' });
  expect([deleted.status, (await deleted.json()).code]).toEqual([409, 'plugin-theme']);
  expect(await themes()).toMatchObject([{ id, isDefault: true, theme: { name: 'Harbor' } }]);
});

test('a newer version replaces the theme, and the same one leaves it alone', async () => {
  const folder = install('boats', {
    'themes/harbor/theme.json': themeOf('Harbor'),
    'themes/old/theme.json': themeOf('Old'),
  });
  const [before] = await (await start()).themes();
  const [same] = await (await start()).themes();
  expect(same).toEqual(before);

  // The new one has the name of one that is gone.
  rmSync(join(folder, 'themes/old'), { recursive: true });
  write(folder, {
    'themes/harbor/theme.json': themeOf('Harbor', '#d9532c'),
    'themes/newer/theme.json': themeOf('Old'),
  });
  const { themes, problem } = await start();
  expect(await problem()).toBeNull();
  const after = await themes();
  expect(after.map(({ theme }: Json) => theme.name)).toEqual(['Harbor', 'Old']);
  expect(after[0].id).toBe(before.id);
  expect(after[0].theme.colors[0].value).toBe('#d9532c');
});

test('without the plugin, emails keep the theme, and it comes back with the plugin', async () => {
  install('boats', { 'themes/harbor/theme.json': themeOf('Harbor') });
  const first = await start();
  const [{ id }] = await first.themes();
  await first.send('/auth/api/themes/default', { method: 'PUT', json: { id } });
  await first.send('/auth/api/emails', { json: { name: 'Hello', kind: 'marketing', theme: id } });

  installed([]);
  const without = await start();
  expect(await without.themes()).toEqual([]);
  expect(await without.get(`/themes/${id}`)).toMatchObject({ id, deleted: true });
  expect((await without.get('/themes')).themes[0].isDefault).toBe(true);

  installed(['boats']);
  expect(await (await start()).themes()).toMatchObject([{ id, emails: 1 }]);

  // Nothing uses it now, so nothing stays behind.
  await db.deleteFrom('emails').execute();
  installed([]);
  await start();
  expect(await db.selectFrom('themes').select('id').execute()).toEqual([]);
});

test('a mistake in a newer theme stops the plugin, and the old theme stays', async () => {
  quiet();
  const folder = install('boats', { 'themes/harbor/theme.json': themeOf('Harbor') });
  const [before] = await (await start()).themes();
  write(folder, { 'themes/harbor/theme.json': '{ "format": 1 }' });
  const { themes, problem } = await start();
  expect(await problem()).toMatch(/^The theme "harbor" is not right. theme.json: name: missing/);
  expect(await themes()).toEqual([before]);
});

test('says which theme has a name that is already there', async () => {
  quiet();
  const zip = { body: writeZip({ 'theme.json': themeOf('Harbor') }) as BodyInit };
  const first = await start();
  await first.send('/auth/api/themes', {
    ...{ method: 'POST', ...zip },
    headers: { 'Content-Type': 'application/zip' },
  });
  install('boats', { 'themes/harbor/theme.json': themeOf('harbor') });
  const { themes, problem } = await start();
  expect(await problem()).toMatch(/^There is already a theme with the name "harbor"/);
  expect(await themes()).toMatchObject([{ plugin: null }]);
});

test('the name of the folder is a key', async () => {
  quiet();
  install('boats', { 'themes/My theme/theme.json': themeOf('Harbor') });
  expect(await (await start()).problem()).toContain('"themes/My theme"');
});
