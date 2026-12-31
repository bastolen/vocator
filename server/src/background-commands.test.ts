import { spawn } from 'node:child_process';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { runBackground, type BackgroundName } from './background-commands.ts';
import { connect } from './database.ts';
import { isRunning, runOnce } from './run-once.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
/** Another server with the same database. */
const elsewhere = connect(url);
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await elsewhere.destroy();
  await drop();
});

beforeEach(async () => {
  for (const table of ['contacts', 'duplicateRules', 'activity', 'contactFields'] as const) {
    await db.deleteFrom(table).execute();
  }
});

async function run(name: BackgroundName, from = db) {
  const log: string[] = [];
  const write = (line: string) => void log.push(line);
  const good = await runBackground(name, {
    ...{ db: from, signal: new AbortController().signal, activityDays: 31 },
    log: { log: write, error: write },
    openApp: async () => vocator.app,
  });
  return { good, log };
}

const rules = '/auth/api/duplicates/rules';
const phoneRule = { fields: [{ name: 'phone', match: 'phone' }], action: 'show' };
const readRules = async () => (await admin(rules)).json();
const pairs = () => db.selectFrom('possibleDuplicates').select('reasons').execute();
const lastRun = async (name: string) => {
  const commands = await (await admin('/auth/api/commands')).json();
  return commands.find((command: { name: string }) => command.name === name).last;
};
const add = (count: number, phone?: string) =>
  db
    .insertInto('contacts')
    .values(Array.from({ length: count }, (_, n) => ({ email: `${phone}${n}@example.com`, phone })))
    .execute();

test('a command runs once at a time, also on another server, and another command goes on', async () => {
  let ready = () => {};
  const busy = new Promise<boolean>((resolve) => (ready = () => resolve(true)));
  let started = () => {};
  const begun = new Promise<void>((resolve) => (started = resolve));
  const first = runOnce(elsewhere, 'cleanup:run', () => {
    started();
    return busy;
  });
  await begun;
  expect(await isRunning(db, 'cleanup:run')).toBe(true);
  const last = await lastRun('cleanup:run');
  expect(await run('cleanup:run')).toEqual({
    ...{ good: true, log: ['cleanup:run is busy already, so this one stops.'] },
  });
  // The one that stopped is not the last run.
  expect(await lastRun('cleanup:run')).toEqual(last);
  expect(await isRunning(db, 'duplicate:find')).toBe(false);
  expect((await run('duplicate:find')).log).toEqual(['There was nothing to compare.']);
  ready();
  expect(await first).toBe(true);
  expect(await isRunning(db, 'cleanup:run')).toBe(false);
  expect((await run('cleanup:run')).log).toHaveLength(11);
});

test('a mistake frees the lock', async () => {
  const work = () => Promise.reject(new Error('Broken'));
  await expect(runOnce(db, 'cleanup:run', work)).rejects.toThrow('Broken');
  expect(await isRunning(db, 'cleanup:run')).toBe(false);
});

test.each(['bulk-change:run', 'duplicate:find', 'cleanup:run'] as const)(
  'of two times %s at the same moment, one works',
  async (name) => {
    // Enough to do that they are busy at the same time.
    await add(2000, '06 5550 1234');
    const all = await Promise.all([run(name), run(name, elsewhere)]);
    const refused = all.filter(({ log }) => sure(log[0]).includes('is busy already'));
    expect(refused).toHaveLength(1);
  },
);

test('with many contacts, a new rule waits for the command', async () => {
  await add(501);
  await add(2, '06 5550 1234');
  expect((await admin(rules, { json: phoneRule })).status).toBe(201);
  expect(await readRules()).toMatchObject({ checking: false, rules: [{ checked: false }] });
  expect(await pairs()).toEqual([]);
  expect(await run('duplicate:find')).toEqual({ good: true, log: ['All contacts are compared.'] });
  expect(await readRules()).toMatchObject({ rules: [{ checked: true }] });
  expect(await pairs()).toHaveLength(1);
});

test('with few contacts, a new rule is ready right away', async () => {
  await add(2, '06 5550 1234');
  await admin(rules, { json: phoneRule });
  expect(await readRules()).toMatchObject({ rules: [{ checked: true }] });
  expect(await pairs()).toHaveLength(1);
});

test('the clean-up deletes what is too old, and leaves the rest', async () => {
  const day = 24 * 60 * 60 * 1000;
  const ago = (days: number) => new Date(Date.now() - days * day);
  const entry = (at: Date) => ({ kind: 'user.signed-in', at, details: {} });
  await db
    .insertInto('activity')
    .values([entry(ago(32)), entry(ago(30))])
    .execute();
  await db
    .updateTable('userSessions')
    .set({ expiresAt: ago(-7) })
    .execute();
  const { id, userId } = await db
    .selectFrom('userSessions')
    .select(['id', 'userId'])
    .executeTakeFirstOrThrow();
  await sql`
    insert into user_sessions select (jsonb_populate_record(one, jsonb_build_object(
      'id', ${crypto.randomUUID()}::text, 'token', 'old', 'expires_at', now() - interval '1 hour'))).*
    from user_sessions one`.execute(db);

  // Nobody sees the old entry, also when the clean-up did not run yet.
  const { entries } = await (await admin('/auth/api/activity')).json();
  expect(entries).toHaveLength(1);

  expect((await run('cleanup:run')).good).toBe(true);
  expect(await db.selectFrom('activity').select('id').execute()).toHaveLength(1);
  expect(await db.selectFrom('userSessions').select(['id', 'userId']).execute()).toEqual([
    { id, userId },
  ]);
});

test('one problem does not keep the rest of the clean-up', async () => {
  await db
    .insertInto('activity')
    .values({ kind: 'user.signed-in', at: new Date(0), details: {} })
    .execute();
  await sql`alter table user_sessions rename to user_sessions_gone`.execute(db);
  const { good, log } = await run('cleanup:run').finally(() =>
    sql`alter table user_sessions_gone rename to user_sessions`.execute(db),
  );
  expect(good).toBe(false);
  expect(log).toHaveLength(11);
  expect(await db.selectFrom('activity').select('id').execute()).toEqual([]);
});

test('PostgreSQL frees the lock of a command that crashed', async () => {
  const script = `
    import { connect } from ${JSON.stringify(import.meta.resolve('./database.ts'))}
    import { runOnce } from ${JSON.stringify(import.meta.resolve('./run-once.ts'))}
    setInterval(() => {}, 1000)
    await runOnce(connect(${JSON.stringify(url)}), 'cleanup:run', () => new Promise(() => {}))`;
  const crashing = spawn(process.execPath, ['--input-type=module', '--eval', script], {
    stdio: 'inherit',
  });
  try {
    // It takes the lock before it saves that it started, so the lock alone is too early to look.
    await vi.waitFor(
      async () =>
        expect(await lastRun('cleanup:run')).toMatchObject({
          ...{ running: true, took: null, failed: false },
        }),
      20_000,
    );
  } finally {
    crashing.kill('SIGKILL');
  }
  await vi.waitFor(async () => expect(await isRunning(db, 'cleanup:run')).toBe(false), 5000);
  expect(await lastRun('cleanup:run')).toMatchObject({ running: false, took: null, failed: true });
  expect((await run('cleanup:run')).good).toBe(true);
});
