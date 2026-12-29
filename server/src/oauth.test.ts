import { createHash, randomBytes } from 'node:crypto';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { forgetTokens, isReturnAddress } from './oauth.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, password, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
const back = 'https://planning.example.com/back';

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  await admin('/auth/api/session/confirm', { json: { password } });
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(() => db.deleteFrom('rateLimits' as never).execute());

let count = 0;
interface MadeApp {
  id: string;
  key: string | null;
}
async function makeApp(more: object = {}): Promise<MadeApp> {
  const response = await admin('/auth/api/apps', {
    json: {
      ...{ name: `App ${++count}`, permissions: ['contacts.view'], perMinute: 100, lastDay: null },
      ...{ access: 'user', returnAddresses: [back], ...more },
    },
  });
  expect(response.status).toBe(201);
  return (await response.json()) as MadeApp;
}

const verifier = randomBytes(40).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const ask = (app: MadeApp, more: Record<string, string> = {}) =>
  new URLSearchParams({
    ...{ response_type: 'code', client_id: app.id, redirect_uri: back, state: 'mine' },
    ...{ code_challenge: challenge, code_challenge_method: 'S256', ...more },
  }).toString();

async function post(send: Send, path: string, json: unknown) {
  const response = await send(`/auth/api${path}`, { json });
  return { status: response.status, json: (await response.json()) as Record<string, Json> };
}

/** Sends a form without cookies, as a server does. */
async function form(what: string, body: Record<string, string>, headers = {}) {
  const response = await fetch(`${vocator.publicUrl}/api/oauth/${what}`, {
    method: 'POST',
    body: new URLSearchParams(body),
    headers,
  });
  return {
    ...{ status: response.status, headers: response.headers },
    json: (await response.json()) as Record<string, Json>,
  };
}
const mine = (app: MadeApp) => ({
  client_id: app.id,
  ...(app.key && { client_secret: app.key }),
});

/** Someone allows the app, which gets a code for that. */
async function allow(send: Send, app: MadeApp, more?: Record<string, string>) {
  const asked = await post(send, '/connect', { query: ask(app, more) });
  expect(asked.json).toMatchObject({ returnTo: 'planning.example.com' });
  const { json } = await post(send, '/connect/answer', { query: asked.json.query, allow: true });
  const url = new URL(json.url);
  expect(url.searchParams.get('state')).toBe('mine');
  return sure(url.searchParams.get('code'));
}
const trade = (app: MadeApp, code: string, more = {}) =>
  form('token', {
    ...{ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: back },
    ...{ ...mine(app), ...more },
  });
const renew = (app: MadeApp, token: string) =>
  form('token', { grant_type: 'refresh_token', refresh_token: token, ...mine(app) });

async function connect(send: Send, app: MadeApp) {
  const { status, json } = await trade(app, await allow(send, app));
  expect(status).toBe(200);
  return json as { access_token: string; refresh_token: string };
}

async function api(token: string, path = '/app', body?: unknown, headers = {}, method = 'POST') {
  const response = await fetch(`${vocator.publicUrl}/api/v1${path}`, {
    ...(body !== undefined && { method, body: JSON.stringify(body) }),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
  });
  return { status: response.status, json: (await response.json()) as Record<string, Json> };
}

const who = async (send: Send) =>
  ((await (await send('/auth/api/session')).json()) as { user: { id: string; name: string } }).user;

async function person(permissions: Permissions) {
  const send = await vocator.logInWithRole(permissions);
  return { send, ...(await who(send)) };
}

