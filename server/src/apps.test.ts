import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';

import { hashKey, makeKey } from './app-keys.ts';
import type { SendMail } from './mail.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const sent: { to: string; subject: string; text: string }[] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({
    db,
    sendMail: (async (mail: (typeof sent)[number]) => void sent.push(mail)) as SendMail,
  });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

afterEach(async () => {
  sent.length = 0;
  await sql`delete from wrong_keys`.execute(db);
});

const put = (json: object) => ({ method: 'PUT', json });
const app = (more: object = {}) => ({
  ...{ name: crypto.randomUUID(), permissions: ['contacts.view'], perMinute: 6000, lastDay: null },
  ...more,
});
async function make(more: object = {}, send = admin) {
  const json = app(more);
  const response = await send('/auth/api/apps', { json });
  expect(response.status, await response.clone().text()).toBe(201);
  const { id, key } = (await response.json()) as { id: string; key: string };
  return { id, key, json, path: `/auth/api/apps/${id}` };
}
const refused = async (answer: Promise<Response>) => {
  const response = await answer;
  return [response.status, (await response.json()).code];
};

interface Call extends RequestInit {
  from?: string;
}
/** As a server does it: without cookies, and with a key. */
const call = (key: string | undefined, path = '/app', { from, headers, ...init }: Call = {}) =>
  fetch(`${vocator.publicUrl}/api/v1${path}`, {
    ...init,
    headers: {
      ...(key && { Authorization: `Bearer ${key}` }),
      ...(from && { 'X-Forwarded-For': from }),
      ...headers,
    },
  });
/** The log is written after the answer. */
const readLog = async (path: string, count: number, query = '', send = admin) =>
  vi.waitFor(async () => {
    const { requests } = await (await send(`${path}/requests${query}`)).json();
    expect(requests).toHaveLength(count);
    return requests;
  });

test('an app asks who it is with its key', async () => {
  const { id, key, json } = await make({ permissions: ['contacts.edit', 'contacts.view'] });
  expect(key).toMatch(/^voc_[0-9A-Za-z]{40}$/);
  const response = await call(key);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('access-control-allow-origin')).toBeNull();
  expect(await response.json()).toEqual({
    ...{ id, name: json.name, permissions: ['contacts.edit', 'contacts.view'] },
    ...{ perMinute: 6000, expiresAt: null, user: null, testMode: false },
  });
});

test('the key is nowhere in the database, or in what people see later', async () => {
  const { key, path } = await make();
  const keys = await db.selectFrom('appKeys').selectAll().execute();
  expect(keys.map(({ hash }) => hash)).toContain(hashKey(key));
  expect(JSON.stringify(keys)).not.toContain(key);
  const entries = await db.selectFrom('activity').select('details').execute();
  expect(JSON.stringify(entries)).not.toContain(key.slice(4));
  const read = await (await admin(path)).json();
  expect(JSON.stringify(read)).not.toContain(key.slice(4, -4));
  expect(read.app.shortKey).toBe(`${key.slice(0, 7)}…${key.slice(-4)}`);
});

test('errors are problems as in RFC 9457', async () => {
  const { key } = await make();
  const missing = await call(undefined);
  expect(missing.status).toBe(401);
  expect(missing.headers.get('content-type')).toContain('application/problem+json');
  expect(missing.headers.get('www-authenticate')).toContain('Bearer');
  expect(await missing.json()).toEqual({
    type: 'https://docs.vocator.app/api/errors/#key-missing',
    ...{ title: 'The key is missing', status: 401, code: 'key-missing' },
    detail: expect.stringContaining('Authorization'),
  });
  expect(await refused(call(makeKey()))).toEqual([401, 'key-unknown']);
  expect(await refused(call('something'))).toEqual([401, 'key-unknown']);
  expect(await refused(call(undefined, `/app?key=${key}`))).toEqual([401, 'key-missing']);
  expect(await refused(call(key, '/nothing'))).toEqual([404, 'not-found']);
  expect(await refused(call(key, '/%ff'))).toEqual([404, 'not-found']);
  const wrongMethod = await call(key, '/app', { method: 'DELETE' });
  expect([wrongMethod.status, wrongMethod.headers.get('allow')]).toEqual([405, 'GET']);
});

