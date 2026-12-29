import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect as connectTo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { normalRange, readAddressesEnv } from './addresses.ts';
import { connect } from './database.ts';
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
mkdirSync(join(webDir, 'assets'));
writeFileSync(join(webDir, 'assets/logo.svg'), '<svg/>');

const home = '198.51.100.7';
const elsewhere = '192.0.2.99';

let vocator: Awaited<ReturnType<typeof startVocator>>;
/** Another copy of Vocator, on the same database. */
let second: typeof vocator;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db, webDir });
  second = await startVocator({ db, webDir });
  const send = await vocator.logInAsAdmin();
  admin = (path, init) => send(path, { ...init, headers: { ...from(home), ...init?.headers } });
});

afterAll(async () => {
  vocator.stop();
  second.stop();
  rmSync(webDir, { recursive: true });
  await drop();
});

const from = (address: string) => ({ 'X-Forwarded-For': address });
const asPage = { accept: 'text/html' };

interface Change {
  on?: boolean;
  source?: string;
  allowed?: { address: string; name?: string }[];
}

const read = async (send = admin, headers = {}) =>
  (await send('/auth/api/addresses', { headers })).json();

/** Changes the settings as the screen does: with all of them, and the version it saw. */
async function change(change: Change, headers = {}, send = admin) {
  const now = await read(send, headers);
  return send('/auth/api/addresses', { method: 'PUT', json: { ...now, ...change }, headers });
}

const codeOf = async (response: Response) => `${response.status} ${(await response.json()).code}`;

beforeEach(async () => {
  // Through Vocator, so it does not remember the settings of the test before.
  const reset = { on: false, source: 'x-forwarded-for', allowed: [] };
  expect((await change(reset)).status).toBe(200);
  await db.deleteFrom('activity').execute();
});

const homeOnly: Change = { on: true, allowed: [{ address: home, name: 'Home' }] };

async function switchOn(settings = homeOnly) {
  const response = await change(settings);
  expect(response.status, await response.clone().text()).toBe(200);
}

test('the list is off by default, and lets everyone open the login', async () => {
  const visitor = vocator.browser();
  expect((await visitor('/auth/login', { headers: asPage })).status).toBe(200);
  expect(await read()).toMatchObject({ on: false, allowed: [], address: home, listed: false });
});

test('someone who is not on the list gets nothing under /auth, and everything else', async () => {
  await switchOn();
  const send = vocator.browser();
  const tries: [string, RequestInit & { json?: unknown }][] = [
    ['/auth', {}],
    ['/auth/', {}],
    ['/auth/login', {}],
    ['/auth/choose-password', {}],
    ['/auth?to=/auth/login', {}],
    ['/auth/api/session', {}],
    ['/auth/api/auth/passkey/generate-authenticate-options', {}],
    ['/auth/api/auth/sign-in/email', { json: { email: 'admin@example.com', password } }],
    ['/auth/api/link', { json: { token: 'x' } }],
    ['/auth/api/setup', { json: {} }],
    ['/auth/api/plugins/hello/greetings', {}],
    ['/auth/plugin-files/hello/index.js', {}],
    ['/auth/api/nothing', {}],
    ['/auth/login', { method: 'HEAD' }],
    ['/auth/login', { method: 'OPTIONS' }],
    ['/auth/api/session', { method: 'OPTIONS' }],
    ['/auth/api/users', { method: 'DELETE' }],
  ];
  for (const [path, init] of tries) {
    const response = await send(path, init);
    expect(response.status, `${init.method} ${path}`).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    if (init.method !== 'HEAD') {
      expect((await response.json()).code).toBe('address-refused');
    }
  }

  expect((await send('/api/health')).status).toBe(200);
  expect((await send('/assets/logo.svg')).status).toBe(200);
  expect((await send('/setup', { headers: asPage })).status).toBe(404);
  expect((await send('/', { headers: asPage, redirect: 'manual' })).headers.get('location')).toBe(
    '/auth',
  );
  expect((await send('/', { headers: asPage })).status).toBe(403);
});