test('an app acts for someone who allowed it, and renews its token', async () => {
  const app = await makeApp();
  const noor = await person({ 'contacts.view': 'all' });
  const { json: page } = await post(noor.send, '/connect', { query: ask(app) });
  expect(page.app).toEqual({ id: app.id, name: `App ${count}` });
  expect(page.groups).toMatchObject([
    { id: 'contacts', permissions: [{ key: 'contacts.view', mayYou: true }] },
  ]);

  const tokens = await connect(noor.send, app);
  expect(tokens).toMatchObject({
    token_type: 'Bearer',
    expires_in: 3600,
    scope: 'api offline_access',
  });
  expect(tokens.access_token).toMatch(/^voc_access_\w{40}$/);
  expect(tokens.refresh_token).toMatch(/^voc_refresh_\w{40}$/);
  expect((await api(tokens.access_token)).json).toMatchObject({
    ...{ id: app.id, permissions: ['contacts.view'], user: { id: noor.id, name: noor.name } },
  });

  // The database has no token that someone could use.
  const { rows } = await sql`select token from oauth_access_tokens
    union all select token from oauth_refresh_tokens`.execute(db);
  expect(JSON.stringify(rows)).not.toContain(tokens.access_token.slice(-40));
  expect(JSON.stringify(rows)).not.toContain(tokens.refresh_token.slice(-40));

  const renewed = await renew(app, tokens.refresh_token);
  expect(renewed.status).toBe(200);
  expect((await api(renewed.json.access_token)).status).toBe(200);

  // Nobody has to allow the same app twice.
  const again = await post(noor.send, '/connect', { query: ask(app) });
  expect(new URL(again.json.url).searchParams.get('code')).toBeTruthy();
  const list = (await (await noor.send('/auth/api/connect/apps')).json()) as object[];
  expect(list).toMatchObject([{ appId: app.id, lastUsedAt: expect.any(String) }]);
});

test('an old refresh token ends the connection, because someone may have stolen it', async () => {
  const app = await makeApp();
  const { send } = await person({ 'contacts.view': 'all' });
  const first = await connect(send, app);
  const second = await renew(app, first.refresh_token);
  expect((await renew(app, first.refresh_token)).json.error).toBe('invalid_grant');
  expect((await renew(app, second.json.refresh_token)).json.error).toBe('invalid_grant');
  expect((await api(second.json.access_token)).status).toBe(401);
});

test('a code works once, for one app, one address and with the right proof', async () => {
  const app = await makeApp();
  const other = await makeApp();
  const { send } = await person({ 'contacts.view': 'all' });
  const code = await allow(send, app);
  const wrong = [
    await trade(other, code),
    await trade(app, code, { code_verifier: 'a'.repeat(43) }),
    await trade(app, code, { redirect_uri: 'https://planning.example.com/other' }),
  ];
  expect(wrong.map(({ json }) => json.error)).toEqual(Array(3).fill('invalid_grant'));
  const { status, json } = await trade(app, code);
  expect(status).toBe(200);
  expect((await trade(app, code)).json.error).toBe('invalid_grant');
  // Someone else had the code too, so what came out of it stops.
  expect((await api(json.access_token)).status).toBe(401);
});

test('the app has to prove who it is', async () => {
  const app = await makeApp();
  const code = await allow((await person({ 'contacts.view': 'all' })).send, app);
  const wrong = await trade({ ...app, key: `voc_${'a'.repeat(40)}` }, code);
  expect(wrong).toMatchObject({ status: 401, json: { error: 'invalid_client' } });
  expect((await trade({ ...app, key: null }, code)).json.error).toBe('invalid_client');
  const basic = Buffer.from(`${app.id}:${app.key}`).toString('base64');
  const body = {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: back,
  };
  const good = await form('token', body, { Authorization: `Basic ${basic}` });
  expect(good.status).toBe(200);
  expect(good.headers.get('cache-control')).toBe('no-store');
});

test('refuses what is not right before it asks someone', async () => {
  const app = await makeApp();
  const key = await makeApp({ access: 'key' });
  const { send } = await person({});
  const codeOf = async (query: string) => (await post(send, '/connect', { query })).json.code;
  expect(await codeOf(ask({ id: crypto.randomUUID(), key: null }))).toBe('connect-no-app');
  expect(await codeOf(ask({ id: 'nonsense', key: null }))).toBe('connect-no-app');
  expect(await codeOf(ask(key))).toBe('connect-no-app');
  expect(await codeOf(ask(app, { redirect_uri: 'https://evil.example.com' }))).toBe(
    'connect-return',
  );
  expect(await codeOf('client_id=1')).toBe('connect-wrong');
  // The app hears about its own mistakes.
  const errorOf = async (more: Record<string, string>) =>
    new URL((await post(send, '/connect', { query: ask(app, more) })).json.url).searchParams.get(
      'error',
    );
  expect(await errorOf({ scope: 'everything' })).toBe('invalid_scope');
  expect(await errorOf({ code_challenge_method: 'plain' })).toBe('invalid_request');
  expect(await errorOf({ prompt: 'none' })).toBe('consent_required');
  await db
    .updateTable('apps')
    .set({ expiresAt: new Date(0) })
    .where('id', '=', app.id)
    .execute();
  expect(await codeOf(ask(app))).toBe('connect-expired');
});

