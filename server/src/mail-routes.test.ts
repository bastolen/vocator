import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Env } from './settings.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { startMailServer } from './testing-mail-server.ts';
import { startProvider } from './testing-provider.ts';
import { createTestDatabase, startVocator, testSecret, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
const log = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];

beforeAll(async () => {
  for (const spy of log) {
    spy.mockImplementation(() => {});
  }
  vocator = await startVocator({ db });
});
afterAll(() => vocator.stop());

beforeEach(async () => {
  await db.deleteFrom('mailSenders').execute();
  await db.deleteFrom('mailServices').execute();
  await db.deleteFrom('settings').where('name', 'like', 'mail.%').execute();
  await db.deleteFrom('activity').execute();
  await db.deleteFrom('emailLimits' as never).execute();
  await signIn();
});

/** Signing in at another copy, as `restart` does, ends the session at this one. */
const signIn = async () => (admin = await vocator.logInAsAdmin());

const confirm = async (send: Send) =>
  expect(
    (await send('/auth/api/session/confirm', { json: { password: 'correct horse battery' } })).ok,
  ).toBe(true);

const login = { user: 'noor@example.com', password: 'p@ss ?#/%25 é' };
const sender = { name: 'Atelier Noord', address: 'studio@example.com' };
const fields = (port: number, change = {}) => ({
  ...{ host: '127.0.0.1', port, security: 'starttls', ...login },
  ...change,
});

const ask = async (send: Send, path: string, json: unknown, method = 'POST') => {
  const response = await send(`/auth/api${path}`, { method, json });
  return { status: response.status, ...(await response.json()) };
};
interface Service {
  id: string;
  kind: string;
  inEnv: boolean;
  version: number;
  saved?: Json;
}
/** `server` is what the page shows of the mail server. */
async function read(send = admin) {
  const all = await (await send('/auth/api/mail')).json();
  const saved = (kind: string) => all.services?.find((one: Service) => one.kind === kind)?.saved;
  return { ...all, server: saved('smtp'), ses: saved('ses'), mailjet: saved('mailjet') };
}
/** Saves as the screen does, which sends a test email first. A new kind comes with a sender. */
const saveIt = async (typed: unknown, change: Record<string, unknown> = {}, send = admin) => {
  const { kind = 'smtp', ...rest } = change;
  const { services = [] } = await read(send);
  const now = services.find((one: Service) => one.kind === kind);
  if (!now) {
    return ask(send, '/mail/services', { kind, typed, sender, ...rest });
  }
  const json = { name: '', typed, version: now.version, ...rest };
  return ask(send, `/mail/services/${now.id}`, json, 'PUT');
};
async function setUp(typed: unknown, change = {}) {
  expect(await saveIt(typed, change)).toMatchObject({ status: 200, to: 'admin@example.com' });
}
const kindsOfActivity = async () =>
  (await db.selectFrom('activity').select('kind').orderBy('id').execute())
    .map(({ kind }) => kind)
    .filter((kind) => kind.startsWith('mail.'));
const canEmail = async (one = vocator) =>
  (await (await one.browser()('/auth/api/session')).json()).canEmail;

test('saving sends a test email with these settings, and then they count at once', async () => {
  const server = await startMailServer({ login });
  expect(await read()).toMatchObject({ services: [], senders: [] });
  expect(await canEmail()).toBe(false);

  await setUp(fields(server.port));
  expect(server.got).toContain('RCPT TO:<admin@example.com>');
  expect(server.got.join('\n')).toContain('From: Atelier Noord <studio@example.com>');
  expect(await canEmail()).toBe(true);
  const now = await read();
  expect(now).toMatchObject({
    server: { host: '127.0.0.1', port: server.port, user: login.user, hasPassword: true },
    services: [{ kind: 'smtp', version: 1, inEnv: false, broken: false }],
    senders: [{ ...sender, inEnv: false, emails: 0 }],
  });
  const { marketing, service } = now.defaults;
  expect([marketing, service]).toEqual([now.senders[0].id, now.senders[0].id]);
  // The password is nowhere: not in an answer, the log, the activity log or the database.
  const rows = await db.selectFrom('settings').selectAll().execute();
  const entries = await db.selectFrom('activity').selectAll().execute();
  expect(entries.filter(({ kind }) => kind.startsWith('mail.'))).toMatchObject([
    { kind: 'mail.service.added', userName: 'Admin', subjectName: 'SMTP', details: {} },
    { kind: 'mail.sender.added', subjectName: 'Atelier Noord (studio@example.com)' },
  ]);
  const everything = JSON.stringify([now, rows, entries, log.map(({ mock }) => mock.calls)]);
  for (const text of [login.password, encodeURIComponent(login.password)]) {
    expect(everything).not.toContain(text);
  }

  server.got.length = 0;
  const { roleId } = (await (await admin('/auth/api/session')).json()).user;
  const invited = await ask(admin, '/users', { email: 'lotte@example.com', roleId });
  expect(invited.emailed).toBe(true);
  expect(server.got).toContain('RCPT TO:<lotte@example.com>');
});

