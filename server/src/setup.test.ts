import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql, type Kysely } from 'kysely';
import { afterAll, beforeEach, expect, onTestFinished, test } from 'vitest';

import { setup } from './migrations/0082-setup.ts';
import { setupSkipped } from './migrations/0085-setup-skipped.ts';
import { sure } from './sure.ts';
import {
  createTestDatabase,
  password,
  skipSecondStep,
  startVocator,
  type Send,
} from './testing.ts';

const { db, url, drop } = await createTestDatabase();
const webDir = mkdtempSync(join(tmpdir(), 'vocator-'));
writeFileSync(join(webDir, 'index.html'), 'the screens');
mkdirSync(join(webDir, 'assets/build'), { recursive: true });
writeFileSync(join(webDir, 'assets/logo.svg'), '<svg/>');
writeFileSync(join(webDir, 'assets/build/index-abc.js'), '');
const vocator = await startVocator({ db, webDir });

beforeEach(async () => {
  await db.deleteFrom('users').execute();
  await db.deleteFrom('roles').where('admin', '=', false).execute();
  await db
    .deleteFrom('settings')
    .where('name', 'in', ['time-zone', 'default-country', 'tracking.on', 'tracking.websites'])
    .execute();
  await db.updateTable('setup').set({ finishedAt: null, skipped: [] }).execute();
});
afterAll(async () => {
  vocator.stop();
  rmSync(webDir, { recursive: true });
  await drop();
});

const users = () =>
  db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'roleId')
    .select(['users.name', 'email', 'admin'])
    .execute();

const setUp = (email: string, send = vocator.browser()) =>
  send('/auth/api/setup', { json: { name: 'Ada Vos', email, password } });

const session = async (send: Send) => (await send('/auth/api/session')).json();
const steps = (...done: string[]) =>
  ['account', 'two-step', 'basics', 'email', 'website', 'colleagues', 'server'].map((key) => ({
    ...{ key, done: done.includes(key), skipped: false },
    optional: ['email', 'website', 'colleagues'].includes(key),
  }));
const signedIn = ['account', 'two-step'];

/** Someone who made the first account and has a second step. */
async function startSetup(send = vocator.browser()) {
  await setUp('ada@example.com', send);
  await addPasskey('ada@example.com');
  return send;
}

async function addPasskey(email: string) {
  await skipSecondStep(db, email);
  await sql`
    insert into passkeys (user_id, public_key, credential_id, counter, device_type, backed_up)
    select id, 'key', id::text, 0, 'singleDevice', false from users
    where email = ${email}`.execute(db);
}

test('the first visitor makes their own account, and is signed in as an administrator', async () => {
  const browser = vocator.browser();
  expect(await session(browser)).toMatchObject({ needsSetup: true, setup: steps() });
  expect((await setUp('Ada@example.com', browser)).status).toBe(201);
  expect(await users()).toEqual([{ name: 'Ada Vos', email: 'ada@example.com', admin: true }]);
  const { user, settingUp, needsSetup, setup } = await session(browser);
  expect(needsSetup).toBe(false);
  expect(setup).toEqual(steps('account'));
  // An administrator goes on with a second step.
  expect(user).toBe(null);
  expect(settingUp).toMatchObject({ name: 'Ada Vos', admin: true });
});

const page = async (path: string, send = vocator.browser()) => {
  const response = await send(path, { headers: { accept: 'text/html' }, redirect: 'manual' });
  return `${response.status} ${response.headers.get('location') ?? (await response.text())}`;
};

test('without users, every page goes to the setup', async () => {
  for (const path of [
    '/',
    '/auth/login',
    '/auth',
    '/auth/settings/users',
    '/auth/choose-password',
    '/nothing-here',
  ]) {
    expect(await page(path)).toBe('302 /setup');
  }
  expect(await page('/setup')).toBe('200 the screens');
  const headers = { accept: 'text/html' };
  const response = await vocator.visitor('/', { headers, redirect: 'manual' });
  expect(response.headers.get('cache-control')).toBe('no-store');
  // A program that asks for data gets an error, and not a page.
  expect((await vocator.visitor('/auth/api/users', { headers, redirect: 'manual' })).status).toBe(
    401,
  );
});

