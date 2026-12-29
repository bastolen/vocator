import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeEach, expect, test } from 'vitest';

import { sure } from './sure.ts';
import { createTestDatabase, password, skipSecondStep, startVocator } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
const webDir = mkdtempSync(join(tmpdir(), 'vocator-'));
writeFileSync(join(webDir, 'index.html'), 'the screens');
mkdirSync(join(webDir, 'assets/build'), { recursive: true });
writeFileSync(join(webDir, 'assets/logo.svg'), '<svg/>');
writeFileSync(join(webDir, 'assets/build/index-abc.js'), '');
const vocator = await startVocator({ db, webDir });

beforeEach(async () => void (await db.deleteFrom('users').execute()));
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

test('the first visitor makes their own account, and logs in as an administrator', async () => {
  const browser = vocator.browser();
  expect((await setUp('Ada@example.com', browser)).status).toBe(201);
  expect(await (await browser('/auth/api/session')).json()).toMatchObject({
    user: null,
    needsSetup: false,
  });
  expect(await users()).toEqual([{ name: 'Ada Vos', email: 'ada@example.com', admin: true }]);

  const json = { email: 'ada@example.com', password };
  expect((await browser('/auth/api/auth/sign-in/email', { json })).status).toBe(200);
  const { user, settingUp } = await (await browser('/auth/api/session')).json();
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
