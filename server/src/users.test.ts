import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { hashPassword as hashScrypt } from 'better-auth/crypto';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import type { Email } from '@vocator/emails';
import type { Database } from '@vocator/plugin-kit/server';

import { createAuth } from './auth.ts';
import { migrate } from './database.ts';
import { createUser } from './permissions.ts';
import { sure } from './sure.ts';
import {
  createTestDatabase,
  password,
  skipSecondStep,
  startVocator,
  type Send,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: (Email & { to: string })[] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let adminRole: string;

beforeAll(async () => {
  vocator = await startVocator({
    db,
    sendMail: async (mail) => mails.push(mail),
  });
  expect((await (await vocator.visitor('/auth/api/session')).json()).needsSetup).toBe(true);
  admin = await vocator.logInAsAdmin();
  adminRole = (await (await admin('/auth/api/roles')).json()).roles[0].id;
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

const put = (json: unknown) => ({ method: 'PUT', json });
const logIn = (email: string, send = vocator.browser()) =>
  send('/auth/api/auth/sign-in/email', { json: { email, password } });

async function invite(email: string, roleId = adminRole) {
  const response = await admin('/auth/api/users', { json: { email, roleId } });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; link: string; emailed: boolean };
}

test('an invited user chooses a password and logs in', async () => {
  const { link, emailed } = await invite('Ada@Example.com');
  expect(emailed).toBe(true);
  expect(mails.at(-1)).toMatchObject({
    to: 'ada@example.com',
    text: expect.stringContaining(link),
  });
  expect((await logIn('ada@example.com')).status).toBe(401);

  const ada = await vocator.logIn('ada@example.com', link);
  expect((await (await ada('/auth/api/session')).json()).user).toMatchObject({
    name: 'Ada',
    admin: true,
  });

  await ada('/auth/api/auth/sign-out', { json: {} });
  expect((await (await ada('/auth/api/session')).json()).user).toBe(null);
});

test('every password link of someone works, until one is used', async () => {
  const { id, link: old } = await invite('links@example.com');
  const { link } = await (await admin(`/auth/api/users/${id}/link`, { json: {} })).json();
  const choose = async (link: string, chosen = password) => {
    const token = new URL(link).hash.slice(1);
    return (await vocator.browser()('/auth/api/link/use', { json: { token, password: chosen } }))
      .status;
  };
  expect(await choose(link, 'too short')).toBe(400);
  expect(await choose(old)).toBe(200);
  expect(await choose(old)).toBe(400);
  expect(await choose(link)).toBe(400);

  // Links that went to a wrong address stop working when the address is corrected.
  const wrong = await invite('wrong@example.com');
  const right = { name: 'Right', email: 'right@example.com', roleId: adminRole, active: true };
  await admin(`/auth/api/users/${wrong.id}`, put(right));
  expect(await choose(wrong.link)).toBe(400);

  const { rows } = await sql<{
    all: string;
  }>`select string_agg(identifier, ' ') as all from user_links`.execute(db);
  expect(sure(rows[0]).all ?? '').not.toContain('reset-password:');
});

test('an invitation says who it is for and from, and they can correct their name', async () => {
  const { id, link } = await invite('ruben.de-boer@example.com');
  const token = new URL(link).hash.slice(1);
  const show = (token: string) => vocator.visitor('/auth/api/link', { json: { token } });
  const admins = (await (await admin('/auth/api/session')).json()).user.name;
  expect(await (await show(token)).json()).toEqual({
    name: 'Ruben De Boer',
    email: 'ruben.de-boer@example.com',
    invitedBy: admins,
    invited: true,
  });
  expect((await show('nonsense')).status).toBe(400);

  const ruben = vocator.browser();
  await ruben('/auth/api/link/use', { json: { token, password, name: 'Ruben de Boer' } });
  expect((await (await ruben('/auth/api/session')).json()).settingUp.name).toBe('Ruben de Boer');
  await skipSecondStep(db, 'ruben.de-boer@example.com');
  await ruben('/auth/api/session');

  const users = await (await admin('/auth/api/users')).json();
  const row = users.find((user: { id: string }) => user.id === id);
  expect(row).toMatchObject({
    invited: false,
    invitedAt: expect.any(String),
    lastSeenAt: expect.any(String),
  });
});

test('a link can be made without sending it', async () => {
  const before = mails.length;
  const json = { email: 'quiet@example.com', roleId: adminRole, send: false };
  const { id, link, emailed } = await (await admin('/auth/api/users', { json })).json();
  expect(link).toContain('/auth/choose-password#');
  await admin(`/auth/api/users/${id}/link`, { json: { send: false } });
  expect(emailed).toBe(false);
  expect(mails).toHaveLength(before);
});

test('someone who forgot their password gets a link, and unknown addresses get the same answer', async () => {
  const { link } = await invite('forgot@example.com');
  await vocator.logIn('forgot@example.com', link);
  const ask = async (email: string) => {
    const response = await vocator.browser()('/auth/api/auth/request-password-reset', {
      json: { email },
    });
    return { status: response.status, body: await response.text() };
  };
  const before = mails.length;
  expect(await ask('forgot@example.com')).toEqual(await ask('nobody@example.com'));
  await vi.waitFor(() => expect(mails.slice(before)).toHaveLength(1));
  await vocator.logIn('forgot@example.com', sure(sure(mails.at(-1)).text.match(/http\S+/))[0]);
});

test('emails are in the language of the browser that asks for them', async () => {
  const roleId = adminRole;
  const json = { email: 'bram@example.com', roleId };
  await admin('/auth/api/users', { json, headers: { 'Accept-Language': 'nl' } });
  expect(sure(mails.at(-1)).subject).toBe('Admin nodigt je uit voor Vocator');
  const ask = { json: { email: json.email }, headers: { 'Accept-Language': 'nl-BE,nl;q=0.9' } };
  await vocator.browser()('/auth/api/auth/request-password-reset', ask);
  await vi.waitFor(() =>
    expect(sure(mails.at(-1)).subject).toBe('Kies een nieuw wachtwoord voor Vocator'),
  );
  await admin('/auth/api/users', {
    json: { ...json, email: 'lena@example.com' },
    headers: { 'Accept-Language': 'de' },
  });
  expect(sure(mails.at(-1)).subject).toBe('Admin invited you to Vocator');
  expect(sure(mails.at(-1)).text).toContain('invited you to Vocator.');
});

test('switching a user off logs them out and keeps them out', async () => {
  const { id, link } = await invite('off@example.com');
  const user = await vocator.logIn('off@example.com', link);
  const change = { name: 'Off', email: 'off@example.com', roleId: adminRole };
  await admin(`/auth/api/users/${id}`, put({ ...change, active: false }));
  expect((await user('/auth/api/users')).status).toBe(401);
  const refused = await logIn('off@example.com');
  expect(refused.status).toBe(403);
  expect((await refused.json()).code).toBe('switched-off');

  await admin(`/auth/api/users/${id}`, put({ ...change, active: true }));
  expect((await logIn('off@example.com')).status).toBe(200);

  expect((await admin(`/auth/api/users/${id}`, { method: 'DELETE' })).status).toBe(200);
  expect((await logIn('off@example.com')).status).toBe(401);
});

test('administrators cannot lock themselves out', async () => {
  const { user } = await (await admin('/auth/api/session')).json();
  const { id, name, email, roleId } = user;
  expect(
    (await admin(`/auth/api/users/${id}`, put({ name, email, roleId, active: false }))).status,
  ).toBe(400);
  expect((await admin(`/auth/api/users/${id}`, { method: 'DELETE' })).status).toBe(400);
  await admin(`/auth/api/roles/${roleId}`, put({ name: 'Nobody', permissions: {} }));
  await admin(`/auth/api/roles/${roleId}`, { method: 'DELETE' });
  expect((await admin('/auth/api/users')).status).toBe(200);
});

test('users and roles are closed without a permission, and nobody can give themselves a role', async () => {
  const editor = await vocator.logInWithRole({ 'contacts.view': 'all' });
  for (const path of ['/auth/api/users', '/auth/api/roles']) {
    expect((await vocator.visitor(path)).status).toBe(401);
    expect((await editor(path)).status).toBe(403);
    expect((await editor(path, { json: {} })).status).toBe(403);
  }
  const { email } = (await (await editor('/auth/api/session')).json()).user;
  await editor(
    '/auth/api/account',
    put({ name: 'Eve', email, roleId: adminRole, role_id: adminRole }),
  );
  expect((await (await editor('/auth/api/session')).json()).user.admin).toBe(false);
});

test('people change their own name and password, which logs them out elsewhere', async () => {
  const { link } = await invite('self@example.com');
  const laptop = await vocator.logIn('self@example.com', link);
  const phone = vocator.browser();
  await logIn('self@example.com', phone);

  const account = (change: object) =>
    laptop('/auth/api/account', put({ name: 'Myself', email: 'self@example.com', ...change }));
  expect((await account({})).status).toBe(200);
  expect((await account({ email: 'admin@example.com' })).status).toBe(409);
  const change = (currentPassword: string) =>
    laptop('/auth/api/auth/change-password', {
      json: { currentPassword, newPassword: 'another long password', revokeOtherSessions: true },
    });
  expect((await change('wrong password')).ok).toBe(false);
  expect((await change(password)).status).toBe(200);
  expect((await (await laptop('/auth/api/session')).json()).user.name).toBe('Myself');
  expect((await (await phone('/auth/api/session')).json()).user).toBe(null);
  expect((await logIn('self@example.com')).status).toBe(401);
});

test('people who keep using Vocator stay logged in', async () => {
  const { id, link } = await invite('daily@example.com');
  const daily = await vocator.logIn('daily@example.com', link);
  expect((await daily('/auth/api/plugins')).headers.getSetCookie()).toEqual([]);

  await sql`update user_sessions set expires_at = now() + interval '2 days' where user_id = ${id}`.execute(
    db,
  );
  expect((await daily('/auth/api/plugins')).headers.getSetCookie().join()).toContain(
    'Max-Age=604800',
  );
});

test('there is no way to sign up', async () => {
  const json = { name: 'Eve', email: 'eve@example.com', password };
  expect((await vocator.visitor('/auth/api/auth/sign-up/email', { json })).ok).toBe(false);
  expect((await logIn('eve@example.com')).status).toBe(401);
});

test('changes from other websites are refused', async () => {
  const headers = { Origin: 'https://evil.example' };
  const response = await admin('/auth/api/roles', {
    json: { name: 'Evil', permissions: {} },
    headers,
  });
  expect(response.status).toBe(403);
});

test('guessing from one address is slowed down', async () => {
  const guesser = vocator.browser();
  for (let attempt = 0; attempt < 20; attempt++) {
    await logIn(`nobody${attempt}@example.com`, guesser);
  }
  expect((await logIn('admin@example.com', guesser)).status).toBe(429);
  expect((await logIn('admin@example.com')).status).toBe(200);
}, 60_000);

test('guessing the password of one account from many addresses is slowed down', async () => {
  const { id, link } = await invite('target@example.com');
  const target = await vocator.logIn('target@example.com', link);
  const guess = async (email: string) => {
    const response = await vocator.browser()('/auth/api/auth/sign-in/email', {
      json: { email, password: 'wrong password' },
    });
    // How long to wait depends on how fast this test is, so that is checked further down.
    const body = (await response.text()).replace(/,"wait":\d+/, '');
    return { status: response.status, body };
  };
  const known = await Promise.all(Array.from({ length: 12 }, () => guess('Target@example.com')));
  const unknown = await Promise.all(Array.from({ length: 12 }, () => guess('nobody@example.com')));
  expect(known.filter(({ status }) => status === 401)).toHaveLength(6);
  expect(known.filter(({ status }) => status === 429)).toHaveLength(6);
  // The answers do not give away which account exists.
  const sorted = (answers: typeof known) => answers.map((answer) => JSON.stringify(answer)).sort();
  expect(sorted(known)).toEqual(sorted(unknown));

  // The first wait takes 2 seconds, which a busy computer can need for the tries above.
  await sql`update login_attempts set next_at = now() + interval '1 minute' where email = 'target@example.com'`.execute(
    db,
  );
  const refused = await logIn('target@example.com');
  expect(refused.status).toBe(429);
  expect((await refused.json()).wait).toBeGreaterThan(0);

  // The wait also holds for the other places that take a password.
  expect((await target('/auth/api/session/confirm', { json: { password } })).status).toBe(429);
  const change = { currentPassword: password, newPassword: 'another long password' };
  expect((await target('/auth/api/auth/change-password', { json: change })).status).toBe(429);

  // It never becomes longer than a minute.
  await sql`update login_attempts set attempts = 1000, next_at = now() where email = 'target@example.com'`.execute(
    db,
  );
  // The answer to a wrong password already says how long the wait is.
  const wrong = { email: 'target@example.com', password: 'wrong password' };
  const answer = await vocator.browser()('/auth/api/auth/sign-in/email', { json: wrong });
  const { code, wait } = await answer.json();
  expect(code).toBe('INVALID_EMAIL_OR_PASSWORD');
  // Checking the password takes a part of that minute.
  expect(wait).toBeGreaterThan(50);
  expect(wait).toBeLessThanOrEqual(60);
  const { rows } = await sql<{ wait: number }>`
    select extract(epoch from next_at - now())::int as wait from login_attempts where email = 'target@example.com'`.execute(
    db,
  );
  expect(sure(rows[0]).wait).toBeGreaterThan(50);
  expect(sure(rows[0]).wait).toBeLessThanOrEqual(60);

  // A new password link helps at once, and the right password starts the count again.
  const { link: newLink } = await (await admin(`/auth/api/users/${id}/link`, { json: {} })).json();
  await vocator.logIn('target@example.com', newLink);
  const left = await sql`select 1 from login_attempts where email = 'target@example.com'`.execute(
    db,
  );
  expect(left.rows).toEqual([]);
}, 60_000);

test('changing users and roles needs a recent password', async () => {
  const { id, link } = await invite('careful@example.com');
  const careful = await vocator.logIn('careful@example.com', link);
  const makeRole = () => careful('/auth/api/roles', { json: { name: 'Careful', permissions: {} } });
  await sql`update user_sessions set confirmed_at = now() - interval '16 minutes' where user_id = ${id}`.execute(
    db,
  );

  const refused = await makeRole();
  expect(refused.status).toBe(403);
  expect((await refused.json()).code).toBe('confirm-password');
  expect((await careful(`/auth/api/users/${id}`, { method: 'DELETE' })).status).toBe(403);
  const account = (email: string) => careful('/auth/api/account', put({ name: 'Careful', email }));
  expect((await account('careful@example.com')).status).toBe(200);
  expect((await account('new@example.com')).status).toBe(403);
  expect((await careful('/auth/api/roles')).status).toBe(200);

  const confirm = (password: unknown) =>
    careful('/auth/api/session/confirm', { json: { password } });
  expect((await confirm('wrong password')).status).toBe(400);
  expect((await confirm(undefined)).status).toBe(400);
  expect((await makeRole()).status).toBe(403);
  expect((await confirm(password)).status).toBe(200);
  expect((await makeRole()).status).toBe(201);
  expect((await vocator.visitor('/auth/api/session/confirm', { json: { password } })).status).toBe(
    401,
  );
});

test('everyone logs in again after 30 days', async () => {
  const { id, link } = await invite('month@example.com');
  const month = await vocator.logIn('month@example.com', link);
  const age = (days: number) =>
    sql`update user_sessions set created_at = now() - ${days} * interval '1 day' where user_id = ${id}`.execute(
      db,
    );
  await age(29);
  expect((await month('/auth/api/plugins')).status).toBe(200);
  await age(31);
  expect(
    (await month('/auth/api/account', put({ name: 'Still here', email: 'month@example.com' })))
      .status,
  ).toBe(401);
  expect((await month('/auth/api/plugins')).status).toBe(401);
});

test('passwords are kept as Argon2id, and older ones are converted at the next login', async () => {
  const { id, link } = await invite('hash@example.com');
  await vocator.logIn('hash@example.com', link);
  const stored = async () => {
    const { rows } = await sql<{
      password: string;
    }>`select password from user_logins where user_id = ${id}`.execute(db);
    return sure(rows[0]).password;
  };
  expect(await stored()).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);

  await sql`update user_logins set password = ${await hashScrypt(password)} where user_id = ${id}`.execute(
    db,
  );
  const wrong = { email: 'hash@example.com', password: 'wrong password' };
  expect((await vocator.browser()('/auth/api/auth/sign-in/email', { json: wrong })).status).toBe(
    401,
  );
  expect(await stored()).not.toContain('argon2id');
  expect((await logIn('hash@example.com')).status).toBe(200);
  expect(await stored()).toContain('argon2id');
  expect((await logIn('hash@example.com')).status).toBe(200);
});

test('browsers get strict rules, and keep no copy of personal answers', async () => {
  const webDir = mkdtempSync(join(tmpdir(), 'vocator-web-'));
  writeFileSync(join(webDir, 'index.html'), '<script type="importmap">{}</script>');
  const withPage = await startVocator({ db, webDir });
  onTestFinished(() => {
    withPage.stop();
    rmSync(webDir, { recursive: true });
  });
  const page = await withPage.visitor('/', { headers: { Accept: 'text/html' } });
  const policy = sure(page.headers.get('Content-Security-Policy'));
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toMatch(/script-src 'self' 'sha256-[^']+';/);
  expect(page.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect((await admin('/auth/api/users')).headers.get('Cache-Control')).toBe('no-store');
});

test('Vocator does not start without a long secret', () => {
  expect(() => createAuth({ db, publicUrl: 'http://localhost', secret: 'short' })).toThrow(
    'SECRET',
  );
});

test('roles can be made, changed and deleted when nobody has them', async () => {
  const create = await admin('/auth/api/roles', {
    json: { name: 'Editor', permissions: { 'contacts.view': 'own' } },
  });
  const { id } = await create.json();
  expect(
    (await admin('/auth/api/roles', { json: { name: 'Editor', permissions: {} } })).status,
  ).toBe(409);
  await admin(
    `/auth/api/roles/${id}`,
    put({ name: 'Editor', description: 'Writes', permissions: { 'contacts.view': 'role' } }),
  );
  const { roles } = await (await admin('/auth/api/roles')).json();
  expect(roles).toContainEqual({
    id,
    name: 'Editor',
    description: 'Writes',
    admin: false,
    permissions: { 'contacts.view': 'role' },
    people: [],
  });

  const user = await invite('editor@example.com', id);
  expect((await admin(`/auth/api/roles/${id}`, { method: 'DELETE' })).status).toBe(409);
  await admin(`/auth/api/users/${user.id}`, { method: 'DELETE' });
  expect((await admin(`/auth/api/roles/${id}`, { method: 'DELETE' })).status).toBe(200);
});

test('a permission covers your own items, those of your role, or all', async () => {
  const people = await db
    .insertInto('roles')
    .values([
      { name: 'Red', permissions: {} },
      { name: 'Blue', permissions: {} },
    ])
    .returning('id')
    .execute()
    .then(([red, blue]) =>
      db
        .insertInto('users')
        .values([
          { name: 'me', email: 'me@example.com', roleId: sure(red).id },
          { name: 'colleague', email: 'colleague@example.com', roleId: sure(red).id },
          { name: 'other', email: 'other@example.com', roleId: sure(blue).id },
        ])
        .returning(['id', 'name', 'email', 'roleId'])
        .execute(),
    );
  // Pretend that everyone owns one item: their own row.
  const reached = async (permissions: Database['roles']['permissions']) => {
    const user = createUser({ ...sure(people[0]), role: 'Red', admin: false, permissions });
    const rows = await db
      .selectFrom('users')
      .select('name')
      .where(
        'id',
        'in',
        people.map(({ id }) => id),
      )
      .where(user.reach('contacts.edit', 'users.id'))
      .orderBy('name')
      .execute();
    return rows.map(({ name }) => name);
  };
  expect(await reached({})).toEqual([]);
  expect(await reached({ 'contacts.edit': 'own' })).toEqual(['me']);
  expect(await reached({ 'contacts.edit': 'role' })).toEqual(['colleague', 'me']);
  expect(await reached({ 'contacts.edit': 'all' })).toEqual(['colleague', 'me', 'other']);
});

test('migrations run once, in order, and a failed one leaves nothing behind', async () => {
  const first = {
    '1-things': async (db: Kysely<unknown>) =>
      void (await sql`create table things (name text)`.execute(db)),
  };
  await Promise.all([migrate(db, 'test_migrations', first), migrate(db, 'test_migrations', first)]);

  const broken = migrate(db, 'test_migrations', {
    ...first,
    '2-more': async (db) => void (await sql`alter table things add column size int`.execute(db)),
    '3-broken': async (db) => void (await sql`alter table missing add column size int`.execute(db)),
  });
  await expect(broken).rejects.toThrow('missing');
  await expect(sql`select size from things`.execute(db)).rejects.toThrow('size');

  // An older Vocator does not touch the database of a newer one.
  await expect(migrate(db, 'test_migrations', {})).rejects.toThrow('1-things');
});

test('everyone chooses for themselves whether they see Dot', async () => {
  const { link } = await invite('without-dot@example.com');
  const laptop = await vocator.logIn('without-dot@example.com', link);
  const saved = async (send: Send) => (await (await send('/auth/api/session')).json()).showDot;
  expect(await saved(laptop)).toBe(true);
  expect((await laptop('/auth/api/account/dot', put({ showDot: false }))).status).toBe(200);
  expect((await laptop('/auth/api/account/dot', put({ showDot: 'no' }))).status).toBe(400);
  expect(await saved(laptop)).toBe(false);
  const nobody = vocator.browser();
  expect(await saved(nobody)).toBe(true);
  expect((await nobody('/auth/api/account/dot', put({ showDot: false }))).status).toBe(401);
});

test('light or dark is saved in the account, for every device', async () => {
  const { link } = await invite('night@example.com');
  const laptop = await vocator.logIn('night@example.com', link);
  const saved = async (send: Send) => (await (await send('/auth/api/session')).json()).mode;
  expect(await saved(laptop)).toBeNull();

  expect((await laptop('/auth/api/account/mode', put({ mode: 'dark' }))).status).toBe(200);
  expect((await laptop('/auth/api/account/mode', put({ mode: 'purple' }))).status).toBe(400);
  const phone = vocator.browser();
  await phone('/auth/api/auth/sign-in/email', { json: { email: 'night@example.com', password } });
  expect(await saved(phone)).toBe('dark');
  expect(await saved(vocator.browser())).toBeNull();
  expect((await vocator.browser()('/auth/api/account/mode', put({ mode: 'dark' }))).status).toBe(
    401,
  );
});