test('everyone may load the static files, also before the setup', async () => {
  const keeps = async (path: string) => {
    const response = await vocator.visitor(path);
    return `${response.status} ${response.headers.get('Cache-Control')}`;
  };
  expect(await keeps('/assets/build/index-abc.js')).toBe('200 public, max-age=31536000, immutable');
  // The logo keeps its name when it changes, so a browser asks for it again.
  expect(await keeps('/assets/logo.svg')).toBe('200 public, max-age=0');
  expect(await page('/assets/nothing.svg')).toBe('302 /setup');
});

test('with users, a visitor goes to the login, which remembers the page', async () => {
  await setUp('ada@example.com');
  await db.updateTable('setup').set({ finishedAt: new Date() }).execute();
  expect(await page('/')).toBe('302 /auth');
  expect(await page('/auth')).toBe('302 /auth/login');
  expect(await page('/auth/settings/users?a=1&b=2')).toBe(
    '302 /auth/login?to=%2Fauth%2Fsettings%2Fusers%3Fa%3D1%26b%3D2',
  );
  for (const path of ['/auth/login', '/auth/forgot-password', '/auth/choose-password']) {
    expect(await page(path)).toBe('200 the screens');
  }

  const browser = vocator.browser();
  await browser('/auth/api/auth/sign-in/email', { json: { email: 'ada@example.com', password } });
  expect(await page('/auth/settings/users', browser)).toContain('302 /auth/login');
  await skipSecondStep(db, 'ada@example.com');
  expect(await page('/auth/settings/users', browser)).toBe('200 the screens');
  expect(await page('/auth', browser)).toBe('200 the screens');
  // Free for something else later, also for someone who is logged in.
  expect(await page('/settings/users', browser)).toContain('404');
  expect(await page('/uiandmore', browser)).toContain('404');
});

test('opening Vocator keeps someone logged in for another week', async () => {
  await setUp('ada@example.com');
  const browser = vocator.browser();
  await browser('/auth/api/auth/sign-in/email', { json: { email: 'ada@example.com', password } });
  expect((await browser('/auth/api/session')).headers.getSetCookie()).toEqual([]);
  // As if the login was three days ago.
  const expiresAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
  await db.updateTable('userSessions').set({ expiresAt }).execute();
  const [cookie] = (await browser('/auth/api/session')).headers.getSetCookie();
  expect(cookie).toContain('Max-Age=604800');
});

test('the setup is closed after the first user', async () => {
  await setUp('ada@example.com');
  const second = await setUp('eve@example.com');
  expect(second.status).toBe(409);
  expect(await second.json()).toMatchObject({ code: 'already-set-up' });
  expect(await users()).toHaveLength(1);
  // Free for a public page later, like every address that Vocator does not use.
  expect(await page('/setup')).toBe(await page('/nothing-here'));
  expect(await page('/setup')).toContain('404');
});

test('only one of many visitors at the same moment becomes the first user', async () => {
  const answers = await Promise.all(
    Array.from({ length: 5 }, (_, number) => setUp(`visitor${number}@example.com`)),
  );
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409]);
  expect(await users()).toHaveLength(1);
});