test('a login of a person is no key, and a key is no login', async () => {
  const { key } = await make();
  expect((await admin('/api/v1/app')).status).toBe(401);
  const response = await fetch(`${vocator.publicUrl}/auth/api/apps`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  expect(response.status).toBe(401);
});

test('the description has every request, only for apps', async () => {
  expect((await call(undefined, '/openapi.json')).status).toBe(401);
  const { key } = await make();
  const document = await (await call(key, '/openapi.json')).json();
  expect(document.openapi).toBe('3.1.0');
  expect(document.servers).toEqual([{ url: `${vocator.publicUrl}/api/v1` }]);
  expect(Object.keys(document.paths).slice(0, 3)).toEqual(['/app', '/openapi.json', '/contacts']);
});

test('nobody can give an app more than they may do themselves', async () => {
  const some = { 'apps.view': 'all', 'apps.edit': 'all', 'contacts.view': 'own' } as const;
  const maker = await vocator.logInWithRole({ ...some, 'segments.view': 'all' });
  const tooHigh = [403, 'app-too-high'];
  // An app sees all contacts, so someone who sees only their own cannot give it that.
  expect(await refused(maker('/auth/api/apps', { json: app() }))).toEqual(tooHigh);
  const mine = await make({ permissions: ['segments.view'] }, maker);
  const change = { ...mine.json, permissions: ['segments.view', 'segments.edit'] };
  expect(await refused(maker(mine.path, put(change)))).toEqual(tooHigh);

  // Not a new key of someone else's app either, because that would give the same rights.
  const other = await make({ permissions: ['contacts.view'] });
  expect(await refused(maker(other.path, put({ ...other.json, permissions: [] })))).toEqual(
    tooHigh,
  );
  expect(await refused(maker(`${other.path}/key`, { json: { oldKey: 'stop' } }))).toEqual(tooHigh);
  const { apps } = await (await maker('/auth/api/apps')).json();
  const seen = (id: string) => apps.find((one: { id: string }) => one.id === id);
  expect(seen(other.id).mayManage).toBe(false);
  expect(seen(mine.id).mayManage).toBe(true);
});

test('after losing a permission, someone cannot use their own app to get it back', async () => {
  const role = { 'apps.view': 'all', 'apps.edit': 'all', 'segments.view': 'all' } as const;
  const maker = await vocator.logInWithRole(role);
  const { id, key, path } = await make({ permissions: ['segments.view'] }, maker);
  await sql`
    update roles set permissions = permissions - 'segments.view' where id = (
      select role_id from users join apps on made_by = users.id where apps.id = ${id})`.execute(db);
  expect((await maker(`${path}/key`, { json: { oldKey: 'stop' } })).status).toBe(403);
  // The app itself goes on, because it does not depend on the person.
  expect((await call(key)).status).toBe(200);
});

test('each part needs its own permission, and a recent password', async () => {
  const { path, json } = await make({ permissions: [] });
  const viewer = await vocator.logInWithRole({ 'apps.view': 'all' });
  const remover = await vocator.logInWithRole({ 'apps.view': 'all', 'apps.delete': 'all' });
  const nobody = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await nobody('/auth/api/apps')).status).toBe(403);
  expect((await nobody(`${path}/requests`)).status).toBe(403);
  expect((await viewer(path)).status).toBe(200);
  for (const attempt of [
    viewer('/auth/api/apps', { json: app({ permissions: [] }) }),
    viewer(path, put(json)),
    viewer(`${path}/key`, { json: { oldKey: 'stop' } }),
    viewer(path, { method: 'DELETE' }),
    remover(path, put(json)),
  ]) {
    expect(await refused(attempt)).toEqual([403, 'not-allowed']);
  }
  await sql`update user_sessions set confirmed_at = now() - interval '1 hour'`.execute(db);
  const attempts = [
    admin('/auth/api/apps', { json: app() }),
    admin(path, put(json)),
    admin(`${path}/key`, { json: { oldKey: 'stop' } }),
    remover(path, { method: 'DELETE' }),
  ];
  for (const attempt of attempts) {
    expect(await refused(attempt)).toEqual([403, 'confirm-password']);
  }
  await sql`update user_sessions set confirmed_at = now()`.execute(db);
  // Deleting only takes rights away, so it also works for an app that can do more.
  const strong = await make({ permissions: ['users.delete'] });
  expect((await remover(strong.path, { method: 'DELETE' })).status).toBe(200);
  expect(await refused(call(strong.key))).toEqual([401, 'key-unknown']);
});