test('saving without a change sends nothing, in any way of typing it', async () => {
  const server = await startMailServer({ login });
  await setUp(fields(server.port));
  const before = await read();
  server.got.length = 0;
  const [user, password] = [login.user, login.password].map(encodeURIComponent);
  const url = `smtp://${user}:${password}@127.0.0.1:${server.port}`;
  for (const same of [fields(server.port), fields(server.port, { password: '' }), { url }]) {
    expect(await saveIt(same)).toEqual({ status: 200 });
  }
  expect(server.got).toEqual([]);
  expect(await read()).toEqual(before);
  // A name does not need a test either.
  const named = await saveIt(fields(server.port, { password: '' }), { name: 'Own server' });
  expect(named).toEqual({ status: 200 });
  expect((await read()).services[0]).toMatchObject({ name: 'Own server' });
  expect(server.got).toEqual([]);
});

test('a test email can go out again without saving anything', async () => {
  const server = await startMailServer({ login });
  await setUp(fields(server.port));
  const before = await read();
  const { id } = before.senders[0];
  server.got.length = 0;
  expect(await ask(admin, `/mail/senders/${id}/test`, {})).toEqual({
    ...{ status: 200, to: 'admin@example.com' },
  });
  expect(server.got).toContain('RCPT TO:<admin@example.com>');
  expect(await read()).toEqual(before);
  expect(await ask(admin, '/mail/senders/nothing/test', {})).toMatchObject({ status: 404 });
  const viewer = await vocator.logInWithRole({ 'mail.view': 'all' });
  expect(await ask(viewer, `/mail/senders/${id}/test`, {})).toMatchObject({ status: 403 });
});

test('an SMTP URL does the same as separate fields', async () => {
  const { port } = await startMailServer({ login });
  const [user, password] = [login.user, login.password].map(encodeURIComponent);
  await setUp({ url: `smtp://${user}:${password}@127.0.0.1:${port}` });
  const { server } = await read();
  expect(server).toMatchObject({ port, user: login.user, security: 'starttls', local: true });
  for (const url of ['http://example.com', 'smtp://example.com?a=b', 'secret text']) {
    const refused = await saveIt({ url });
    expect(refused).toMatchObject({ status: 400, code: 'smtp-url' });
    expect(JSON.stringify(refused)).not.toContain(url);
  }
});

test('without a test email nothing is saved, and the old settings stay in use', async () => {
  const server = await startMailServer({ login });
  const wrong = fields(server.port, { password: 'wrong' });
  expect(await saveIt(wrong)).toMatchObject({ status: 400, code: 'mail-login' });
  expect(await read()).toMatchObject({ services: [], senders: [] });
  expect(await canEmail()).toBe(false);

  await setUp(fields(server.port));
  const before = await read();
  const refusing = await startMailServer({ login, answers: { '.': '550 no' } });
  expect(await saveIt(fields(refusing.port))).toMatchObject({ code: 'mail-refused' });
  const { id, version, service } = before.senders[0];
  const other = { name: 'Other', address: 'other@example.com', service, version };
  // The server that is saved takes this one, so also its password is still the old one.
  expect(await read()).toEqual(before);
  expect(await ask(admin, `/mail/senders/${id}`, other, 'PUT')).toMatchObject({ status: 200 });
  expect(await kindsOfActivity()).toEqual([
    ...['mail.service.added', 'mail.sender.added', 'mail.sender.changed'],
  ]);
});