test('someone can refuse, and nobody can change the question', async () => {
  const app = await makeApp();
  const { send } = await person({});
  const { json } = await post(send, '/connect', { query: ask(app) });
  const no = await post(send, '/connect/answer', { query: json.query, allow: false });
  expect(new URL(no.json.url).searchParams.get('error')).toBe('access_denied');
  const changed = json.query.replace('planning', 'evil');
  const bad = await post(send, '/connect/answer', { query: changed, allow: true });
  expect(bad.status).toBe(400);
  expect((await post(vocator.browser(), '/connect', { query: ask(app) })).status).toBe(401);
});

test('an app never does more than the user, and what they may do now counts', async () => {
  const app = await makeApp({
    permissions: ['contacts.view', 'contacts.edit', 'contacts.delete', 'fields.view'],
  });
  const noor = await person({
    ...{ 'contacts.view': 'own', 'contacts.edit': 'own', 'contacts.delete': 'own' },
  });
  const [own, other] = await db
    .insertInto('contacts')
    .values([
      { email: 'own@example.com', ownerId: noor.id, fields: '{}' },
      { email: 'other@example.com', ownerId: null, fields: '{}' },
    ] as never)
    .returning('id')
    .execute();
  const { access_token: token } = await connect(noor.send, app);
  expect((await api(token)).json.permissions).toEqual(
    expect.arrayContaining(['contacts.delete', 'contacts.edit', 'contacts.view']),
  );
  expect((await api(token, '/contact-fields')).json.code).toBe('not-allowed');
  const seen = async () =>
    (await api(token, '/contacts')).json.data.map(({ email }: { email: string }) => email);
  expect(await seen()).toEqual(['own@example.com']);
  expect((await api(token, `/contacts/${sure(own).id}`)).status).toBe(200);
  for (const path of ['', '/timeline', '/notes', '/possible-duplicates']) {
    expect((await api(token, `/contacts/${sure(other).id}${path}`)).json.code).toBe('no-contact');
  }
  expect((await api(token, `/contacts/${sure(other).id}/notes`, { text: 'Hi' })).status).toBe(404);
  const find = await api(token, '/contacts/find', { email: 'other@example.com' });
  expect(find.json).toEqual({ data: [] });
  const nobody = await api(token, '/contacts/find', { externalId: 'nobody' });
  expect(nobody.json).toEqual({ data: [] });
  for (const [method, body] of [
    ['PATCH', { firstName: 'X' }],
    ['DELETE', {}],
  ] as const) {
    expect((await api(token, `/contacts/${sure(other).id}`, body, {}, method)).status).toBe(404);
  }
  const change = await api(token, `/contacts/${sure(own).id}`, { lastName: 'Smit' }, {}, 'PATCH');
  expect(change.status).toBe(200);
  const note = await api(token, `/contacts/${sure(own).id}/notes`, { text: 'Hi' });
  expect(note.status).toBe(201);
  const path = `/contacts/${sure(own).id}/notes/${note.json.id}`;
  expect((await api(token, path, { text: 'Ho' }, {}, 'PATCH')).status).toBe(200);
  expect((await api(token, `/contacts/${sure(own).id}/notes`)).json.data).toHaveLength(1);
  for (const path of ['/imports', '/tags']) {
    expect((await api(token, path)).status).toBe(200);
  }
  const saved = await api(token, '/contacts', {
    contacts: [
      { email: 'other@example.com', firstName: 'X' },
      { email: 'own@example.com', firstName: 'Eva' },
      { email: 'new@example.com' },
    ],
  });
  expect(saved.json.results).toMatchObject([
    { status: 'refused', problem: 'contact-not-yours' },
    { status: 'updated', id: sure(own).id },
    { status: 'added' },
  ]);
  expect(JSON.stringify(saved.json)).not.toContain(sure(other).id);
  // A new contact is theirs, or they would not see it.
  expect(await seen()).toEqual(['own@example.com', 'new@example.com']);

  // The timeline names both.
  const timeline = await api(token, `/contacts/${sure(own).id}/timeline`);
  expect(timeline.json.data[0].by).toEqual({ type: 'app', name: `App ${count}`, user: noor.name });

  await db
    .updateTable('roles')
    .set({ permissions: { 'fields.view': 'all' } })
    .where('id', '=', (row) => row.selectFrom('users').select('roleId').where('id', '=', noor.id))
    .execute();
  expect((await api(token, '/contacts')).json.code).toBe('not-allowed');
  expect((await api(token, '/contact-fields')).status).toBe(200);
});