test('other ways to write /auth do not get around the list', async () => {
  await switchOn();
  const { hostname, port } = new URL(vocator.publicUrl);
  /** `fetch` tidies an address up, so this sends it as it is. */
  const status = (path: string, method = 'GET') =>
    new Promise<number>((resolve, reject) => {
      const socket = connectTo(Number(port), hostname);
      let answer = '';
      socket.on('error', reject);
      socket.on('data', (data) => (answer += data));
      socket.on('end', () => resolve(Number(answer.split(' ')[1])));
      const lines = [`${method} ${path} HTTP/1.1`, 'Host: vocator', 'Accept: text/html'];
      socket.write([...lines, 'Connection: close', '', ''].join('\r\n'));
    });
  const { publicUrl } = vocator;
  for (const path of ['/AUTH', '/Auth/Login', '/auth//login', '/auth/../auth/login']) {
    expect(await status(path), path).toBe(403);
  }
  for (const path of [`${publicUrl}/auth/login`, '/AUTH/API/session', '/auth/%2e%2e/setup']) {
    expect(await status(path), path).toBe(403);
  }
  // Nothing answers at these, with or without a list.
  const strange = ['//auth/login', '/./auth/login', '/auth%2flogin', '/%61uth/login', '/x/../auth'];
  for (const path of [...strange, '/%2e/auth/login', '/assets/../auth/login', '/auth;/login']) {
    expect(await status(path), path).toBe(404);
  }
  expect(await status('/auth/login', 'HEAD')).toBe(403);
});

test('the page says in the language of the browser which address was refused', async () => {
  await switchOn();
  const open = async (language: string) => {
    const headers = { ...asPage, ...from('2001:DB8:0::5'), 'Accept-Language': language };
    const response = await vocator.browser()('/auth/settings/users', { headers });
    expect(response.status).toBe(403);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    return response.text();
  };
  const english = await open('en-GB,en;q=0.9,nl;q=0.5');
  expect(english).toContain('<html lang="en">');
  expect(english).toContain('2001:db8::5');
  expect(english).toContain('Ask an administrator');
  expect(await open('nl-NL,nl;q=0.9')).toContain('Vraag een beheerder');
  expect(await open('fr')).toContain('Ask an administrator');
});

test('a session that was already there is refused too, also the one of an administrator', async () => {
  const other = vocator.browser();
  const json = { email: 'admin@example.com', password };
  await other('/auth/api/auth/sign-in/email', { json });
  await skipSecondStep(db, json.email);
  expect((await other('/auth/api/users')).status).toBe(200);
  await switchOn();
  expect(await codeOf(await other('/auth/api/users'))).toBe('403 address-refused');
  expect((await other('/auth', { headers: asPage })).status).toBe(403);
  // With the cookies of someone on the list it is no different.
  const stolen = await admin('/auth/api/addresses', { headers: from(elsewhere) });
  expect(await codeOf(stolen)).toBe('403 address-refused');
  expect((await other('/auth/api/users', { headers: from(home) })).status).toBe(200);
});

test('making up a header does not help', async () => {
  await switchOn();
  const send = vocator.browser();
  const status = async (headers: Record<string, string>) =>
    (await send('/auth/api/session', { headers })).status;
  // The web server adds the last one.
  expect(await status(from(`${home}, ${elsewhere}`))).toBe(403);
  expect(await status(from(`${home},${elsewhere}`))).toBe(403);
  expect(await status({ 'x-FORWARDED-for': `${elsewhere}, ${home}` })).toBe(200);
  // Not an address, so what counts is the connection, and not what comes before it.
  for (const value of [`${home}, `, `${home}, unknown`, `${home}:80`, `for=${home}`, `"${home}"`]) {
    expect(await status(from(value)), value).toBe(403);
  }
  // Headers that nobody chose, and the one that Vocator uses itself.
  const others = ['CF-Connecting-IP', 'X-Real-IP', 'Forwarded', 'X-Client-IP', 'Vocator-Visitor'];
  for (const name of others) {
    expect(await status({ ...from(elsewhere), [name]: home }), name).toBe(403);
  }
});

