import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { commands } from './commands.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

/** Runs `vocator` in the same way as on a server. */
function run(args: string[], databaseUrl = url) {
  const cli = new URL('cli.ts', import.meta.url).pathname;
  const env = { ...process.env, DATABASE_URL: databaseUrl };
  const program = spawn(process.execPath, [cli, ...args], { env });
  let output = '';
  for (const stream of [program.stdout, program.stderr]) {
    stream.on('data', (part) => (output += part));
  }
  return new Promise<{ code: number | null; output: string }>((resolve) =>
    program.on('close', (code) => resolve({ code, output })),
  );
}

test('tells only users how to run a command here', async () => {
  const terminal = async (send: Send) => (await (await send('/auth/api/session')).json()).terminal;
  expect(await terminal(admin)).toEqual({ start: 'pnpm ', restart: null });
  expect(await terminal(vocator.visitor)).toBe(null);
});

const read = async () => {
  const all: { name: string; last: object | null }[] = await (
    await admin('/auth/api/commands')
  ).json();
  return Object.fromEntries(all.map(({ name, last }) => [name, last]));
};

test('shows every command, and when it ran last', async () => {
  const names = commands.map(({ name }) => name);
  expect(await read()).toEqual(Object.fromEntries(names.map((name) => [name, null])));
  const { output } = await run(['--help']);
  for (const name of names) {
    expect(output).toContain(`vocator ${name}`);
  }

  const before = Date.now();
  expect(await run(['plugin:list'])).toMatchObject({ code: 0 });
  expect(await run(['cleanup:run'])).toMatchObject({ code: 0 });
  const { 'plugin:list': byHand, 'cleanup:run': scheduled, ...others } = await read();
  for (const last of [byHand, scheduled]) {
    expect(last).toEqual({
      ...{ startedAt: expect.any(String), took: expect.any(Number) },
      ...{ running: false, failed: false },
    });
    expect(Date.parse((last as { startedAt: string }).startedAt)).toBeGreaterThan(before - 1000);
  }
  expect(Object.values(others).every((last) => last === null)).toBe(true);
});

test('a command that failed says so, and nobody keeps what was typed after it', async () => {
  const { code } = await run(['user:two-step:reset', 'secret@example.com']);
  expect(code).toBe(1);
  expect((await read())['user:two-step:reset']).toMatchObject({ failed: true, running: false });
  const saved = await db.selectFrom('commandRuns').selectAll().execute();
  expect(JSON.stringify(saved)).not.toContain('secret');
});

test('says its version without a database', async () => {
  const file = await readFile(new URL('../../package.json', import.meta.url), 'utf8');
  expect(await run(['--version'], '')).toEqual({
    code: 0,
    output: `${JSON.parse(file).version}\n`,
  });
});

test('asking for help is not a run', async () => {
  for (const { name, description } of commands) {
    const { code, output } = await run([name, '--help']);
    expect(code).toBe(0);
    if (!name.startsWith('plugin:')) {
      expect(output).toContain(description);
    }
  }
  expect((await read())['admin:create']).toBeNull();
});

test('plugins can be shown without a database', async () => {
  expect(await run(['plugin:list'], '')).toMatchObject({ code: 0 });
  expect(await run(['plugin:list'], 'postgres://nobody@localhost:1/nothing')).toMatchObject({
    code: 0,
  });
});

test('only for people with the permission', async () => {
  const other = await vocator.logInWithRole({ 'segments.view': 'all' });
  expect((await other('/auth/api/commands')).status).toBe(403);
  const viewer = await vocator.logInWithRole({ 'general.view': 'all' });
  expect((await viewer('/auth/api/commands')).status).toBe(200);
});