test('users of one app never get the answers of each other', async () => {
  const app = await makeApp({ permissions: ['contacts.view', 'contacts.edit'] });
  const all = { 'contacts.view': 'all', 'contacts.edit': 'all' } as const;
  const one = await connect((await person(all)).send, app);
  const two = await connect((await person(all)).send, app);
  const send = (token: string) =>
    api(
      token,
      '/contacts',
      { contacts: [{ email: 'same@example.com' }] },
      { 'Idempotency-Key': '1' },
    );
  expect((await send(one.access_token)).json.results[0].status).toBe('added');
  expect((await send(two.access_token)).json.results[0].status).toBe('updated');
});

test('an app cannot use someone to change their account or give a higher role', async () => {
  const high = await db
    .insertInto('roles')
    .values({ name: 'High', permissions: { 'segments.view': 'all' } })
    .returning('id')
    .executeTakeFirstOrThrow();
  const app = await makeApp({ permissions: ['users.view', 'users.edit'], roles: [high.id] });
  const boss = await person({ 'users.view': 'all', 'users.edit': 'all' });
  const { access_token: token } = await connect(boss.send, app);
  const self = await api(token, `/users/${boss.id}`, { email: 'me@evil.example' }, {}, 'PATCH');
  expect(self.json.code).toBe('own-account');
  const { json } = await api(token, '/roles');
  expect(json.data.some(({ mayGive }: { mayGive: boolean }) => mayGive)).toBe(false);
});

test('disconnecting stops an app right away, for that person only', async () => {
  const app = await makeApp();
  const noor = await person({ 'contacts.view': 'all' });
  const sam = await person({ 'contacts.view': 'all' });
  const [hers, his] = [await connect(noor.send, app), await connect(sam.send, app)];
  await noor.send(`/auth/api/connect/apps/${app.id}`, { method: 'DELETE' });
  expect((await api(hers.access_token)).status).toBe(401);
  expect((await renew(app, hers.refresh_token)).status).toBe(400);
  expect((await api(his.access_token)).status).toBe(200);

  // A token from before does not come back to life when she connects it again.
  await connect(noor.send, app);
  expect((await api(hers.access_token)).json.code).toBe('token-ended');
  await noor.send(`/auth/api/connect/apps/${app.id}`, { method: 'DELETE' });

  // An app that did not hear it yet does not look like someone who guesses keys.
  const from = { 'X-Forwarded-For': '203.0.113.9', 'X-Forwarded-Proto': 'https' };
  for (let n = 0; n < 21; n++) {
    await api(hers.access_token, '/app', undefined, from);
  }
  expect((await api(his.access_token, '/app', undefined, from)).status).toBe(200);

  // Someone who may not manage apps cannot do it for others, and an administrator can.
  const path = `/auth/api/apps/${app.id}/users`;
  expect((await noor.send(`${path}/${sam.id}`, { method: 'DELETE' })).status).toBe(403);
  expect(await (await admin(path)).json()).toMatchObject({ users: [{ user: sam.name }] });
  expect((await admin(`${path}/${sam.id}`, { method: 'DELETE' })).status).toBe(200);
  expect((await api(his.access_token)).status).toBe(401);
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'details'])
    .where('subjectId', '=', app.id)
    .where('kind', 'like', 'app.%connected')
    .orderBy('at')
    .execute();
  expect(entries.map(({ kind }) => kind)).toEqual([
    ...['app.connected', 'app.connected', 'app.disconnected'],
    ...['app.connected', 'app.disconnected', 'app.disconnected'],
  ]);
  expect(sure(entries.at(-1)).details).toEqual({ user: sam.name });
});