test('an administrator goes on where they stopped, until the setup is finished', async () => {
  const ada = vocator.browser();
  await setUp('ada@example.com', ada);
  // Without a second step there is nothing else to open.
  expect(await page('/auth', ada)).toBe('302 /auth/setup');
  expect(await page('/auth/setup', ada)).toBe('200 the screens');
  await addPasskey('ada@example.com');
  expect(await page('/auth/settings/users', ada)).toBe('302 /auth/setup');
  expect((await session(ada)).setup).toEqual(steps(...signedIn));
  const early = await ada('/auth/api/setup/finish', { json: {} });
  expect(early.status).toBe(409);
  expect(await early.json()).toMatchObject({ code: 'setup-not-done' });

  // On another computer they come back to the same step.
  const later = vocator.browser();
  expect(await page('/auth/setup', later)).toBe('302 /auth/login');
  await later('/auth/api/auth/sign-in/email', { json: { email: 'ada@example.com', password } });
  await skipSecondStep(db, 'ada@example.com');
  expect((await session(later)).setup).toEqual(steps(...signedIn));

  const json = {
    timeZone: { value: 'Europe/Amsterdam', version: 0 },
    country: { value: '', version: 0 },
  };
  expect(
    (await ada('/auth/api/general', { method: 'PUT', body: JSON.stringify(json) })).status,
  ).toBe(200);
  expect((await session(later)).setup).toEqual(steps(...signedIn, 'basics'));
  expect((await ada('/auth/api/setup/finish', { json: {} })).status).toBe(200);
  for (const browser of [ada, later]) {
    expect((await session(browser)).setup).toBeNull();
    expect(await page('/auth/setup', browser)).toBe('302 /auth');
    expect(await page('/auth', browser)).toBe('200 the screens');
  }
});

test('only administrators get the steps, and each needs a second step of their own', async () => {
  const ada = await startSetup();
  const colleague = await vocator.logInWithRole({ 'general.edit': 'all', 'general.view': 'all' });
  expect((await session(colleague)).setup).toBeNull();
  expect(await page('/auth/setup', colleague)).toBe('302 /auth');
  expect(await page('/auth', colleague)).toBe('200 the screens');
  expect((await colleague('/auth/api/setup/finish', { json: {} })).status).toBe(403);
  expect((await vocator.visitor('/auth/api/setup/finish', { json: {} })).status).toBe(401);

  await sql`
    insert into users (name, email, role_id)
    select 'Eve', 'eve@example.com', id from roles where admin`.execute(db);
  await sql`
    insert into user_logins (user_id, account_id, provider_id, password)
    select eve.id, eve.id, 'credential', password from user_logins, users eve
    where eve.email = 'eve@example.com' limit 1`.execute(db);
  const eve = vocator.browser();
  await eve('/auth/api/auth/sign-in/email', { json: { email: 'eve@example.com', password } });
  expect((await session(eve)).setup).toEqual(steps('account', 'colleagues'));
  expect((await session(ada)).setup).toEqual(steps(...signedIn, 'colleagues'));
});

test('an administrator can open the finished setup again, until they go to another page', async () => {
  const ada = await startSetup();
  await db.updateTable('setup').set({ finishedAt: new Date() }).execute();
  expect(await page('/auth/setup', ada)).toBe('302 /auth');
  const colleague = await vocator.logInWithRole({ 'general.edit': 'all', 'general.view': 'all' });
  expect((await colleague('/auth/api/setup/open', { json: {} })).status).toBe(403);

  expect((await ada('/auth/api/setup/open', { json: {} })).status).toBe(200);
  expect(await page('/auth/setup', ada)).toBe('200 the screens');
  expect(await session(ada)).toMatchObject({
    setup: steps(...signedIn, 'colleagues', 'server'),
    setupReopened: true,
  });
  // Nobody is locked in.
  expect(await page('/auth/contacts', ada)).toBe('200 the screens');
  expect(await page('/auth/setup', ada)).toBe('302 /auth');
  expect(await session(ada)).toMatchObject({ setup: null, setupReopened: false });
});