test('an empty password keeps the saved one, but only for the same server and user', async () => {
  const server = await startMailServer({ login });
  const other = await startMailServer({ login });
  await setUp(fields(server.port));
  const without = (change = {}) => fields(server.port, { password: '', ...change });
  expect(await saveIt(without())).toEqual({ status: 200 });
  for (const change of [
    { port: other.port },
    { host: 'localhost' },
    { security: 'tls' },
    { user: 'someone' },
  ]) {
    expect(await saveIt(without(change))).toMatchObject({ status: 400, code: 'password-needed' });
  }
  expect(other.got).toEqual([]);
  // Without a user there is no login, and the saved password goes.
  const open = await startMailServer();
  await setUp({ ...fields(open.port), user: '', password: '' });
  expect((await read()).server).toMatchObject({ user: '', hasPassword: false });
  expect(open.got.join()).not.toContain('AUTH');
});

test('a mistake says what to do, and not what the server said', async () => {
  const secret = 'the secret answer of the server';
  const { port } = await startMailServer({ login });
  const refusing = (command: string) =>
    startMailServer({ login, answers: { [command]: `550 ${secret}` } });
  const closed = await startMailServer();
  const cases: [string, object][] = [
    ['mail-login', fields(port, { password: 'wrong' })],
    ['mail-address', fields((await refusing('RCPT')).port)],
    ['mail-address', fields((await refusing('MAIL')).port)],
    ['mail-refused', fields((await refusing('.')).port)],
    ['mail-tls', fields(port, { security: 'tls' })],
    // Reaches this computer too, but it does not count as a mail server on it.
    ['mail-tls', fields(closed.port, { host: '0.0.0.0' })],
    ['mail-unreachable', fields(1)],
    ['mail-unreachable', fields(port, { host: 'nothing.invalid' })],
    ['mail-timeout', fields((await startMailServer({ silent: true })).port)],
    ['smtp-host', fields(port, { host: 'http://example.com' })],
    ['smtp-host', fields(port, { host: 'someone@example.com' })],
  ];
  for (const [code, typed] of cases) {
    const answer = await saveIt(typed);
    expect(answer, JSON.stringify(typed)).toMatchObject({ status: 400, code });
    expect(JSON.stringify(answer)).not.toContain(secret);
  }
  expect(await saveIt(fields(port), { sender: { name: '', address: 'x' } })).toMatchObject({
    code: 'bad-sender',
  });
  expect(JSON.stringify(log.map(({ mock }) => mock.calls))).not.toContain(secret);
});

test('there is a limit on test emails', async () => {
  const { port } = await startMailServer({ login });
  for (let count = 0; count < 20; count++) {
    await saveIt(fields(port, { password: 'wrong' }));
  }
  expect(await saveIt(fields(port))).toMatchObject({ status: 429, code: 'too-many-tests' });
});

test('only who may do it, after giving their password', async () => {
  const { port } = await startMailServer({ login });
  await setUp(fields(port));
  const without = await vocator.logInWithRole({ 'users.edit': 'all' });
  const viewer = await vocator.logInWithRole({ 'mail.view': 'all' });
  const editor = await vocator.logInWithRole({ 'mail.view': 'all', 'mail.edit': 'all' });
  expect((await without('/auth/api/mail')).status).toBe(403);
  expect((await read(viewer)).server.host).toBe('127.0.0.1');
  for (const send of [without, viewer]) {
    expect(await saveIt(fields(port), {}, send)).toMatchObject({ code: 'not-allowed' });
  }
  await db
    .updateTable('userSessions')
    .set({ confirmedAt: new Date(0) })
    .execute();
  expect(await saveIt(fields(port), {}, editor)).toMatchObject({ code: 'confirm-password' });
});

test('two administrators cannot overwrite each other', async () => {
  const first = await startMailServer({ login });
  await setUp(fields(first.port));
  let accept = () => {};
  const hold = new Promise<void>((resolve) => (accept = resolve));
  const { port, got } = await startMailServer({ login, hold });
  const save = (name: string) => saveIt(fields(port), { version: 1, name });
  const both = [save('One'), save('Two')];
  // Both are now past the first look at the version.
  await vi.waitFor(() => expect(got.filter((line) => line === '.')).toHaveLength(2));
  accept();
  const answers = await Promise.all(both);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  const winner = sure(answers[0]).status === 200 ? 'One' : 'Two';
  const now = await read();
  expect(now.services).toMatchObject([{ version: 2, name: winner }]);

  // Someone who is late does not even get an email.
  got.length = 0;
  expect(await save('Three')).toMatchObject({ status: 409, code: 'changed-meanwhile' });
  const { id, service } = now.senders[0];
  const json = { ...sender, name: 'Late', service, version: 0 };
  expect(await ask(admin, `/mail/senders/${id}`, json, 'PUT')).toMatchObject({
    code: 'changed-meanwhile',
  });
  expect(got).toEqual([]);
});