test('someone who is switched off or deleted has no apps any more', async () => {
  const app = await makeApp();
  const noor = await person({ 'contacts.view': 'all' });
  const sam = await person({ 'contacts.view': 'all' });
  const [hers, his] = [await connect(noor.send, app), await connect(sam.send, app)];
  await db.updateTable('users').set({ active: false }).where('id', '=', noor.id).execute();
  expect((await api(hers.access_token)).status).toBe(401);
  await db.deleteFrom('users').where('id', '=', noor.id).execute();
  expect((await renew(app, hers.refresh_token)).status).toBe(400);
  expect((await api(his.access_token)).status).toBe(200);
});

test('signing out leaves the apps connected', async () => {
  const app = await makeApp();
  const { send } = await person({ 'contacts.view': 'all' });
  const tokens = await connect(send, app);
  expect((await send('/auth/api/auth/sign-out', { json: {} })).status).toBe(200);
  expect((await api(tokens.access_token)).status).toBe(200);
  expect((await renew(app, tokens.refresh_token)).status).toBe(200);
});

test('a new secret stops the old one now or after a day, and nobody connects again', async () => {
  const app = await makeApp();
  const { send } = await person({ 'contacts.view': 'all' });
  const tokens = await connect(send, app);
  const reset = async (oldKey: string) =>
    (await post(admin, `/apps/${app.id}/key`, { oldKey })).json.key as string;

  const second = { ...app, key: await reset('day') };
  expect((await api(tokens.access_token)).status).toBe(200);
  const one = await renew(app, tokens.refresh_token);
  const two = await renew(second, one.json.refresh_token);
  expect([one.status, two.status]).toEqual([200, 200]);

  const third = { ...app, key: await reset('stop') };
  expect((await api(two.json.access_token)).status).toBe(401);
  expect((await renew(second, two.json.refresh_token)).status).toBe(401);
  const last = await renew(third, two.json.refresh_token);
  expect((await api(last.json.access_token)).status).toBe(200);
});

test('an app without a secret always asks, and has no secret to reset', async () => {
  const app = await makeApp({ hasSecret: false });
  expect(app.key).toBeNull();
  const { send } = await person({ 'contacts.view': 'all' });
  const tokens = await connect(send, app);
  expect((await api(tokens.access_token)).status).toBe(200);
  expect((await renew(app, tokens.refresh_token)).status).toBe(200);
  await allow(send, app);
  const without = { ...app, id: app.id };
  const query = ask(without).replace(/&code_challenge.*/, '');
  const { json } = await post(send, '/connect', { query });
  expect(new URL(json.url).searchParams.get('error')).toBe('invalid_request');
  expect((await post(admin, `/apps/${app.id}/key`, { oldKey: 'stop' })).json.code).toBe(
    'app-no-secret',
  );
});

test('a system without a user gets a token with its secret', async () => {
  const app = await makeApp({ access: 'system', returnAddresses: [] });
  const get = () => form('token', { grant_type: 'client_credentials', ...mine(app) });
  const { status, json } = await get();
  expect(status).toBe(200);
  expect(json.refresh_token).toBeUndefined();
  expect((await api(json.access_token)).json).toMatchObject({ id: app.id, user: null });
  expect((await api(json.access_token, '/contacts')).status).toBe(200);
  // The secret itself is no key for the API.
  expect((await api(sure(app.key))).json.code).toBe('key-unknown');
  const { send } = await person({});
  expect((await post(send, '/connect', { query: ask(app) })).json.code).toBe('connect-no-app');
  const forUser = await makeApp();
  const wrong = await form('token', { grant_type: 'client_credentials', ...mine(forUser) });
  expect(wrong.json.error).toBe('unauthorized_client');

  await db
    .updateTable('oauthAccessTokens')
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where('clientId', '=', app.id)
    .execute();
  expect((await api(json.access_token)).json.code).toBe('token-ended');
});