test('an app gets only what fits: a known permission, a day that is not over, its own name', async () => {
  const send = (more: object) => refused(admin('/auth/api/apps', { json: app(more) }));
  expect(await send({ permissions: ['contacts.export'] })).toEqual([400, 'check-input']);
  expect(await send({ permissions: ['roles.edit'] })).toEqual([400, 'check-input']);
  expect(await send({ perMinute: 0 })).toEqual([400, 'check-input']);
  expect(await send({ lastDay: '2020-01-01' })).toEqual([400, 'day-past']);
  const { json } = await make();
  expect(await send({ name: json.name })).toEqual([409, 'app-name-taken']);
});

test('a new key replaces the old one at once, or after a day', async () => {
  const { key, path } = await make();
  const renew = async (oldKey: string) =>
    (await (await admin(`${path}/key`, { json: { oldKey } })).json()).key as string;
  const second = await renew('day');
  expect([(await call(key)).status, (await call(second)).status]).toEqual([200, 200]);
  expect((await (await admin(path)).json()).app).toMatchObject({
    ...{ shortKey: `${second.slice(0, 7)}…${second.slice(-4)}`, oldKeyStopsAt: expect.any(String) },
  });
  await sql`update app_keys set stops_at = now() - interval '1 second' where stops_at is not null`.execute(
    db,
  );
  expect([(await call(key)).status, (await call(second)).status]).toEqual([401, 200]);
  const third = await renew('stop');
  expect([(await call(second)).status, (await call(third)).status]).toEqual([401, 200]);
});

test('an app stops after its last day, and goes on with a later one', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const { id, key, json, path } = await make({ lastDay: today });
  expect((await call(key)).status).toBe(200);
  expect((await (await admin(path)).json()).app).toMatchObject({ lastDay: today, expired: false });
  await sql`update apps set expires_at = now() - interval '1 second' where id = ${id}`.execute(db);
  expect(await refused(call(key))).toEqual([401, 'app-expired']);
  expect((await (await admin(path)).json()).app.expired).toBe(true);
  await admin(path, put({ ...json, lastDay: '2100-01-01' }));
  expect((await call(key)).status).toBe(200);
});

test('an app over its limit has to wait, and that is one line in the log', async () => {
  const { id, key, path } = await make({ perMinute: 3 });
  // Not at the end of a minute, when the count starts again.
  const left = 60 - new Date().getSeconds();
  if (left < 5) {
    await new Promise((resolve) => setTimeout(resolve, left * 1000));
  }
  const statuses = [];
  for (let n = 0; n < 6; n++) {
    statuses.push((await call(key)).status);
  }
  expect(statuses).toEqual([200, 200, 200, 429, 429, 429]);
  const response = await call(key);
  expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await response.json()).code).toBe('too-many-requests');
  const log = await readLog(path, 4);
  expect(log[0]).toMatchObject({ status: 429, code: 'too-many-requests' });
  await sql`
    update app_counts set minute = minute - interval '1 minute' where app_id = ${id}`.execute(db);
  expect((await call(key)).status).toBe(200);
}, 15_000);