test('only some steps can be skipped, which goes for every administrator', async () => {
  const ada = await startSetup();
  const skip = async (send: Send, step: string) =>
    (await send('/auth/api/setup/skip', { json: { step } })).status;
  expect(await skip(ada, 'basics')).toBe(400);
  expect(await skip(ada, 'nothing')).toBe(400);
  expect(await skip(ada, 'colleagues')).toBe(200);
  expect(await skip(ada, 'colleagues')).toBe(200);
  const { skipped } = await db.selectFrom('setup').select('skipped').executeTakeFirstOrThrow();
  expect(skipped).toEqual(['colleagues']);
  const colleaguesStep = async () =>
    (await session(ada)).setup.find(({ key }: { key: string }) => key === 'colleagues');
  expect(await colleaguesStep()).toMatchObject({ done: false, skipped: true });

  const colleague = await vocator.logInWithRole({ 'general.edit': 'all', 'general.view': 'all' });
  expect(await skip(colleague, 'colleagues')).toBe(403);
  // Someone is there now, so it is done after all.
  expect(await colleaguesStep()).toMatchObject({ done: true, skipped: false });
});

test('the role Marketing is made with the first invitation, without settings or users', async () => {
  const ada = await startSetup();
  const roles = () => db.selectFrom('roles').selectAll().where('admin', '=', false).execute();
  const invite = (send: Send, email: string) =>
    send('/auth/api/users', {
      json: { name: 'Daan', email, roleId: 'marketing', roleDescription: 'Content' },
    });
  // Without an invitation, there is no role either.
  expect((await invite(ada, 'ada@example.com')).status).toBe(409);
  expect(await roles()).toEqual([]);

  expect((await invite(ada, 'daan@example.com')).status).toBe(201);
  const [role] = await roles();
  expect(role).toMatchObject({ name: 'Marketing', description: 'Content' });
  const { permissions } = sure(role);
  expect(permissions).toMatchObject({
    ...{ 'contacts.edit': 'all', 'segments.edit': 'all', 'campaigns.start': 'all' },
    ...{ 'emails.broadcast': 'all', 'pages.edit': 'all', 'entries.view': 'all' },
  });
  expect(
    Object.keys(permissions).filter((key) => /sensitive|users|mail\.|general/.test(key)),
  ).toEqual([]);
  expect(await users()).toContainEqual({ name: 'Daan', email: 'daan@example.com', admin: false });
  expect((await invite(ada, 'eva@example.com')).status).toBe(409);

  const colleague = await vocator.logInWithRole({ 'users.view': 'all', 'users.edit': 'all' });
  expect((await invite(colleague, 'eva@example.com')).status).toBe(403);
});

test('the server check says what Vocator knows, only to administrators', async () => {
  const ada = await startSetup();
  const check = async (send: Send) => (await send('/auth/api/setup/check')).json();
  expect(await check(ada)).toEqual({
    publicUrl: vocator.publicUrl,
    address: expect.stringMatching(/^[\d.]+$/),
    sender: null,
    scheduled: 'pnpm ',
    folder: null,
    added: [],
  });
  const colleague = await vocator.logInWithRole({ 'general.edit': 'all', 'general.view': 'all' });
  expect((await colleague('/auth/api/setup/check')).status).toBe(403);
  expect((await vocator.visitor('/auth/api/setup/check')).status).toBe(401);

  const env = {
    SMTP_URL: 'smtp://ada:hidden@localhost:2525',
    MAIL_FROM: 'Ada <hello@example.com>',
  };
  const other = await startVocator({ db, webDir, env });
  const browser = other.browser();
  await browser('/auth/api/auth/sign-in/email', { json: { email: 'ada@example.com', password } });
  await skipSecondStep(db, 'ada@example.com');
  const answer = await check(browser);
  expect(answer.sender).toMatchObject({ address: 'hello@example.com' });
  expect(JSON.stringify(answer)).not.toContain('hidden');
  other.stop();
});