test('ranges, and IPv4 that is written as IPv6', async () => {
  const allowed = ['198.51.100.0/25', '2001:db8:1::/48', '::ffff:192.0.2.0/124', '::/64'];
  await switchOn({ on: true, allowed: allowed.map((address) => ({ address })) });
  expect((await read()).allowed.map(({ address }: { address: string }) => address)).toEqual([
    '198.51.100.0/25',
    '2001:db8:1::/48',
    '192.0.2.0/28',
    '::/64',
  ]);
  const send = vocator.browser();
  const status = async (address: string) =>
    (await send('/auth/api/session', { headers: from(address) })).status;
  const inside = ['198.51.100.127', '::ffff:198.51.100.1', '::FFFF:c633:6401', '192.0.2.15'];
  for (const address of [...inside, '2001:db8:1:ffff::1', '2001:DB8:0001::']) {
    expect(await status(address), address).toBe(200);
  }
  // Without care, ::/64 would let in all of IPv4.
  for (const address of ['198.51.100.128', '192.0.2.16', '2001:db8:2::1', '203.0.113.1']) {
    expect(await status(address), address).toBe(403);
  }
});

test.each([
  ['192.0.2.7', '192.0.2.7'],
  ['192.0.2.7/32', '192.0.2.7'],
  ['0.0.0.0/0', '0.0.0.0/0'],
  ['2001:DB8:0:0::1', '2001:db8::1'],
  ['2001:db8::/32', '2001:db8::/32'],
  ['::ffff:192.0.2.0/120', '192.0.2.0/24'],
])('%s is saved as %s', (typed, saved) => expect(normalRange(typed)).toBe(saved));

test.each([
  ...['', 'office', '192.0.2', '192.0.2.256', '192.0.2.07', '192.0.2.0/33', '192.0.2.0/-1'],
  ...['192.0.2.0/', '192.0.2.0/2x', '192.0.2.0/24/24', '192.0.2.0/255.255.255.0', '192.0.2.*'],
  ...['2001:db8::/129', '2001:db8::1::', '::ffff:0.0.0.0/90', '192.0.2.1-192.0.2.9', '1e3/8'],
])('"%s" is not an address or a range', (typed) => {
  expect(() => normalRange(typed)).toThrow('not an IP address');
});

test.each(['192.0.2.7/24', '192.0.2.128/24', '2001:db8::1/64', '2001:db8:0:1::/48', '1.0.0.0/0'])(
  'the range %s does not begin with its first address',
  (typed) => expect(() => normalRange(typed)).toThrow('first address'),
);

test('the server refuses input that is not right', async () => {
  const add = async (...addresses: string[]) =>
    codeOf(await change({ allowed: addresses.map((address) => ({ address })) }));
  expect(await add('office')).toBe('400 bad-address');
  expect(await add('192.0.2.7/24')).toBe('400 range-start');
  expect(await add('192.0.2.7', '::ffff:192.0.2.7')).toBe('409 address-twice');
  expect(await codeOf(await change({ source: 'x real ip' }))).toBe('400 check-input');
  expect(await codeOf(await change({ source: '' }))).toBe('400 check-input');
  expect((await read()).allowed).toEqual([]);
});

test('a range that lets in about everyone gets a warning', async () => {
  const ranges = ['0.0.0.0/0', '128.0.0.0/1', '::/0', '2000::/3', '10.0.0.0/8', '2001:db8::/32'];
  await change({ allowed: ranges.map((address) => ({ address })) });
  const wide = (await read()).allowed.filter((one: { wide: boolean }) => one.wide);
  expect(wide.map(({ address }: { address: string }) => address)).toEqual(ranges.slice(0, 4));
});