test('at the same moment, no more requests get through than the limit', async () => {
  const { key } = await make({ perMinute: 10 });
  const left = 60 - new Date().getSeconds();
  if (left < 5) {
    await new Promise((resolve) => setTimeout(resolve, left * 1000));
  }
  const all = await Promise.all(Array.from({ length: 40 }, () => call(key)));
  expect(all.filter(({ status }) => status === 200)).toHaveLength(10);
}, 15_000);

test('an address with many wrong keys has to wait, and others do not', async () => {
  const { key } = await make();
  const from = '198.51.100.7';
  for (let n = 0; n < 20; n++) {
    expect((await call(makeKey(), '/app', { from })).status).toBe(401);
  }
  const blocked = await call(key, '/app', { from });
  expect([blocked.status, (await blocked.json()).code]).toEqual([429, 'too-many-wrong-keys']);
  expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(800);
  expect((await call(key, '/app', { from: '198.51.100.8' })).status).toBe(200);
  await sql`update wrong_keys set blocked_until = now()`.execute(db);
  expect((await call(key, '/app', { from })).status).toBe(200);

  // Someone with IPv6 has a whole range of addresses. In this network, it can be the web server.
  for (let n = 1; n <= 20; n++) {
    await call(makeKey(), '/app', { from: `2001:db8:1:2::${n}` });
    await call(makeKey(), '/app', { from: '10.0.0.1' });
  }
  expect((await call(key, '/app', { from: '2001:db8:1:2:ffff::1' })).status).toBe(429);
  expect((await call(key, '/app', { from: '2001:db8:1:3::1' })).status).toBe(200);
  expect((await call(key, '/app', { from: '10.0.0.1' })).status).toBe(200);
});

test('only administrators choose from which addresses an app works', async () => {
  const { key, path, json } = await make({
    ...{ addresses: ['198.51.100.0/24', '198.51.100.0/24'], permissions: ['segments.view'] },
  });
  expect((await call(key, '/app', { from: '198.51.100.3' })).status).toBe(200);
  const elsewhere = { from: '203.0.113.3' };
  expect(await refused(call(key, '/app', elsewhere))).toEqual([403, 'address-refused']);
  expect((await (await admin(path)).json()).app.addresses).toEqual(['198.51.100.0/24']);

  const role = { 'apps.view': 'all', 'apps.edit': 'all', 'segments.view': 'all' } as const;
  const other = await vocator.logInWithRole(role);
  expect((await (await other(path)).json()).app).not.toHaveProperty('addresses');
  const change = { ...json, addresses: undefined };
  expect((await other(path, put({ ...change, addresses: [] }))).status).toBe(403);
  expect((await other(path, put(change))).status).toBe(200);
  expect((await call(key, '/app', elsewhere)).status).toBe(403);
  expect((await admin(path, put({ ...json, addresses: ['nonsense'] }))).status).toBe(400);
  await admin(path, put({ ...json, addresses: [] }));
  expect((await call(key, '/app', elsewhere)).status).toBe(200);
  const entries = await db.selectFrom('activity').select('details').execute();
  expect(JSON.stringify(entries)).not.toContain('198.51.100.0');
});

test('a key only works over https, except on this computer', async () => {
  const { key } = await make();
  const http = { headers: { 'X-Forwarded-Proto': 'http' } };
  const https = { headers: { 'X-Forwarded-Proto': 'https' } };
  expect(await refused(call(key, '/app', http))).toEqual([403, 'https-needed']);
  expect((await call(key, '/app', https)).status).toBe(200);
});