test('an app can stop its own token, and then the connection is gone', async () => {
  const app = await makeApp();
  const { send } = await person({ 'contacts.view': 'all' });
  const tokens = await connect(send, app);
  const stop = (token: string) => form('revoke', { token, ...mine(app) });
  expect((await stop('something else')).status).toBe(200);
  expect((await stop(tokens.access_token)).status).toBe(200);
  expect((await api(tokens.access_token)).status).toBe(401);
  expect((await stop(tokens.refresh_token)).status).toBe(200);
  expect((await stop(tokens.refresh_token)).status).toBe(200);
  expect((await renew(app, tokens.refresh_token)).status).toBe(400);
  expect(await (await send('/auth/api/connect/apps')).json()).toEqual([]);
  const unknown = await form('revoke', { token: 'x', client_id: app.id });
  expect(unknown.json.error).toBe('invalid_client');
});

test('refuses parts of OAuth that Vocator does not have', async () => {
  const app = await makeApp({ access: 'system' });
  const forged = `${Buffer.from('{"alg":"RS256","kid":"1"}').toString('base64url')}.e30.AAAA`;
  const answers = [
    await form('token', { grant_type: 'password', ...mine(app) }),
    await form('token', { grant_type: 'client_credentials', client_assertion: forged }),
    await form('revoke', { token: forged, ...mine(app) }),
    await form('register', {}),
  ];
  for (const { status } of answers) {
    expect(status).toBeLessThan(500);
  }
  expect(answers.slice(0, 2).map(({ status }) => status)).toEqual([400, 400]);
  // Better Auth has more, and none of it is open.
  for (const path of ['register', 'create-client', 'token', 'authorize', 'get-clients']) {
    const response = await admin(`/auth/api/auth/oauth2/${path}`);
    expect(response.status).toBe(404);
  }
  const places = await vocator.browser()('/.well-known/oauth-authorization-server');
  expect(await places.json()).toMatchObject({
    issuer: vocator.publicUrl,
    token_endpoint: `${vocator.publicUrl}/api/oauth/token`,
  });
});

test('only takes safe addresses to go back to', async () => {
  const good = [
    ...['https://example.com/back?x=1', 'http://localhost:3000/', 'http://127.0.0.1/back'],
    'com.example.app:/back',
  ];
  const bad = [
    ...[
      'http://example.com',
      'javascript:alert(1)',
      'data:text/html,hi',
      'myapp://back',
      'example.com',
    ],
    ...['https://example.com/#x', 'https://me:pass@example.com', 'https://*.example.com', ''],
  ];
  expect(good.filter(isReturnAddress)).toEqual(good);
  expect(bad.filter(isReturnAddress)).toEqual([]);
  const response = await admin('/auth/api/apps', {
    json: {
      ...{ name: 'Bad', permissions: [], perMinute: 1, lastDay: null, access: 'user' },
      returnAddresses: ['http://example.com'],
    },
  });
  expect(await response.json()).toMatchObject({ code: 'app-return' });
});

test('cleaning up keeps what still works', async () => {
  const app = await makeApp();
  const { send, id } = await person({ 'contacts.view': 'all' });
  const tokens = await connect(send, app);
  await forgetTokens(db);
  expect((await renew(app, tokens.refresh_token)).status).toBe(200);
  const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
  const of = { userId: id };
  await db
    .updateTable('oauthRefreshTokens')
    .set({ expiresAt: old })
    .where('userId', '=', id)
    .execute();
  await db
    .updateTable('oauthAccessTokens')
    .set({ expiresAt: old })
    .where('userId', '=', id)
    .execute();
  await db
    .updateTable('oauthConsents')
    .set({ updatedAt: old, lastUsedAt: null })
    .where('userId', '=', of.userId)
    .execute();
  await forgetTokens(db);
  for (const table of ['oauthRefreshTokens', 'oauthAccessTokens', 'oauthConsents'] as const) {
    expect(
      await db.selectFrom(table).select('clientId').where('userId', '=', id).execute(),
    ).toEqual([]);
  }
});