test('several senders use one mail service, and each kind of email has its default', async () => {
  const [server, other] = [await startMailServer({ login }), await startMailServer({ login })];
  await setUp(fields(server.port));
  const { services } = await read();
  const news = { name: 'News', address: 'news@example.com', service: services[0].id };
  server.got.length = 0;
  const added = await ask(admin, '/mail/senders', news);
  expect(added).toMatchObject({ status: 200, to: 'admin@example.com' });
  expect(server.got).toContain('MAIL FROM:<news@example.com>');
  const wrong = await ask(admin, '/mail/senders', { ...news, address: 'x' });
  expect(wrong).toMatchObject({ code: 'bad-sender' });

  // Another account of the same kind, with its own first sender.
  const second = await ask(admin, '/mail/services', {
    ...{ kind: 'smtp', name: 'Second', typed: fields(other.port) },
    sender: { name: 'Shop', address: 'shop@example.com' },
  });
  expect(second.status).toBe(200);
  const now = await read();
  const [first, , shop] = now.senders;
  expect(now.senders.map(({ address }: { address: string }) => address)).toEqual([
    ...['studio@example.com', 'news@example.com', 'shop@example.com'],
  ]);
  expect(now.defaults).toMatchObject({ marketing: first.id, service: first.id, version: 0 });

  const choose = (marketing: string, service: string, version: number) =>
    ask(admin, '/mail/defaults', { marketing, service, version }, 'PUT');
  expect(await choose(added.id, 'nobody', 0)).toMatchObject({ code: 'no-sender' });
  expect((await choose(added.id, shop.id, 0)).status).toBe(200);
  expect(await choose(first.id, shop.id, 0)).toMatchObject({ code: 'changed-meanwhile' });
  const details = await db
    .selectFrom('activity')
    .select(['subjectName', 'details'])
    .where('kind', '=', 'mail.sender.default')
    .orderBy('id')
    .execute();
  expect(details).toEqual([
    { subjectName: 'News (news@example.com)', details: { for: 'marketing' } },
    { subjectName: 'Shop (shop@example.com)', details: { for: 'service' } },
  ]);

  // Vocator's own emails are service emails.
  server.got.length = 0;
  other.got.length = 0;
  await vocator.browser()('/auth/api/auth/request-password-reset', {
    json: { email: 'admin@example.com' },
  });
  await vi.waitFor(() => expect(other.got).toContain('MAIL FROM:<shop@example.com>'));
  expect(server.got).toEqual([]);
});

test('what is in use cannot be deleted, and nothing stays of what is', async () => {
  const server = await startMailServer({ login });
  await setUp(fields(server.port));
  const { services, senders } = await read();
  const remove = (path: string) => ask(admin, `/mail/${path}`, {}, 'DELETE');
  const [service, first] = [services[0].id, senders[0].id];
  expect(await remove(`services/${service}`)).toMatchObject({ status: 409, code: 'service-used' });
  expect(await remove(`senders/${first}`)).toMatchObject({ status: 409, code: 'sender-default' });

  const news = await ask(admin, '/mail/senders', {
    ...sender,
    address: 'news@example.com',
    service,
  });
  const email = await ask(admin, '/emails', { name: 'With a sender' });
  await db
    .updateTable('emails')
    .set({ draft: sql`draft || jsonb_build_object('sender', ${news.id}::text)` })
    .where('id', '=', email.id)
    .execute();
  const seen = (await read()).senders.map(({ emails }: { emails: number }) => emails);
  expect(seen).toEqual([0, 1]);
  // The email comes from the default after this.
  expect((await remove(`senders/${news.id}`)).status).toBe(200);
  expect((await ask(admin, `/emails/${email.id}/test`, { to: 'ada@example.com' })).status).toBe(
    200,
  );
  await vi.waitFor(() => expect(server.got.at(-1)).toBeDefined());
  expect(server.got.filter((line) => line.startsWith('MAIL FROM')).at(-1)).toBe(
    'MAIL FROM:<studio@example.com>',
  );

  // One that nobody uses can change without a test email, and go.
  await db.updateTable('mailSenders').set({ service: null }).execute();
  server.got.length = 0;
  expect(await saveIt(fields(server.port, { user: 'new', password: 'new' }))).toEqual({
    status: 200,
  });
  expect(server.got).toEqual([]);
  expect((await remove(`services/${service}`)).status).toBe(200);
  const left = await db.selectFrom('settings').select('name').execute();
  expect(left.map(({ name }) => name)).not.toContain(`mail.${service}`);
});

