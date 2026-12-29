import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { sql } from 'kysely';
import { afterAll, beforeEach, expect, onTestFinished, test } from 'vitest';

import { commands } from './commands.ts';
import { connect } from './database.ts';
import { server as postgres } from './development.ts';

const root = resolve(import.meta.dirname, '../..');
const main = connect(postgres);
const name = `vocator_test_${crypto.randomUUID().replaceAll('-', '')}`;
const url = new URL(postgres);
url.pathname = name;
const pluginsDir = mkdtempSync(join(tmpdir(), 'vocator-'));

beforeEach(async () => {
  await sql`drop database if exists ${sql.id(name)} with (force)`.execute(main);
  await sql`create database ${sql.id(name)}`.execute(main);
});

afterAll(async () => {
  await sql`drop database if exists ${sql.id(name)} with (force)`.execute(main);
  await main.destroy();
  rmSync(pluginsDir, { recursive: true });
});

/** Runs `vocator` in the same way as on a server. */
const run = (...args: string[]) =>
  new Promise<{ good: boolean; output: string }>((done) => {
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      PLUGINS_DIR: pluginsDir,
      FILES_DIR: join(pluginsDir, 'files'),
      SECRET: 'x'.repeat(32),
      SMTP_URL: '',
      PORT: '0',
    };
    execFile('node', [join(root, 'server/src/cli.ts'), ...args], { env }, (error, out, problem) =>
      done({ good: !error, output: out + problem }),
    );
  });

function openDatabase() {
  const db = connect(url.href);
  onTestFinished(() => db.destroy());
  return db;
}

/** Installs a plugin with one table, as npm would. */
function installPlugin(migrations: string) {
  const folder = join(pluginsDir, 'node_modules/notes');
  mkdirSync(join(folder, 'dist'), { recursive: true });
  writeFileSync(join(pluginsDir, 'package.json'), '{"dependencies":{"notes":"1.0.0"}}');
  writeFileSync(
    join(folder, 'package.json'),
    JSON.stringify({
      ...{ name: 'notes', version: '1.0.0', type: 'module' },
      vocator: { id: 'notes', title: 'Notes' },
    }),
  );
  writeFileSync(
    join(folder, 'dist/server.js'),
    `export default ({ migrate }) => migrate({ ${migrations} });`,
  );
}

test('only database:migrate makes the tables, and the others name that command', async () => {
  const early = ['start', 'cleanup:run', 'segment:update'].map((command) => run(command));
  for (const { good, output } of await Promise.all(early)) {
    expect(good).toBe(false);
    expect(output).toContain('no tables yet');
    expect(output).toContain('  pnpm database:migrate');
  }
  expect(await run('database:migrate')).toMatchObject({
    good: true,
    output: expect.stringMatching(/Updated the tables of Vocator: \d+ changes/),
  });
  expect(await run('cleanup:run')).toMatchObject({ good: true });
  expect(await run('database:migrate')).toMatchObject({
    good: true,
    output: expect.stringContaining('already up to date'),
  });
});

test('says what to do when the tables are older or newer than Vocator', async () => {
  await run('database:migrate');
  const db = openDatabase();
  await sql`delete from migrations where name = (select max(name) from migrations)`.execute(db);
  const older = await run('cleanup:run');
  expect(older.good).toBe(false);
  expect(older.output).toContain('are older than this version of Vocator');

  await sql`insert into migrations (name, timestamp) values ('9999-later', '')`.execute(db);
  const later = ['cleanup:run', 'database:migrate'].map((command) => run(command));
  for (const { good, output } of await Promise.all(later)) {
    expect(good).toBe(false);
    expect(output).toContain('of a newer version of Vocator');
  }
});

test('also makes the tables of plugins, and says which plugin does not work', async () => {
  const table = `'1-notes': (db) => db.schema.createTable('notes').addColumn('text', 'text').execute()`;
  await run('database:migrate');
  installPlugin(table);
  // Without the command, only the plugin does not start.
  const before = await run('email:send');
  expect(before.good).toBe(true);
  expect(before.output).toContain('restart Vocator: pnpm database:migrate');

  expect(await run('database:migrate')).toMatchObject({
    good: true,
    output: expect.stringContaining('tables of the plugin Notes: 1 change.'),
  });
  expect((await run('email:send')).output).not.toContain('database:migrate');
  expect((await sql`select * from notes`.execute(openDatabase())).rows).toEqual([]);

  installPlugin(`${table}, '2-broken': () => { throw new Error('no such thing'); }`);
  const broken = await run('database:migrate');
  expect(broken.good).toBe(false);
  expect(broken.output).toContain('not these plugins: notes');
});

test('pnpm has every command, for an installation and for the development database', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const command of commands.map(({ name }) => name)) {
    expect(scripts[command]).toBe(`node server/src/cli.ts ${command}`);
    expect(scripts[`dev:${command}`]).toBe(
      `node --import ./server/src/development-database.ts server/src/cli.ts ${command}`,
    );
  }
});
