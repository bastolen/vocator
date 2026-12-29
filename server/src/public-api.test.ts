import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { z } from 'zod';

import type { ApiRequest } from '@vocator/plugin-kit/server';

import { apiRequest } from './api-request.ts';
import { giveKey, hashToken, makeToken } from './app-keys.ts';
import { fail } from './errors.ts';
import { listPermissions } from './permissions.ts';
import { createPublicApi, forgetRequests, groupOf } from './public-api.ts';
import { sure } from './sure.ts';
import { createTestDatabase } from './testing.ts';

const { db, drop } = await createTestDatabase();
const groups = listPermissions([]);
const plugin = { id: 'shop', title: 'Shop' };
const Tag = z.object({ name: z.string().min(2).describe('What people read.') });

/** What happened after a change was saved. */
const later: string[] = [];

/** Requests as a plugin adds them. They use the table with tags. */
const requests: Record<string, ApiRequest> = {
  'tags.list': apiRequest({
    ...{ method: 'GET', path: '/tags', permission: 'contacts.view' },
    ...{ title: 'List tags', description: 'Gives all tags.' },
    query: z.object({ size: z.coerce.number().int().max(100).default(10) }),
    answer: z.object({ size: z.int(), data: z.array(Tag) }),
    run: async ({ db, query }) => ({
      size: query.size,
      // With more than the schema has, which should not get out.
      data: await db.selectFrom('tags').selectAll().orderBy('name').execute(),
    }),
  }),
  'tags.make': apiRequest({
    ...{ method: 'POST', path: '/tags', permission: 'contacts.edit' },
    ...{ title: 'Make a tag', description: 'Makes a tag.' },
    body: Tag,
    answer: Tag.extend({ id: z.uuid() }),
    async run({ db, body, afterwards }) {
      const tag = await db
        .insertInto('tags')
        .values(body)
        .returning(['id', 'name'])
        .executeTakeFirstOrThrow();
      afterwards(async () => {
        later.push(body.name);
        if (body.name === 'late') {
          throw new Error('Too late to undo');
        }
      });
      if (body.name === 'refused') {
        throw fail(409, 'Not this one.', 'shop-tag');
      }
      if (body.name === 'broken') {
        throw new Error('A secret detail');
      }
      return tag;
    },
  }),
  'tags.both': apiRequest({
    ...{ method: 'GET', path: '/both', permission: ['contacts.view', 'contacts.edit'] },
    ...{ title: 'Both', description: 'Needs two permissions.' },
    answer: z.object({ ok: z.boolean() }),
    run: async () => ({ ok: true }),
  }),
  'tags.look': apiRequest({
    ...{ method: 'GET', path: '/looks/{name}', permission: null, unlimited: true },
    ...{ title: 'Look', description: 'Does not count.' },
    params: z.object({ name: z.string() }),
    answer: z.object({ name: z.string() }),
    run: async ({ params }) => params,
  }),
  'tags.delete': apiRequest({
    ...{ method: 'DELETE', path: '/tags/{id}', permission: 'contacts.delete' },
    ...{ title: 'Delete a tag', description: 'Deletes a tag.' },
    params: z.object({ id: z.uuid() }),
    async run({ db, params }) {
      await db.deleteFrom('tags').where('id', '=', params.id).execute();
    },
  }),
};

let close = () => {};
let address = '';
let key = '';
let readKey = '';