/** Starts again on the same database, as after a change of .env. */
async function restart(env: Env, secret = testSecret) {
  const next = await startVocator({ db, env, secret });
  const send = await next.logInAsAdmin();
  await confirm(send);
  return { next, send };
}

test('what is in .env goes first, next to what was saved', async () => {
  const [saved, inEnv] = [await startMailServer({ login }), await startMailServer()];
  await setUp(fields(saved.port));
  const SMTP_URL = `smtp://127.0.0.1:${inEnv.port}`;

  const { next, send } = await restart({ SMTP_URL, MAIL_FROM: 'Env <env@example.com>' });
  const now = await read(send);
  expect(now).toMatchObject({
    services: [
      { id: 'env', inEnv: true, saved: { port: inEnv.port, hasPassword: false } },
      { inEnv: false, saved: { port: saved.port } },
    ],
    senders: [
      { id: 'env', name: 'Env', address: 'env@example.com', service: 'env', inEnv: true },
      { ...sender, inEnv: false },
    ],
    defaults: { marketing: 'env', service: 'env' },
    canMoveEnvSender: false,
  });
  const typed = { name: '', typed: fields(saved.port), version: 0 };
  for (const [path, json, method] of [
    ['services/env', typed, 'PUT'],
    ['services/env', {}, 'DELETE'],
    ['senders/env', { service: now.services[1].id, version: 0 }, 'PUT'],
    ['senders/env', {}, 'DELETE'],
  ] as const) {
    expect(await ask(send, `/mail/${path}`, json, method)).toMatchObject({ code: 'set-in-env' });
  }
  // Another sender can use the one in .env too.
  const more = { name: '', address: 'more@example.com', service: 'env' };
  expect((await ask(send, '/mail/senders', more)).status).toBe(200);
  expect(inEnv.got).toContain('MAIL FROM:<more@example.com>');
  saved.got.length = 0;
  await next.browser()('/auth/api/auth/request-password-reset', {
    json: { email: 'admin@example.com' },
  });
  await vi.waitFor(() => expect(inEnv.got).toContain('MAIL FROM:<env@example.com>'));
  expect(saved.got).toEqual([]);
  next.stop();

  const back = await restart({ SMTP_URL: '', MAIL_FROM: '' });
  const without = await read(back.send);
  expect(without.services).toMatchObject([{ saved: { port: saved.port } }]);
  expect(without.senders).toHaveLength(2);
  expect(without.defaults.service).toBe(without.senders[0].id);
  back.next.stop();
  await expect(startVocator({ db, env: { SMTP_URL: 'mail.example.com' } })).rejects.toThrow(
    'SMTP_URL',
  );
});

test('a sender in .env goes with a mail server that was saved', async () => {
  const [server, other] = [await startMailServer({ login }), await startMailServer({ login })];
  const { next, send } = await restart({ MAIL_FROM: 'env@example.com' });
  const typed = fields(server.port);
  expect(await saveIt(typed, { sender: undefined }, send)).toMatchObject({ status: 200 });
  expect(server.got).toContain('MAIL FROM:<env@example.com>');
  expect(await read(send)).toMatchObject({
    canMoveEnvSender: true,
    senders: [{ id: 'env', inEnv: true, version: 1 }],
  });
  // Later it can go with another one, but its address stays the one in .env.
  const { id } = await ask(send, '/mail/services', {
    ...{ kind: 'smtp', typed: fields(other.port), sender },
  });
  const change = { service: id, name: 'No', address: 'no@example.com', version: 1 };
  expect((await ask(send, '/mail/senders/env', change, 'PUT')).status).toBe(200);
  expect(other.got).toContain('MAIL FROM:<env@example.com>');
  expect((await read(send)).senders[0]).toMatchObject({ address: 'env@example.com', service: id });
  next.stop();
  await signIn();
  expect((await read()).senders).toMatchObject([sender]);
});

