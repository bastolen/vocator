import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Email } from '@vocator/emails';

import { sure } from './sure.ts';
import { makePasskey } from './testing-passkey.ts';
import { codeOf, createTestDatabase, password, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
const mails: (Email & { to: string })[] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let adminRole: string;
let editorRole: string;

beforeAll(async () => {
  const sendMail = async (mail: Email & { to: string }) => mails.push(mail);
  vocator = await startVocator({ db, sendMail });
  admin = await vocator.logInAsAdmin();
  adminRole = (await get(admin, '/roles')).roles[0].id;
  editorRole = (await post(admin, '/roles', { name: 'Editor', permissions: {} })).body.id;
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  await db.deleteFrom('activity').execute();
  // Every browser of the tests has its own address, but some tests need many tries from one.
  await sql`delete from rate_limits`.execute(db);
  mails.length = 0;
});

const get = async (send: Send, path: string) => (await send(`/auth/api${path}`)).json();
async function post(send: Send, path: string, json: unknown = {}, method = 'POST') {
  const response = await send(`/auth/api${path}`, { json, method });
  return { status: response.status, body: await response.json() };
}
const remove = (send: Send, path: string) => post(send, path, {}, 'DELETE');

const signIn = (email: string, send = vocator.browser(), typed = password) =>
  post(send, '/auth/sign-in/email', { email, password: typed });
const isIn = async (send: Send) => Boolean((await get(send, '/session')).user);

const kinds = async () =>
  (
    await db
      .selectFrom('activity')
      .select(['kind', 'details'])
      .orderBy('at')
      .orderBy('id')
      .execute()
  ).map(({ kind, details }) => [kind, details]);

let people = 0;
/** Someone who has just chosen a password, and is not past a second step. */
async function newUser(role = editorRole) {
  const email = `person${++people}@example.com`;
  const made = await post(admin, '/users', { email, roleId: role, send: false });
  const { id, link } = made.body;
  const send = vocator.browser();
  await post(send, '/link/use', { token: new URL(link).hash.slice(1), password });
  return { id, email, send };
}

/** Empties the inbox once an email came. Nothing waits for those, so it can be a moment later. */
async function forgetMails(last: string) {
  await vi.waitFor(() => expect(mails.map(({ subject }) => subject).join()).toContain(last));
  mails.length = 0;
}

async function addApp(send: Send) {
  const { secret } = (await post(send, '/security/app')).body;
  const code = await codeOf(secret, -1);
  const { status, body } = await post(send, '/security/app/confirm', { code });
  expect(status).toBe(200);
  return { secret, code, backupCodes: body.backupCodes as string[] };
}

async function withApp(role?: string) {
  const user = await newUser(role);
  const app = await addApp(user.send);
  await db.deleteFrom('activity').execute();
  await forgetMails('authenticator app was added');
  return { ...user, ...app };
}

async function addPasskey(send: Send, name = 'Laptop') {
  const passkey = makePasskey(vocator.publicUrl);
  const { body: options } = await post(send, '/security/passkeys/options');
  const made = await post(send, '/security/passkeys', { name, response: passkey.create(options) });
  return { passkey, ...made };
}

const verify = (send: Send, kind: 'totp' | 'otp' | 'backup-code', code: string) =>
  post(send, `/auth/two-factor/verify-${kind}`, { code });

/** Enough time to try again after a wrong code. */
const waitIsOver = () =>
  sql`update login_attempts set next_at = now() - interval '1 second'`.execute(db);

test('an administrator without a second step can only set one up, also with direct requests', async () => {
  const { send, email } = await newUser(adminRole);
  const elsewhere = vocator.browser();
  await signIn(email, elsewhere);
  const session = await get(send, '/session');
  expect(session).toMatchObject({ user: null, settingUp: { email, admin: true } });

  const refused = [
    ['GET', '/users'],
    ['GET', '/roles'],
    ['GET', '/activity'],
    ['GET', '/plugins'],
    ['PUT', '/account'],
    ['POST', '/auth/change-password'],
  ];
  for (const [method, path] of refused) {
    const response = await send(`/auth/api${path}`, {
      method,
      ...(method !== 'GET' && { json: {} }),
    });
    expect(response.status, path).toBe(401);
  }
  for (const [method, path] of [
    ['DELETE', '/sessions'],
    ['DELETE', '/app'],
    ['POST', '/backup-codes'],
    ['POST', '/email'],
  ]) {
    expect((await post(send, `/security${path}`, {}, method)).status, path).toBe(403);
  }

  const { backupCodes } = await addApp(send);
  expect(new Set(backupCodes).size).toBe(10);
  expect((await send('/auth/api/users')).status).toBe(200);
  // Whoever signed in with only the password before this, has to come back with a code.
  expect(await get(elsewhere, '/session')).toMatchObject({ user: null, settingUp: null });
});

test('with an app, the right password alone is not a sign-in', async () => {
  const { email, secret } = await withApp();
  const send = vocator.browser();
  for (const typed of ['wrong password one', 'wrong password two']) {
    await signIn(email, send, typed);
  }
  expect((await signIn(email, send)).body).toEqual({
    secondStep: { app: true, email: false, passkey: false },
  });
  expect(await isIn(send)).toBe(false);
  expect((await send('/auth/api/security')).status).toBe(401);
  expect(await kinds()).toEqual([]);
  const attempts = async () =>
    (
      await sql<{ attempts: number }>`
        select attempts from login_attempts where email = ${email}`.execute(db)
    ).rows[0]?.attempts;
  // The right password did not start the count from zero.
  expect(await attempts()).toBe(3);

  // The third wrong one in a row, although the right password was in between.
  expect((await verify(send, 'totp', '000000')).status).toBe(401);
  await vi.waitFor(async () =>
    expect(await kinds()).toEqual([['login.failed', { attempts: 3, signedIn: false }]]),
  );
  expect((await verify(send, 'totp', await codeOf(secret))).status).toBe(200);
  expect(await isIn(send)).toBe(true);
  expect((await kinds()).slice(1)).toEqual([['login.in', { step: 'app' }]]);
  expect(await attempts()).toBe(undefined);
});

test('a code of an app works once', async () => {
  const { email, secret, code } = await withApp();
  const [one, two, three] = [vocator.browser(), vocator.browser(), vocator.browser()];
  for (const send of [one, two, three]) {
    await signIn(email, send);
  }
  // The one that proved that the app works.
  expect((await verify(one, 'totp', code)).status).toBe(401);

  const now = await codeOf(secret);
  const together = await Promise.all([verify(two, 'totp', now), verify(three, 'totp', now)]);
  expect(together.map(({ status }) => status).sort()).toEqual([200, 401]);
  expect((await verify(one, 'totp', now)).status).toBe(401);
  expect(await isIn(one)).toBe(false);
  expect((await verify(one, 'totp', await codeOf(secret, 1))).status).toBe(200);
});

test('a backup code works once, and its owner hears about it', async () => {
  const { email, backupCodes, send: first } = await withApp();
  const send = vocator.browser();
  await signIn(email, send);
  expect((await verify(send, 'backup-code', sure(backupCodes[0]))).status).toBe(200);
  expect(await kinds()).toEqual([['login.in', { step: 'backup' }]]);
  await vi.waitFor(() => expect(mails.map(({ subject }) => subject)).toHaveLength(1));
  expect(sure(mails[0]).subject).toContain('backup codes');
  expect((await get(send, '/security')).backupCodes).toBe(9);

  const again = vocator.browser();
  await signIn(email, again);
  expect((await verify(again, 'backup-code', sure(backupCodes[0]))).status).toBe(401);
  await post(first, '/security/backup-codes');
  expect((await verify(again, 'backup-code', sure(backupCodes[1]))).status).toBe(401);
  const { rows } = await sql<{ all: string }>`
    select string_agg(second_steps::text, ' ') as all from second_steps`.execute(db);
  expect(sure(rows[0]).all).not.toContain(backupCodes[2]);
});

test('guessing codes is slowed down, stopped, written down once and told to the owner', async () => {
  const { email, secret } = await withApp();
  let send = vocator.browser();
  await signIn(email, send);
  await verify(send, 'totp', '000001');
  await verify(send, 'totp', '000002');
  expect(await kinds()).toEqual([]);
  await verify(send, 'totp', '000003');
  expect(await kinds()).toEqual([['login.failed', { attempts: 3, signedIn: false }]]);
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  expect(sure(mails[0]).subject).toContain('wrong codes');

  // The same limit as for passwords, and the right password does not lift it.
  expect((await verify(send, 'totp', '000004')).status).toBe(401);
  const last = await verify(send, 'totp', '000005');
  expect(last.body.wait).toBeGreaterThan(0);
  // That was one second, which can be over by now on a busy computer.
  await sql`update login_attempts set next_at = now() + interval '1 minute'`.execute(db);
  const early = await verify(send, 'totp', await codeOf(secret));
  expect(early).toMatchObject({ status: 429, body: { code: 'too-many' } });
  await waitIsOver();

  // Five codes for each time the password was given, and ten in a row for the account.
  expect((await verify(send, 'totp', await codeOf(secret))).status).toBe(400);
  send = vocator.browser();
  await waitIsOver();
  await signIn(email, send);
  for (let number = 0; number < 5; number++) {
    await waitIsOver();
    await verify(send, 'totp', `00001${number}`);
  }
  send = vocator.browser();
  await waitIsOver();
  await signIn(email, send);
  await waitIsOver();
  const locked = await verify(send, 'totp', await codeOf(secret));
  expect(locked.body.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');
  expect(await isIn(send)).toBe(false);

  expect(await kinds()).toHaveLength(1);
  expect(mails).toHaveLength(1);
  const { rows } = await sql<{ all: string }>`
    select string_agg(activity::text, ' ') as all from activity`.execute(db);
  expect(sure(rows[0]).all).not.toMatch(/0000\d\d/);
});

test('a device cannot be trusted, and the rest of the plugins is closed', async () => {
  const { email, secret, send: signedIn } = await withApp();
  const send = vocator.browser();
  await signIn(email, send);
  const code = await codeOf(secret);
  const trust = { code, trustDevice: true };
  expect((await post(send, '/auth/two-factor/verify-totp', trust)).status).toBe(400);
  expect((await verify(signedIn, 'totp', code)).status).toBe(400);
  for (const path of [
    '/two-factor/enable',
    '/two-factor/disable',
    '/two-factor/generate-backup-codes',
    '/two-factor/get-totp-uri',
    '/passkey/verify-registration',
    '/passkey/delete-passkey',
    '/passkey/update-passkey',
    '/revoke-session',
  ]) {
    expect((await post(signedIn, `/auth${path}`, { password })).status, path).toBe(404);
  }
  expect((await signedIn('/auth/api/auth/passkey/generate-register-options')).status).toBe(404);
});

test('codes by email: on after a code that arrived, and each works once', async () => {
  const { email, send } = await newUser();
  await db.deleteFrom('activity').execute();
  await post(send, '/security/email');
  const sent = () =>
    sure(
      mails
        .map(({ text }) => text.match(/\b\d{6}\b/)?.[0])
        .filter(Boolean)
        .at(-1),
    );
  const wrong = String((Number(sent()) + 1) % 1_000_000).padStart(6, '0');
  expect((await post(send, '/security/email/confirm', { code: wrong })).status).toBe(400);
  const on = await post(send, '/security/email/confirm', { code: sent() });
  expect(on.body.backupCodes).toHaveLength(10);
  expect((await post(send, '/security/email/confirm', { code: sent() })).status).toBe(400);
  expect(await kinds()).toEqual([['step.on', { step: 'email' }]]);

  const laptop = vocator.browser();
  expect((await signIn(email, laptop)).body.secondStep).toEqual({
    app: false,
    email: true,
    passkey: false,
  });
  await forgetMails('codes by email');
  await post(laptop, '/auth/two-factor/send-otp');
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  const code = sent();
  expect(sure(mails[0]).subject).toContain(code);
  expect((await verify(laptop, 'otp', code)).status).toBe(200);
  expect(await isIn(laptop)).toBe(true);

  const phone = vocator.browser();
  await signIn(email, phone);
  expect((await verify(phone, 'otp', code)).status).toBe(400);
});

test('codes by email are limited, and not for administrators or next to an app', async () => {
  const { id, email, send } = await newUser();
  for (let number = 0; number < 5; number++) {
    expect((await post(send, '/security/email')).status).toBe(200);
  }
  expect((await post(send, '/security/email')).status).toBe(429);
  expect(mails).toHaveLength(5);
  await sql`delete from email_limits`.execute(db);

  await post(send, '/security/email');
  const code = sure(sure(mails.at(-1)).text.match(/\b\d{6}\b/))[0];
  await post(send, '/security/email/confirm', { code });

  // As an administrator, a code by email is only good for setting up something better.
  await post(admin, `/users/${id}`, { name: 'Bo', email, roleId: adminRole, active: true }, 'PUT');
  expect(await isIn(send)).toBe(false);
  const laptop = vocator.browser();
  await signIn(email, laptop);
  await forgetMails('codes by email');
  await post(laptop, '/auth/two-factor/send-otp');
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  await verify(laptop, 'otp', sure(sure(mails[0]).text.match(/\b\d{6}\b/))[0]);
  expect(await get(laptop, '/session')).toMatchObject({ user: null, settingUp: { email } });
  expect((await laptop('/auth/api/users')).status).toBe(401);
  await addApp(laptop);
  expect((await laptop('/auth/api/users')).status).toBe(200);
  expect((await post(laptop, '/security/email')).status).toBe(403);

  const phone = vocator.browser();
  expect((await signIn(email, phone)).body.secondStep.email).toBe(false);
  expect((await post(phone, '/auth/two-factor/send-otp')).status).toBe(403);
  expect((await verify(phone, 'otp', '000000')).status).toBe(403);
});

test('a passkey is a sign-in by itself', async () => {
  const { email, send } = await newUser(adminRole);
  await db.deleteFrom('activity').execute();
  mails.length = 0;
  const { passkey, body } = await addPasskey(send);
  expect(body.backupCodes).toHaveLength(10);
  expect((await send('/auth/api/users')).status).toBe(200);
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  expect(sure(mails[0]).text).toContain('Laptop');

  const options = '/auth/passkey/generate-authenticate-options';
  const answer = '/auth/passkey/verify-authentication';
  const laptop = vocator.browser();
  const asked = await get(laptop, options);
  const response = passkey.get(asked);
  expect((await post(laptop, answer, { response })).status).toBe(200);
  expect(await isIn(laptop)).toBe(true);
  expect(await kinds()).toEqual([
    ['passkey.added', { passkey: 'Laptop' }],
    ['login.passkey', {}],
  ]);

  // The same answer again, one without a fingerprint, face or PIN, and one for another website.
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const stranger = vocator.browser();
  expect((await post(stranger, answer, { response })).status).toBe(400);
  await get(stranger, options);
  expect((await post(stranger, answer, { response })).status).toBe(400);
  for (const how of [{ verified: false }, { from: 'https://vocator.example.org' }]) {
    const response = passkey.get(await get(stranger, options), how);
    expect((await post(stranger, answer, { response })).status).toBe(400);
  }
  expect(await isIn(stranger)).toBe(false);
  quiet.mockRestore();

  // With only a password there is a second step now.
  expect((await signIn(email, stranger)).body.secondStep).toEqual({
    app: false,
    email: false,
    passkey: true,
  });
  expect(await isIn(stranger)).toBe(false);
});

test('a passkey without a fingerprint, face or PIN cannot be added', async () => {
  const { send } = await newUser();
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const passkey = makePasskey(vocator.publicUrl);
  for (const how of [{ verified: false }, { from: 'https://vocator.example.org' }]) {
    const { body: options } = await post(send, '/security/passkeys/options');
    const response = passkey.create(options, how);
    expect((await post(send, '/security/passkeys', { name: 'No', response })).status).toBe(400);
  }
  quiet.mockRestore();
  expect((await get(send, '/security')).passkeys).toEqual([]);
});

test('a passkey of someone who is switched off does not work', async () => {
  const { id, email, send } = await newUser();
  const { passkey } = await addPasskey(send);
  await post(
    admin,
    `/users/${id}`,
    { name: 'Bo', email, roleId: editorRole, active: false },
    'PUT',
  );
  const laptop = vocator.browser();
  const response = passkey.get(await get(laptop, '/auth/passkey/generate-authenticate-options'));
  expect((await post(laptop, '/auth/passkey/verify-authentication', { response })).body.code).toBe(
    'switched-off',
  );
});

test('people only change their own passkeys, and an administrator keeps one', async () => {
  const { send } = await newUser(adminRole);
  const { body } = await addPasskey(send);
  const other = await withApp();
  const path = `/security/passkeys/${body.id}`;
  expect((await post(other.send, path, { name: 'Mine' }, 'PUT')).status).toBe(404);
  expect((await remove(other.send, path)).status).toBe(404);
  expect(await kinds()).toEqual([]);

  expect((await post(send, path, { name: 'Phone' }, 'PUT')).status).toBe(200);
  expect(await remove(send, path)).toMatchObject({ status: 409, body: { code: 'last-step' } });
  expect((await get(send, '/security')).passkeys).toMatchObject([{ name: 'Phone' }]);
  expect(await kinds()).toEqual([['passkey.renamed', { passkey: ['Laptop', 'Phone'] }]]);

  await addApp(send);
  expect((await remove(send, path)).status).toBe(200);
  expect((await remove(send, '/security/app')).body.code).toBe('last-step');
});

test('without any second step left, a password is enough again', async () => {
  const { email, send, backupCodes } = await withApp();
  expect((await remove(send, '/security/app')).status).toBe(200);
  expect(await kinds()).toEqual([['step.off', { step: 'app' }]]);
  expect(await isIn(send)).toBe(true);
  const laptop = vocator.browser();
  await signIn(email, laptop);
  expect(await isIn(laptop)).toBe(true);
  expect((await get(laptop, '/security')).backupCodes).toBe(null);
  expect((await verify(vocator.browser(), 'backup-code', sure(backupCodes[0]))).status).toBe(401);
});

test('a new app takes over only after a right code', async () => {
  const { email, send, secret } = await withApp();
  const { secret: next } = (await post(send, '/security/app')).body;
  expect((await post(send, '/security/app/confirm', { code: '000000' })).status).toBe(400);
  const laptop = vocator.browser();
  await signIn(email, laptop);
  expect((await verify(laptop, 'totp', await codeOf(secret))).status).toBe(200);

  await post(send, '/security/app/confirm', { code: await codeOf(next) });
  const phone = vocator.browser();
  await signIn(email, phone);
  expect((await verify(phone, 'totp', await codeOf(secret, 1))).status).toBe(401);
  expect((await verify(phone, 'totp', await codeOf(next, 1))).status).toBe(200);
});

test('guessing a code while signed in has the same limits', async () => {
  const { send } = await newUser();
  await db.deleteFrom('activity').execute();
  const { secret } = (await post(send, '/security/app')).body;
  const guess = (code: string) => post(send, '/security/app/confirm', { code });
  for (const code of ['000001', '000002']) {
    await guess(code);
  }
  expect(await kinds()).toEqual([]);
  // Still one entry, which counts on.
  for (const code of ['000003', '000004', '000005', '000006']) {
    await guess(code);
  }
  expect(await kinds()).toEqual([['login.failed', { attempts: 6, signedIn: true }]]);
  expect((await guess(await codeOf(secret))).status).toBe(429);
  await waitIsOver();
  expect((await guess(await codeOf(secret))).status).toBe(200);
});

test('changing how you sign in needs a recent password', async () => {
  const { id, send } = await withApp();
  await sql`
    update user_sessions set confirmed_at = now() - interval '1 hour'
    where user_id = ${id}`.execute(db);
  for (const [method, path] of [
    ['POST', '/app'],
    ['DELETE', '/app'],
    ['POST', '/passkeys/options'],
    ['POST', '/passkeys'],
    ['POST', '/backup-codes'],
  ]) {
    const { status, body } = await post(send, `/security${path}`, {}, method);
    expect({ status, code: body.code }, path).toEqual({ status: 403, code: 'confirm-password' });
  }
  await post(send, '/session/confirm', { password });
  expect((await post(send, '/security/backup-codes')).status).toBe(200);
});

test('people see where they are signed in, and end only their own sessions', async () => {
  const { email, send } = await newUser();
  const laptop = vocator.browser();
  const phone = vocator.browser();
  for (const other of [laptop, phone]) {
    await signIn(email, other);
  }
  const { sessions } = await get(send, '/security');
  expect(sessions).toHaveLength(3);
  expect(sessions[0]).toMatchObject({ current: true, ipAddress: expect.stringContaining('203.') });
  expect(JSON.stringify(sessions)).not.toContain('token');

  await db.deleteFrom('activity').execute();
  const stranger = await newUser();
  await db.deleteFrom('activity').execute();
  await remove(stranger.send, `/security/sessions/${sessions[1].id}`);
  await remove(stranger.send, '/security/sessions');
  expect(await isIn(laptop)).toBe(true);
  expect(await isIn(phone)).toBe(true);
  expect(await kinds()).toEqual([]);

  await remove(send, `/security/sessions/${sessions[1].id}`);
  expect([await isIn(laptop), await isIn(phone)].filter(Boolean)).toHaveLength(1);
  await remove(send, '/security/sessions');
  expect([await isIn(laptop), await isIn(phone), await isIn(send)]).toEqual([false, false, true]);
  expect(await kinds()).toEqual([
    ['login.ended', { sessions: 1 }],
    ['login.ended', { sessions: 1 }],
  ]);
});

test('a new password keeps the second step, and a link does not go around it', async () => {
  const { id, email, send, secret } = await withApp();
  const json = { currentPassword: password, newPassword: password, revokeOtherSessions: true };
  expect((await post(send, '/auth/change-password', json)).status).toBe(200);
  expect(await isIn(send)).toBe(true);
  await vi.waitFor(() => expect(mails.map(({ subject }) => subject)).toHaveLength(1));
  expect(mails[0]).toMatchObject({ to: email, subject: 'Your password was changed' });

  const laptop = vocator.browser();
  await signIn(email, laptop, 'a wrong password');
  await signIn(email, laptop, 'a wrong password');
  const { link } = (await post(admin, `/users/${id}/link`, { send: false })).body;
  const token = new URL(link).hash.slice(1);
  const used = await post(laptop, '/link/use', { token, password });
  expect(used.body.secondStep).toEqual({ app: true, email: false, passkey: false });
  expect(await isIn(laptop)).toBe(false);
  // New tries for a code are not for sale with a link either.
  const { rows } = await sql<{ attempts: number }>`
    select attempts from login_attempts where email = ${email}`.execute(db);
  expect(sure(rows[0]).attempts).toBe(3);
  expect((await verify(laptop, 'totp', await codeOf(secret))).status).toBe(200);
  expect(await isIn(laptop)).toBe(true);
});

test('an administrator resets the second step of someone else', async () => {
  const { id, email, send } = await withApp();
  await addPasskey(send);
  const editor = await vocator.logInWithRole({});
  expect((await remove(editor, `/users/${id}/second-step`)).status).toBe(403);
  const { user } = await get(admin, '/session');
  expect((await remove(admin, `/users/${user.id}/second-step`)).status).toBe(400);
  await db.deleteFrom('activity').execute();
  await forgetMails('passkey was added');

  expect((await remove(admin, `/users/${id}/second-step`)).status).toBe(200);
  expect(await isIn(send)).toBe(false);
  expect(await kinds()).toEqual([['step.reset', {}]]);
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  expect(sure(mails[0]).text).toContain('Admin removed');
  await signIn(email, send);
  expect(await isIn(send)).toBe(true);
});

test('only administrators see who has a second step, and can reset it', async () => {
  const { id } = await withApp();
  const manager = await vocator.logInWithRole({
    'users.view': 'all',
    'users.edit': 'all',
    'users.delete': 'all',
  });
  const find = async (send: typeof admin) =>
    (await get(send, '/users')).find((user: { id: string }) => user.id === id);
  expect((await find(admin)).secondStep).toBe(true);
  expect(await find(manager)).toBeTruthy();
  expect(await find(manager)).not.toHaveProperty('secondStep');
  expect((await remove(manager, `/users/${id}/second-step`)).status).toBe(403);
});

test('the server resets the second step of an administrator', async () => {
  const { email, send } = await withApp(adminRole);
  const run = (...args: string[]) =>
    promisify(execFile)('node', ['server/src/cli.ts', 'user:two-step:reset', ...args], {
      env: { ...process.env, DATABASE_URL: url, SECRET: 'x'.repeat(32), SMTP_URL: '' },
    });
  await expect(run()).rejects.toThrow('--email');
  await expect(run('--email', 'nobody@example.com')).rejects.toThrow('Nobody');
  expect((await run('--email', email)).stdout).toContain('only a password');
  expect(await isIn(send)).toBe(false);
  expect(await kinds()).toEqual([['step.reset', {}]]);
  await signIn(email, send);
  expect(await get(send, '/session')).toMatchObject({ user: null, settingUp: { email } });
});

test('becoming an administrator signs someone out', async () => {
  const { id, email, send } = await newUser();
  await post(admin, `/users/${id}`, { name: 'Bo', email, roleId: adminRole, active: true }, 'PUT');
  expect(await get(send, '/session')).toMatchObject({ user: null, settingUp: null });
});

test('a new email address is told to both addresses', async () => {
  const mayEdit = { name: 'Manager', permissions: { 'users.edit': 'all' } };
  const { email, send } = await newUser((await post(admin, '/roles', mayEdit)).body.id);
  await post(send, '/account', { name: 'Bo', email: `new-${email}` }, 'PUT');
  await vi.waitFor(() => expect(mails).toHaveLength(2));
  expect(mails.map(({ to }) => to).sort()).toEqual([`new-${email}`, email].sort());
  for (const { text } of mails) {
    expect(text).toContain('by Bo.');
    expect(text).not.toMatch(/203\.0\.113\./);
  }
  mails.length = 0;
  await post(send, '/account', { name: 'Bob', email: `new-${email}` }, 'PUT');
  expect(mails).toHaveLength(0);
});

test('one account gets five emails for a new password in an hour, and nobody can tell', async () => {
  const { email } = await newUser();
  const ask = (email: string) => post(vocator.browser(), '/auth/request-password-reset', { email });
  const answers = await Promise.all(Array.from({ length: 8 }, () => ask(email)));
  const unknown = await ask('nobody@example.com');
  for (const answer of answers) {
    expect(answer).toEqual(unknown);
  }
  await vi.waitFor(() => expect(mails).toHaveLength(5));
  await sql`update email_limits set since = now() - interval '61 minutes'`.execute(db);
  await ask(email);
  await vi.waitFor(() => expect(mails).toHaveLength(6));
});