test('administrators cannot keep themselves out', async () => {
  const own = '409 own-address';
  expect(await codeOf(await change({ on: true }))).toBe(own);
  const others = [{ address: elsewhere }];
  expect(await codeOf(await change({ on: true, allowed: others }))).toBe(own);
  await switchOn();
  expect(await codeOf(await change({ allowed: others }))).toBe(own);
  expect(await codeOf(await change({ allowed: [] }))).toBe(own);
  // Another header gives another address, so that one counts.
  const bySource = '409 own-address-source';
  expect(await codeOf(await change({ source: 'connection' }))).toBe(bySource);
  expect(await codeOf(await change({ source: 'cf-connecting-ip' }))).toBe(bySource);
  const headerOfOther = { 'X-Real-IP': elsewhere };
  expect(await codeOf(await change({ source: 'x-real-ip' }, headerOfOther))).toBe(bySource);
  expect(await read()).toMatchObject({ on: true, source: 'x-forwarded-for', listed: true });

  expect((await change({ source: 'X-Real-IP' }, { 'X-Real-IP': home })).status).toBe(200);
  expect(await codeOf(await admin('/auth/api/session'))).toBe('403 address-refused');
  const headers = { 'X-Real-IP': home };
  expect((await admin('/auth/api/session', { headers })).status).toBe(200);
  expect((await change({ on: false }, headers)).status).toBe(200);
});

test('the screen can ask what each header gives', async () => {
  const headers = { 'CF-Connecting-IP': `${home}, ::ffff:192.0.2.1`, 'X-Wrong': 'office' };
  const seen = async (name: string) =>
    (await (await admin(`/auth/api/addresses/seen/${name}`, { headers })).json()).address;
  expect(await seen('x-forwarded-for')).toBe(home);
  expect(await seen('CF-Connecting-IP')).toBe('192.0.2.1');
  for (const name of ['x-wrong', 'x-missing', 'constructor', 'set-cookie']) {
    expect(await seen(name), name).toBe(null);
  }
  expect((await read()).connection).toBe('127.0.0.1');
});

test('login limits, the activity log and the devices all use the chosen address', async () => {
  const chosen = '2001:db8::77';
  const headers = { ...from(elsewhere), 'CF-Connecting-IP': chosen };
  await change({ source: 'cf-connecting-ip' });
  await db.deleteFrom('activity').execute();
  const link = await admin('/auth/api/users', {
    json: { email: 'ada@example.com', roleId: (await adminRole()).id },
  });
  const token = new URL((await link.json()).link).hash.slice(1);
  const ada = vocator.browser();
  await ada('/auth/api/link/use', { json: { token, password, name: 'Ada Vos' }, headers });
  const json = { email: 'ada@example.com', password };
  await ada('/auth/api/auth/sign-in/email', { json, headers });
  // Also when a visitor sends the header that Vocator uses itself.
  await ada('/auth/api/auth/sign-in/email', {
    json,
    headers: { ...headers, 'Vocator-Visitor': home, 'X-Client-IP': home },
  });

  const kinds = ['user.joined', 'user.changed', 'login.in'];
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'address'])
    .where('kind', 'in', kinds)
    .execute();
  expect(new Set(entries.map(({ kind }) => kind)).size).toBe(3);
  expect(new Set(entries.map(({ address }) => address))).toEqual(new Set([chosen]));
  const sessions = await db
    .selectFrom('userSessions')
    .innerJoin('users', 'users.id', 'userId')
    .select('ipAddress')
    .where('email', '=', 'ada@example.com')
    .execute();
  expect(new Set(sessions.map(({ ipAddress }) => ipAddress))).toEqual(new Set([chosen]));

  const guess = async (last: number) =>
    (
      await vocator.browser()('/auth/api/auth/sign-in/email', {
        json: { email: `nobody${last}@example.com`, password },
        headers: { ...from(`192.0.2.${last}`), 'CF-Connecting-IP': '203.0.113.200' },
      })
    ).status;
  for (let last = 0; last < 20; last++) {
    expect(await guess(last)).toBe(401);
  }
  expect(await guess(20)).toBe(429);
});

const adminRole = () =>
  db.selectFrom('roles').select('id').where('admin', '=', true).executeTakeFirstOrThrow();

test('only administrators can see and change it, with a recent password', async () => {
  const send = await vocator.logInWithRole({ 'users.view': 'all', 'activity.view': 'all' });
  const json = { version: 1, on: false, source: 'connection', allowed: [] };
  expect(await codeOf(await send('/auth/api/addresses'))).toBe('403 not-allowed');
  expect(await codeOf(await send('/auth/api/addresses', { method: 'PUT', json }))).toBe(
    '403 not-allowed',
  );
  expect((await vocator.browser()('/auth/api/addresses')).status).toBe(401);

  await sql`update user_sessions set confirmed_at = now() - interval '16 minutes'`.execute(db);
  expect(await codeOf(await change({ on: false }))).toBe('403 confirm-password');
  expect((await admin('/auth/api/session/confirm', { json: { password } })).status).toBe(200);
  expect((await change({ on: false })).status).toBe(200);
});