test('after a new SECRET email keeps working, and without the old one the page says so', async () => {
  const server = await startMailServer({ login });
  await setUp(fields(server.port));
  const [second, third] = ['b'.repeat(32), 'c'.repeat(32)];
  const first = await restart({}, `2:${second},1:${testSecret}`);
  first.next.stop();
  const next = await restart({}, `2:${second}`);
  const again = await saveIt(fields(server.port, { password: '' }), {}, next.send);
  expect(again).toMatchObject({ status: 200 });
  next.next.stop();

  const lost = await restart({}, `3:${third}`);
  expect(await read(lost.send)).toMatchObject({ services: [{ broken: true }] });
  expect(await canEmail(lost.next)).toBe(false);
  expect(await saveIt(fields(server.port), {}, lost.send)).toMatchObject({ status: 200 });
  expect(await read(lost.send)).toMatchObject({
    ...{ services: [{ broken: false }], server: { hasPassword: true } },
  });
  lost.next.stop();
});

const keys = {
  region: 'eu-central-1',
  keyId: 'AKIDEXAMPLE000000',
  secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};
const ses = { kind: 'ses' };

test('Amazon SES counts once it sent the test email, and its secret stays on the server', async () => {
  const amazon = await startProvider();
  await setUp(keys, ses);
  expect(await canEmail()).toBe(true);
  const now = await read();
  const { secret, ...open } = keys;
  expect(now).toMatchObject({
    ...{ ses: open, services: [{ kind: 'ses', broken: false, gone: false }] },
  });
  const rows = await db.selectFrom('settings').selectAll().execute();
  const entries = await db.selectFrom('activity').selectAll().execute();
  const calls = log.map(({ mock }) => mock.calls);
  expect(JSON.stringify([now, rows, entries, calls])).not.toContain(secret);

  // Without a change there is no email, also when someone types the same secret again.
  amazon.got.length = 0;
  for (const same of [{ ...open, secret: '' }, keys]) {
    expect(await saveIt(same, ses)).toEqual({ status: 200 });
  }
  expect(amazon.got).toEqual([]);
  expect(await read()).toEqual(now);

  // Empty keeps it, but only with the same key in the same region.
  expect(await saveIt({ ...open, secret: '' }, ses)).toEqual({ status: 200 });
  for (const change of [{ region: 'us-east-1' }, { keyId: 'AKIDEXAMPLE000001' }]) {
    const answer = await saveIt({ ...open, ...change, secret: '' }, ses);
    expect(answer).toMatchObject({ status: 400, code: 'secret-needed:secret' });
  }
  // Nobody can send the key to another address.
  for (const region of ['evil.example.com/', 'eu-central-1.evil.com#', 'x@evil-1', '']) {
    const answer = await saveIt({ ...keys, region }, ses);
    expect(answer).toMatchObject({ status: 400, code: 'check-setting:region' });
  }
  expect(amazon.got).toEqual([]);
});

test('Mailjet goes next to Amazon SES, and each keeps its own key', async () => {
  const amazon = await startProvider();
  expect(await saveIt(keys, ses)).toMatchObject({ status: 200 });
  amazon.stop();
  const provider = await startProvider({ body: { Messages: [{ Status: 'success' }] } });
  const own = { key: 'a1'.repeat(16), secret: 'b2'.repeat(16) };
  const service = { kind: 'mailjet' };
  await setUp(own, service);
  const now = await read();
  expect(now).toMatchObject({ mailjet: { key: own.key } });
  expect(now.ses.keyId).toBe(keys.keyId);
  const rows = await db.selectFrom('settings').selectAll().execute();
  expect(JSON.stringify([now, rows, log.map(({ mock }) => mock.calls)])).not.toContain(own.secret);

  // Without a change it sends nothing.
  for (const same of [{ ...own, secret: '' }, own]) {
    expect(await saveIt(same, service)).toEqual({ status: 200 });
  }
  expect(provider.got).toHaveLength(1);
  const other = await saveIt({ key: 'c3'.repeat(16), secret: '' }, service);
  expect(other).toMatchObject({ code: 'secret-needed:secret' });
  expect(provider.got).toHaveLength(1);
});