test('what is in .env does not have to be set again', async () => {
  const env = {
    ...{ TIME_ZONE: 'Europe/Amsterdam', DEFAULT_COUNTRY: 'NL' },
    ...{ SMTP_URL: 'smtp://localhost:2525', MAIL_FROM: 'hello@example.com' },
    ...{ TRACKING: 'on', TRACKING_WEBSITES: 'example.com' },
  };
  const other = await startVocator({ db, webDir, env });
  const ada = await startSetup(other.browser());
  expect((await session(ada)).setup).toEqual(steps(...signedIn, 'basics', 'email', 'website'));
  other.stop();
});

test('website tracking is done with a website, or when someone leaves it off', async () => {
  const ada = await startSetup();
  const save = async (json: object) =>
    expect((await ada('/auth/api/tracking', { method: 'PUT', json })).status).toBe(200);
  await save({ on: { value: 'on', version: 0 } });
  expect((await session(ada)).setup).toEqual(steps(...signedIn));
  await save({ websites: { value: 'example.com', version: 0 } });
  expect((await session(ada)).setup).toEqual(steps(...signedIn, 'website'));
  await save({ on: { value: 'off', version: 1 }, websites: { value: '', version: 1 } });
  expect((await session(ada)).setup).toEqual(steps(...signedIn, 'website'));
});

test('who already used Vocator before an update does not get the steps', async () => {
  const finished = async () => {
    await sql`drop table setup`.execute(db);
    const old = db as unknown as Kysely<unknown>;
    await setup(old);
    await setupSkipped(old);
    return (await db.selectFrom('setup').select('finishedAt').executeTakeFirstOrThrow()).finishedAt;
  };
  expect(await finished()).toBeNull();
  await setUp('ada@example.com');
  expect(await finished()).toBeInstanceOf(Date);
});

test('the setup refuses a short password and another website', async () => {
  const json = { name: 'Ada', email: 'ada@example.com', password: 'too short' };
  expect((await vocator.visitor('/auth/api/setup', { json })).status).toBe(400);
  const headers = { origin: 'https://evil.example.com' };
  const from = await vocator.visitor('/auth/api/setup', { json: { ...json, password }, headers });
  expect(from.status).toBe(403);
  expect(await users()).toEqual([]);
});

test('admin:create takes its answers as options, and never waits for one in a script', async () => {
  const run = (...args: string[]) =>
    new Promise<string>((resolve) => {
      const command = ['server/src/cli.ts', 'admin:create', ...args];
      const env = { ...process.env, DATABASE_URL: url, SECRET: 'x'.repeat(32), SMTP_URL: '' };
      sure(execFile('node', command, { env }, (_, out, error) => resolve(out + error)).stdin).end();
    });
  const refused = await Promise.all([
    run(),
    run('--link'),
    run('--link', '--email', 'nobody'),
    run('--link', '--email', 'ada@example.com'),
    run('--link', '-p'),
  ]);
  expect(refused).toEqual([
    expect.stringContaining('no terminal'),
    expect.stringContaining('Add --email'),
    expect.stringContaining('does not work for --email'),
    expect.stringContaining('Add --name'),
    expect.stringContaining('Choose one'),
  ]);
  expect(await users()).toEqual([]);

  const made = await run('--link', '--email', 'Ada@example.com', '--name', 'Ada Vos');
  expect(made).toContain('/auth/choose-password#');
  // Someone who already has an account keeps their name.
  expect(await run('--link', '--email', 'ada@example.com')).toContain('/auth/choose-password#');
  expect(await users()).toEqual([{ name: 'Ada Vos', email: 'ada@example.com', admin: true }]);
});

test('.env can turn Dot off before there is an account', async () => {
  const dot = { needsSetup: true, showDot: true };
  expect(await session(vocator.browser())).toMatchObject({ ...dot, dotForEveryone: true });
  const other = await startVocator({ db, webDir, env: { SHOW_DOT: 'false' } });
  onTestFinished(other.stop);
  expect(await session(other.browser())).toMatchObject({ ...dot, dotForEveryone: false });
});