async function makeApp(name: string, permissions: string[]) {
  const all = Object.fromEntries(permissions.map((permission) => [permission, 'all' as const]));
  const { id } = await db
    .insertInto('apps')
    .values({ name, permissions: all, makerName: 'Ada' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return giveKey(db, id);
}

beforeAll(async () => {
  const api = createPublicApi({ db, groups, publicUrl: 'http://localhost' });
  for (const [name, request] of Object.entries(requests)) {
    api.add(name, request, plugin);
  }
  api.open();
  const server = express().use('/api/v1', api.router).listen(0, '127.0.0.1');
  await once(server, 'listening');
  close = () => void server.close();
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/plugins/shop`;
  key = await makeApp('All', ['contacts.view', 'contacts.edit', 'contacts.delete']);
  readKey = await makeApp('Reader', ['contacts.view']);
});

afterAll(async () => {
  close();
  await drop();
});

const call = (path: string, { headers, ...init }: RequestInit = {}, as = key) =>
  fetch(address + path, { ...init, headers: { Authorization: `Bearer ${as}`, ...headers } });
const post = (body: unknown, headers: Record<string, string> = {}, as = key) =>
  call(
    '/tags',
    {
      ...{ method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) },
      headers: { 'Content-Type': 'application/json', ...headers },
    },
    as,
  );
const read = async (answer: Response) => [answer.status, (await answer.json()).code];
const names = async () =>
  (await db.selectFrom('tags').select('name').orderBy('name').execute()).map(({ name }) => name);

test('an app needs the permission of each request', async () => {
  expect((await call('/tags', {}, readKey)).status).toBe(200);
  const refused = await post({ name: 'Nope' }, {}, readKey);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({
    ...{ code: 'not-allowed', detail: expect.stringContaining('"contacts.edit"') },
  });
  expect(await names()).not.toContain('Nope');
});

test('for a user who sees only some items, a request cannot forget about that', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const token = makeToken('access');
  await makeApp('For a user', ['contacts.view', 'contacts.edit']);
  await sql`
    with app as (update apps set access = 'user' where name = 'For a user' returning id),
      role as (insert into roles (name, permissions)
        values ('Own', '{"contacts.view": "all", "contacts.edit": "own"}') returning id),
      person as (insert into users (name, email, role_id)
        select 'Noor', 'noor@example.com', id from role returning id),
      consent as (insert into oauth_consents (client_id, user_id, scopes)
        select app.id, person.id, '[]' from app, person)
    insert into oauth_access_tokens (token, client_id, user_id, scopes, expires_at)
    select ${hashToken(token)}, app.id, person.id, '[]', now() + interval '1 hour'
    from app, person`.execute(db);
  expect((await call('/tags', {}, token)).status).toBe(200);
  // The request has no `app.reach`, so what it did is undone.
  expect(await read(await post({ name: 'Forgot' }, {}, token))).toEqual([500, 'server-error']);
  expect(await names()).not.toContain('Forgot');
  expect(String(log.mock.calls)).toContain("without app.reach('contacts.edit'");
  log.mockRestore();
});

test('a request can need several permissions', async () => {
  expect((await call('/both')).status).toBe(200);
  const refused = await call('/both', {}, readKey);
  expect(refused.status).toBe(403);
  expect((await refused.json()).detail).toContain('"contacts.edit"');
});

test('what comes afterwards runs once, only after a change that is saved, and cannot break it', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  later.length = 0;
  const again = { 'Idempotency-Key': 'afterwards' };
  expect((await post({ name: 'early' }, again)).status).toBe(201);
  expect((await post({ name: 'early' }, again)).status).toBe(201);
  expect((await post({ name: 'refused' })).status).toBe(409);
  expect((await post({ name: 'late' })).status).toBe(201);
  expect(later).toEqual(['early', 'late']);
  expect(await names()).toContain('late');
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
  await db.deleteFrom('tags').execute();
});

test('a request that is not limited still works above the limit', async () => {
  const own = await makeApp('Busy', ['contacts.view']);
  await db.updateTable('apps').set({ perMinute: 1 }).where('name', '=', 'Busy').execute();
  // More than the limit, and none of them uses it up.
  for (const path of ['/looks/a', '/looks/b/', '/looks/c']) {
    expect((await call(path, {}, own)).status).toBe(200);
  }
  await db
    .insertInto('appCounts')
    .columns(['appId', 'minute', 'requests'])
    .expression((from) =>
      from
        .selectFrom('apps')
        .where('name', '=', 'Busy')
        .select(['id', sql<Date>`date_trunc('minute', now()) + interval '1 minute'`.as('minute')])
        .select(sql<number>`1`.as('requests')),
    )
    .execute();
  expect(await read(await call('/tags', {}, own))).toEqual([429, 'too-many-requests']);
  expect((await call('/looks/d', {}, own)).status).toBe(200);
  // Another method is not that request.
  expect((await call('/looks/d', { method: 'POST' }, own)).status).toBe(429);
}, 15_000);

test('what is wrong is named by its field, without the value', async () => {
  const response = await post({ name: 'x' });
  expect(response.status).toBe(422);
  const problem = await response.json();
  expect(problem).toMatchObject({
    code: 'check-input',
    errors: [{ field: 'name', message: expect.any(String) }],
  });
  expect(await read(await call('/tags?size=1000'))).toEqual([422, 'check-input']);
  expect(await read(await call('/tags/nothing', { method: 'DELETE' }))).toEqual([404, 'not-found']);
  expect(await read(await post('{'))).toEqual([400, 'bad-json']);
  expect(await read(await post({ name: 'x'.repeat(1_100_000) }))).toEqual([413, 'too-large']);
  expect(await read(await post('name=Ada', { 'Content-Type': 'text/plain' }))).toEqual([
    ...[415, 'not-json'],
  ]);
});

test('an answer only has what its schema has', async () => {
  const response = await post({ name: 'Ceramics', more: true });
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ id: expect.any(String), name: 'Ceramics' });
  const list = await (await call('/tags?size=5')).json();
  expect(list).toEqual({ size: 5, data: [{ name: 'Ceramics' }] });
});

test('a request without an answer gives 204', async () => {
  const { id } = await (await post({ name: 'Short-lived' })).json();
  const response = await call(`/tags/${id}`, { method: 'DELETE' });
  expect([response.status, await response.text()]).toEqual([204, '']);
  expect(await names()).not.toContain('Short-lived');
});

test('an error undoes everything, and says nothing about the inside of Vocator', async () => {
  const log = vi.spyOn(console, 'error').mockReturnValue();
  expect(await read(await post({ name: 'refused' }))).toEqual([409, 'shop-tag']);
  const broken = await post({ name: 'broken' });
  expect(broken.status).toBe(500);
  expect(await broken.text()).not.toContain('secret');
  expect(await names()).not.toContain('refused');
  expect(await names()).not.toContain('broken');
  log.mockRestore();
});

test('a change with the same Idempotency-Key happens once', async () => {
  const code = { 'Idempotency-Key': 'order-1' };
  // At the same moment too.
  const answers = await Promise.all([1, 2, 3].map(() => post({ name: 'Once' }, code)));
  expect(answers.map(({ status }) => status)).toEqual([201, 201, 201]);
  const ids = await Promise.all(answers.map(async (answer) => (await answer.json()).id));
  expect(new Set(ids).size).toBe(1);
  const again = answers.filter(({ headers }) => headers.get('idempotency-replayed') === 'true');
  expect(again).toHaveLength(2);
  expect((await names()).filter((name) => name === 'Once')).toHaveLength(1);

  const used = [422, 'idempotency-key-used'];
  expect(await read(await post({ name: 'Other' }, code))).toEqual(used);
  // It belongs to the app, and a mistake does not use it up.
  const other = await makeApp('Other', ['contacts.edit']);
  expect((await post({ name: 'Of another app' }, code, other)).status).toBe(201);
  const next = { 'Idempotency-Key': 'order-2' };
  expect((await post({ name: 'refused' }, next)).status).toBe(409);
  expect((await post({ name: 'Second' }, next)).status).toBe(201);

  await sql`update app_answers set created_at = now() - interval '25 hours'`.execute(db);
  expect((await post({ name: 'After a day' }, code)).status).toBe(201);
});

test('a request that is not right is refused when Vocator starts', () => {
  const api = createPublicApi({ db, groups, publicUrl: 'http://localhost' });
  const good = sure(requests['tags.delete']);
  const add =
    (change: Partial<ApiRequest>, name = 'one') =>
    () =>
      api.add(name, { ...good, ...change }, plugin);
  expect(add({ permission: 'contacts.nothing' })).toThrow('does not exist');
  expect(add({ permission: 'contacts.export' })).toThrow('"api": true');
  expect(add({ params: undefined })).toThrow('"params"');
  expect(add({ path: 'tags' })).toThrow('path');
  expect(add({ method: 'GET', body: Tag })).toThrow('body');
  add({})();
  expect(add({})).toThrow('twice');
  expect(add({ path: '/tags/{other}' }, 'two')).toThrow('twice');
  api.removePlugin('shop');
  expect(api.requests.some(({ plugin }) => plugin)).toBe(false);
});

test('the description comes from the same schemas', async () => {
  const api = createPublicApi({ db, groups, publicUrl: 'https://vocator.example.com' });
  for (const [name, request] of Object.entries(requests)) {
    api.add(name, request, plugin);
  }
  const { paths, servers } = await api.document();
  expect(servers).toEqual([{ url: 'https://vocator.example.com/api/v1' }]);
  const { get, post } = sure(paths['/plugins/shop/tags']);
  expect(get.parameters).toEqual([
    {
      ...{ name: 'size', in: 'query', required: false },
      schema: expect.objectContaining({ type: 'integer', maximum: 100, default: 10 }),
    },
  ]);
  expect(post).toMatchObject({ operationId: 'shop:tags.make', 'x-permission': 'contacts.edit' });
  expect(post.requestBody.content['application/json'].schema.properties.name).toEqual({
    ...{ type: 'string', minLength: 2, description: 'What people read.' },
  });
  expect(Object.keys(post.responses)).toEqual(
    expect.arrayContaining(['201', '400', '401', '403', '413', '415', '422', '429', '500']),
  );
  expect(sure(paths['/plugins/shop/tags/{id}']).delete.responses).toHaveProperty('204');
});

test('with https, a request without it is refused', async () => {
  const api = createPublicApi({ db, groups, publicUrl: 'https://vocator.example.com' });
  api.open();
  const server = express().set('trust proxy', 1).use('/api/v1', api.router).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/app`;
  const send = (headers = {}) =>
    fetch(url, { headers: { Authorization: `Bearer ${key}`, ...headers } });
  expect(await read(await send())).toEqual([403, 'https-needed']);
  expect((await send({ 'X-Forwarded-Proto': 'https' })).status).toBe(200);
  server.close();
});

test('the clean-up deletes old requests, answers and keys', async () => {
  // The last ones can still be on their way to the log.
  await vi.waitFor(async () => expect((await count()).requests).toBeGreaterThan(1));
  await sql`
    update app_requests set at = now() - interval '8 days'
    where id = (select min(id) from app_requests)`.execute(db);
  await sql`update app_answers set created_at = now()`.execute(db);
  await sql`update app_answers set created_at = now() - interval '2 days' where ctid = (
    select min(ctid) from app_answers)`.execute(db);
  const { id } = await db
    .selectFrom('apps')
    .select('id')
    .where('name', '=', 'All')
    .executeTakeFirstOrThrow();
  await giveKey(db, id, 24);
  await sql`update app_keys set stops_at = now() where stops_at is not null`.execute(db);
  const before = await count();
  await forgetRequests(db);
  expect(await count()).toEqual({
    ...{ requests: before.requests - 1, answers: before.answers - 1, keys: before.keys - 1 },
  });
});

async function count() {
  const { rows } = await sql<{ requests: number; answers: number; keys: number }>`
    select (select count(*)::int from app_requests) as requests,
      (select count(*)::int from app_answers) as answers,
      (select count(*)::int from app_keys) as keys`.execute(db);
  return sure(rows[0]);
}

test('someone with IPv6 is one visitor, whatever address they take', () => {
  expect(groupOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
  expect(groupOf('2001:db8:0:0:5:6:7:8')).toBe('2001:db8:0:0::/64');
  expect(groupOf('198.51.100.1')).toBe('198.51.100.1');
  expect(groupOf('192.168.1.1')).toBeUndefined();
});