test('Amazon SES in .env goes before a mail server that was saved', async () => {
  const [server, amazon] = [await startMailServer({ login }), await startProvider()];
  await setUp(fields(server.port));
  const inEnv = {
    SES_REGION: keys.region,
    SES_ACCESS_KEY_ID: keys.keyId,
    SES_SECRET_ACCESS_KEY: keys.secret,
    MAIL_FROM: 'env@example.com',
  };
  const { next, send } = await restart(inEnv);
  const seen = await read(send);
  expect(seen).toMatchObject({
    services: [
      { id: 'env', kind: 'ses', inEnv: true },
      { kind: 'smtp', inEnv: false },
    ],
    ses: { keyId: keys.keyId },
  });
  expect(JSON.stringify(seen)).not.toContain(keys.secret);
  server.got.length = 0;
  await next.browser()('/auth/api/auth/request-password-reset', {
    json: { email: 'admin@example.com' },
  });
  await vi.waitFor(() => expect(amazon.got).toHaveLength(1));
  expect(sure(amazon.got[0]).body.FromEmailAddress).toBe('env@example.com');
  expect(server.got).toEqual([]);
  next.stop();
  await signIn();
  expect(await read()).toMatchObject({
    ...{ services: [{ kind: 'smtp' }], server: { port: server.port } },
  });
});

test('the frequency limit is off at first, and .env wins', async () => {
  expect((await read()).limit).toEqual({ emails: 0, days: 7, version: 0, inEnv: false });
  const save = (emails: string, days: string, version = 0, send = admin) =>
    ask(send, '/mail/limit', { emails, days, version }, 'PUT');
  for (const wrong of ['101', '1.5', '-1', 'two', '']) {
    expect(await save(wrong, '7')).toMatchObject({ status: 400, code: 'bad-limit-emails' });
  }
  for (const wrong of ['0', '366', '']) {
    expect(await save('2', wrong)).toMatchObject({ status: 400, code: 'bad-limit-days' });
  }
  expect((await save('2', '30')).status).toBe(200);
  const { limit } = await read();
  expect(limit).toMatchObject({ emails: 2, days: 30 });
  expect(await save('3', '30')).toMatchObject({ status: 409, code: 'changed-meanwhile' });
  const changes = db.selectFrom('activity').select('details').where('kind', '=', 'mail.limit');
  expect(await changes.execute()).toEqual([{ details: { emails: '2', days: '30' } }]);

  await expect(restart({ MAIL_LIMIT_EMAILS: '3' })).rejects.toThrow('Set MAIL_LIMIT_DAYS too');
  const { next, send } = await restart({ MAIL_LIMIT_EMAILS: '3', MAIL_LIMIT_DAYS: '14' });
  expect((await read(send)).limit).toMatchObject({ emails: 3, days: 14, inEnv: true });
  expect(await save('4', '7', limit.version, send)).toMatchObject({ code: 'set-in-env' });
  next.stop();
});

test('the sending speed is a setting of its own, and .env wins', async () => {
  expect((await read()).pace).toEqual({ perSecond: 10, version: 0, inEnv: false });
  const save = (perSecond: string, version = 0, send = admin) =>
    ask(send, '/mail/pace', { perSecond, version }, 'PUT');
  for (const wrong of ['0', '1001', '2.5', '-1', 'fast', '']) {
    expect(await save(wrong)).toMatchObject({ status: 400, code: 'bad-pace' });
  }
  expect((await save('25')).status).toBe(200);
  const { pace } = await read();
  expect(pace).toMatchObject({ perSecond: 25, inEnv: false });
  expect(await save('30')).toMatchObject({ status: 409, code: 'changed-meanwhile' });
  const changes = db.selectFrom('activity').select('details').where('kind', '=', 'mail.pace');
  expect(await changes.execute()).toEqual([{ details: { from: '10', to: '25' } }]);

  const { next, send } = await restart({ MAIL_PER_SECOND: '3' });
  expect((await read(send)).pace).toMatchObject({ perSecond: 3, inEnv: true });
  expect(await save('30', pace.version, send)).toMatchObject({ code: 'set-in-env' });
  next.stop();
});