test('of two administrators at the same moment, one is asked to look again', async () => {
  const now = await read();
  const add = (address: string) =>
    admin('/auth/api/addresses', {
      method: 'PUT',
      json: { ...now, allowed: [{ address }] },
    });
  const answers = await Promise.all([add('192.0.2.1'), add('192.0.2.2'), add('192.0.2.3')]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
  const refused = sure(answers.find(({ status }) => status === 409));
  expect(await codeOf(refused)).toBe('409 changed-meanwhile');
  expect((await read()).allowed).toHaveLength(1);
});

test('every change is in the activity log, and refused visitors are not', async () => {
  await switchOn({ on: true, allowed: [{ address: home, name: 'Home' }, { address: elsewhere }] });
  await vocator.browser()('/auth/login', { headers: asPage });
  await change({ allowed: [{ address: home, name: 'Office' }] });
  await change({});
  await change({ on: false, source: 'connection' });
  const rows = await db.selectFrom('activity').selectAll().orderBy('at').orderBy('id').execute();
  const by = { userName: 'Admin', address: home };
  expect(rows).toMatchObject([
    { kind: 'access.list', details: { added: `${home} (Home), ${elsewhere}` }, ...by },
    { kind: 'access.on', details: {}, ...by },
    {
      kind: 'access.list',
      details: { added: `${home} (Office)`, removed: `${home} (Home), ${elsewhere}` },
      ...by,
    },
    { kind: 'access.source', details: { source: ['x-forwarded-for', 'connection'] }, ...by },
    { kind: 'access.off', details: {}, ...by },
  ]);
});

const run = (...args: string[]) => runWith({}, ...args);
const runWith = (env: Record<string, string>, ...args: string[]) =>
  new Promise<string>((resolve) =>
    execFile(
      process.execPath,
      [join(import.meta.dirname, 'cli.ts'), ...args],
      { env: { ...process.env, DATABASE_URL: url, PUBLIC_URL: vocator.publicUrl, ...env } },
      (_error, stdout, stderr) => resolve(stdout + stderr),
    ),
  );

const command = (...args: string[]) => run('ip-list:disable', ...args);

test('--help explains a command and does nothing else', async () => {
  expect(await run('start', '--help')).toContain('Starts Vocator, and keeps running');
  for (const name of ['--help', 'plugin:list', 'plugin:add', 'plugin:remove']) {
    expect(await run(name, '--help')).toContain('vocator plugin:add <npm package');
  }
});

test('a command on the server lets everyone in again, also in a copy that keeps running', async () => {
  await switchOn();
  const send = second.browser();
  await vi.waitFor(async () => expect((await send('/auth/api/session')).status).toBe(403), 4000);
  expect(await command('--help')).toContain('ip-list:disable');
  expect((await read()).on).toBe(true);
  await db.deleteFrom('activity').execute();

  expect(await command()).toContain('Every IP address can open Vocator');
  await vi.waitFor(async () => expect((await send('/auth/api/session')).status).toBe(200), 4000);
  expect(await read()).toMatchObject({ on: false, allowed: [{ address: home }] });
  expect(await db.selectFrom('activity').select(['kind', 'userName']).execute()).toEqual([
    { kind: 'access.off', userName: null },
  ]);
  expect(await command()).toContain('already off');
});

test('what is in .env wins, and cannot be changed in Vocator', async () => {
  const own = await createTestDatabase();
  onTestFinished(own.drop);
  const saved = {
    on: false,
    source: 'x-forwarded-for',
    allowed: [{ address: home, name: 'Home' }],
  };
  await own.db
    .updateTable('settings')
    .set({ value: saved })
    .where('name', '=', 'addresses')
    .execute();
  const env = { IP_LIST: 'on', IP_LIST_ADDRESSES: ' 192.0.2.0/24, 2001:DB8::1, 203.0.113.0/24 ' };
  const strict = await startVocator({ db: own.db, webDir, env });
  onTestFinished(strict.stop);
  const send = await strict.logInAsAdmin();
  const status = async (address: string) =>
    (await strict.browser()('/auth/api/session', { headers: from(address) })).status;
  expect(await status(elsewhere)).toBe(200);
  expect(await status(home)).toBe(403);
  expect(await read(send, from(elsewhere))).toMatchObject({
    ...{ on: true, source: 'x-forwarded-for', listed: true },
    allowed: [
      { address: '192.0.2.0/24' },
      { address: '2001:db8::1' },
      { address: '203.0.113.0/24' },
    ],
    inEnv: { on: true, source: false, allowed: true },
  });
  expect(await codeOf(await change({ on: false }, from(elsewhere), send))).toBe('409 set-in-env');
  expect(await codeOf(await change({ allowed: [] }, from(elsewhere), send))).toBe('409 set-in-env');

  // The header is not in .env, so that one can change. What was saved stays under what is in .env.
  const both = { ...from(elsewhere), 'X-Real-IP': elsewhere };
  expect((await change({ source: 'x-real-ip' }, both, send)).status).toBe(200);
  const row = own.db.selectFrom('settings').select('value').where('name', '=', 'addresses');
  expect((await row.executeTakeFirstOrThrow()).value).toEqual({ ...saved, source: 'x-real-ip' });
});

test('Vocator does not start with a mistake in .env', async () => {
  const mistakes = [
    [{ IP_LIST: 'yes' }, 'IP_LIST has to be on or off.'],
    [{ IP_LIST_ADDRESSES: '192.0.2.7, office' }, /^IP_LIST_ADDRESSES has to be IP addresses/],
    [{ IP_LIST_ADDRESSES: '192.0.2.7, 192.0.2.7' }, /^IP_LIST_ADDRESSES has to be IP addresses/],
    [{ IP_ADDRESS_HEADER: 'X Real' }, /^IP_ADDRESS_HEADER has to be the name of a header/],
  ] as const;
  for (const [env, message] of mistakes) {
    expect(() => readAddressesEnv(env)).toThrow(message);
  }
  expect(readAddressesEnv({ IP_LIST: '', IP_ADDRESS_HEADER: 'CF-Connecting-IP' })).toEqual({
    source: 'cf-connecting-ip',
  });
});

test('the command says when the list is on in .env', async () => {
  await switchOn();
  expect(await runWith({ IP_LIST: 'on' }, 'ip-list:disable')).toContain('Take IP_LIST out');
  await vi.waitFor(async () => expect((await read()).on).toBe(false), 4000);
});

test('without the database or its settings nobody gets in, on the list or not', async () => {
  await switchOn();
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => quiet.mockRestore());
  const own = connect(url);
  const broken = await startVocator({ db: own, webDir });
  onTestFinished(broken.stop);
  const send = broken.browser();
  const status = async (address: string) =>
    (await send('/auth/login', { headers: { ...asPage, ...from(address) } })).status;

  await db.updateTable('settings').set({ name: 'gone' }).execute();
  expect(await status(home)).toBe(500);
  await db.updateTable('settings').set({ name: 'addresses' }).execute();
  // It does not remember that it went wrong.
  expect(await status(home)).toBe(200);
  await own.destroy();
  expect(await status(elsewhere)).toBe(403);
  await vi.waitFor(async () => expect(await status(elsewhere)).toBe(500), 4000);
  expect(await status(home)).toBe(500);
  expect((await send('/assets/logo.svg')).status).toBe(200);
});

test('the settings are not read again for every request', async () => {
  await switchOn();
  const send = vocator.browser();
  await send('/auth/api/session');
  // Behind the back of Vocator, so it only notices after a moment.
  await sql`update settings set value = jsonb_set(value, '{on}', 'false')`.execute(db);
  expect((await send('/auth/api/session')).status).toBe(403);
  await vi.waitFor(async () => expect((await send('/auth/api/session')).status).toBe(200), 4000);
});