test('the log says what an app asked, and the address only to administrators', async () => {
  const { key, path } = await make({ permissions: [] });
  await call(key, '/app', { from: '198.51.100.9' });
  await readLog(path, 1);
  await call(key, '/someone@example.com');
  const log = await readLog(path, 2);
  expect(log).toEqual([
    expect.objectContaining({ request: null, status: 404, code: 'not-found' }),
    expect.objectContaining({
      ...{ request: 'GET /app', status: 200, code: null, address: '198.51.100.9' },
    }),
  ]);
  const viewer = await vocator.logInWithRole({ 'apps.view': 'all' });
  const [line] = await readLog(path, 2, '', viewer);
  expect(line).not.toHaveProperty('address');
  await readLog(path, 1, '?show=errors');
  await readLog(path, 1, `?before=${log[0].id}`);
  // What was in the request is never kept.
  const rows = await db.selectFrom('appRequests').selectAll().execute();
  expect(JSON.stringify(rows)).not.toContain('someone@example.com');
  expect((await (await admin(path)).json()).app.lastUsedAt).toEqual(expect.any(String));
});

test('an app goes on when the person who made it is deleted', async () => {
  const role = { 'apps.view': 'all', 'apps.edit': 'all' } as const;
  const maker = await vocator.logInWithRole(role);
  const { id, key, path, json } = await make({ permissions: [] }, maker);
  const { user } = await (await maker('/auth/api/session')).json();
  const apps = await (await admin(`/auth/api/users/${user.id}/apps`)).json();
  expect(apps).toEqual([{ id, name: json.name }]);
  expect((await admin(`/auth/api/users/${user.id}`, { method: 'DELETE' })).status).toBe(200);
  expect((await call(key)).status).toBe(200);
  expect((await (await admin(path)).json()).app).toMatchObject({
    maker: 'Someone',
    makerGone: true,
  });
});

test('the maker gets an email 14 days and 1 day before the end, each once', async () => {
  const { id, json } = await make({ lastDay: '2100-01-01' });
  const endsIn = (days: number) =>
    sql`update apps set expires_at = now() + ${days} * interval '1 day' where id = ${id}`.execute(
      db,
    );
  const { tellAboutApps } = vocator.app;
  await endsIn(15);
  expect(await tellAboutApps()).toEqual({ told: 0, failed: 0 });
  await endsIn(13.5);
  expect(await tellAboutApps()).toEqual({ told: 1, failed: 0 });
  expect(await tellAboutApps()).toEqual({ told: 0, failed: 0 });
  expect(sent).toEqual([
    expect.objectContaining({
      to: 'admin@example.com',
      subject: expect.stringContaining(json.name),
    }),
  ]);
  expect(sure(sent[0]).text).toContain(`${vocator.publicUrl}/auth/settings/api/${id}`);
  await endsIn(0.5);
  await tellAboutApps();
  expect(sent).toHaveLength(2);
  await endsIn(-1);
  await tellAboutApps();
  expect(sent).toHaveLength(2);
});

test('the activity log has what someone did with an app', async () => {
  const { id, json, path } = await make();
  await admin(path, put({ ...json, name: `${json.name} 2`, permissions: ['segments.view'] }));
  await admin(`${path}/key`, { json: { oldKey: 'day' } });
  await admin(path, { method: 'DELETE' });
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'subjectName', 'details'])
    .where('subjectId', '=', id)
    .orderBy('at')
    .execute();
  expect(entries).toEqual([
    {
      ...{ kind: 'app.made', subjectName: json.name },
      details: { access: 'key', perMinute: 6000, 'contacts.view': 'all' },
    },
    {
      ...{ kind: 'app.changed', subjectName: json.name },
      details: {
        name: [json.name, `${json.name} 2`],
        'contacts.view': ['all', null],
        'segments.view': [null, 'all'],
      },
    },
    { kind: 'app.key', subjectName: `${json.name} 2`, details: { oldKeyStays: true } },
    { kind: 'app.deleted', subjectName: `${json.name} 2`, details: {} },
  ]);
});
