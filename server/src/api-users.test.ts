import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';

import type { SendMail } from './mail.ts';
import { sure } from './sure.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
const sent: { to: string; subject: string; text: string }[] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;
let editor: string;
let boss: string;
let administrator: string;

const all = ['users.view', 'users.edit', 'users.delete'];
const makeRole = async (name: string, permissions = {}) =>
  (
    await db
      .insertInto('roles')
      .values({ name, description: '', permissions })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

beforeAll(async () => {
  vocator = await startVocator({
    db,
    sendMail: (async (mail: (typeof sent)[number]) => void sent.push(mail)) as SendMail,
  });
  admin = await vocator.logInAsAdmin();
  editor = await makeRole('Editor', { 'contacts.view': 'all' });
  boss = await makeRole('Boss', { 'users.view': 'all', 'users.edit': 'all' });
  const role = await db
    .selectFrom('roles')
    .select('id')
    .where('admin', '=', true)
    .executeTakeFirstOrThrow();
  administrator = role.id;
  app = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Staff list', all);
  const { id: appId } = await db.selectFrom('apps').select('id').executeTakeFirstOrThrow();
  await db.insertInto('appRoles').values({ appId, roleId: editor }).execute();
});
afterEach(() => void (sent.length = 0));
afterAll(async () => {
  vocator.stop();
  await drop();
});

const refusal = async (answer: ReturnType<TestApp>) => {
  const { status, json } = await answer;
  return [status, json.code];
};
let count = 0;
const address = () => `person${++count}@example.com`;
async function invite(more: object = {}) {
  const { status, json } = await app('POST', '/users', {
    email: address(),
    roleId: editor,
    ...more,
  });
  expect(status, JSON.stringify(json)).toBe(201);
  return json;
}
const addUser = async (roleId: string) =>
  (
    await db
      .insertInto('users')
      .values({ name: 'Bo', email: address(), roleId })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;
const lastActivity = (subjectId: string) =>
  db
    .selectFrom('activity')
    .select(['kind', 'userId', 'details'])
    .where('subjectId', '=', subjectId)
    .orderBy('id', 'desc')
    .executeTakeFirst();

test('only the invited person gets the link', async () => {
  const answer = await app('POST', '/users', {
    ...{ email: 'Noor@example.com', roleId: editor, name: 'Noor', language: 'nl' },
  });
  expect(answer.status).toBe(201);
  expect(answer.json).toMatchObject({
    ...{ name: 'Noor', email: 'noor@example.com', invited: true, admin: false, active: true },
    role: { id: editor, name: 'Editor' },
  });
  expect(sent).toMatchObject([{ to: 'noor@example.com' }]);
  expect(sure(sent[0]).text).toContain('Staff list');
  const link = sure(/https?:\/\/\S+#(\S+)/.exec(sure(sent[0]).text));
  expect(JSON.stringify(answer.json)).not.toContain(link[1]);
  expect(await lastActivity(answer.json.id)).toMatchObject({
    ...{ kind: 'user.invited', userId: null, details: { app: 'Staff list', byEmail: true } },
  });
  expect(
    await refusal(app('POST', '/users', { email: 'noor@example.com', roleId: editor })),
  ).toEqual([409, 'email-taken']);
});

test('the same invitation sent twice is one email', async () => {
  const body = { email: address(), roleId: editor };
  const code = { 'Idempotency-Key': crypto.randomUUID() };
  const first = await app('POST', '/users', body, code);
  const again = await app('POST', '/users', body, code);
  expect(again.json).toEqual(first.json);
  expect(sent).toHaveLength(1);
});

test('an app only gives the roles that someone chose, and never administrator', async () => {
  const { id } = await invite();
  for (const roleId of [boss, administrator]) {
    const other = await addUser(roleId);
    for (const answer of [
      app('POST', '/users', { email: address(), roleId }),
      app('PATCH', `/users/${id}`, { roleId }),
      app('PATCH', `/users/${other}`, { name: 'Mallory' }),
      app('PATCH', `/users/${other}`, { email: 'mallory@example.com' }),
      app('PATCH', `/users/${other}`, { roleId: editor }),
      app('DELETE', `/users/${other}`),
    ]) {
      expect(await refusal(answer)).toEqual([403, 'role-not-chosen']);
    }
  }
  expect(await refusal(app('PATCH', `/users/${id}`, { roleId: crypto.randomUUID() }))).toEqual([
    ...[404, 'no-role'],
  ]);
  expect(sent).toHaveLength(1);
  const { json } = await app('GET', '/roles');
  const given = json.data.filter(({ mayGive }: { mayGive: boolean }) => mayGive);
  expect(given.map(({ id }: { id: string }) => id)).toEqual([editor]);
});

test('an administrator role in the table still gives nothing', async () => {
  const { id: appId } = await db.selectFrom('apps').select('id').executeTakeFirstOrThrow();
  await db.insertInto('appRoles').values({ appId, roleId: administrator }).execute();
  expect(await refusal(app('POST', '/users', { email: address(), roleId: administrator }))).toEqual(
    [403, 'role-not-chosen'],
  );
  await db.deleteFrom('appRoles').where('roleId', '=', administrator).execute();
});

test('changes a user, tells both addresses, and lets old links stop', async () => {
  const { id, email } = await invite();
  const links = () => db.selectFrom('userLinks').select('value').where('value', '=', id).execute();
  expect(await links()).toHaveLength(1);
  sent.length = 0;
  const next = address();
  const { json } = await app('PATCH', `/users/${id}`, { email: next });
  expect(json).toMatchObject({ email: next, active: true });
  await vi.waitFor(() =>
    expect(sent.map(({ to }) => to).toSorted()).toEqual([email, next].toSorted()),
  );
  expect(sure(sent[0]).text).toContain('Staff list');
  expect(await links()).toHaveLength(0);
  expect(await lastActivity(id)).toMatchObject({
    ...{ kind: 'user.changed', details: { email: [email, next], app: 'Staff list' } },
  });
});

test('someone who is switched off is signed out', async () => {
  const { id } = await invite();
  await db
    .insertInto('userSessions')
    .values({
      userId: id,
      token: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 1e7),
    } as never)
    .execute();
  expect((await app('PATCH', `/users/${id}`, { active: false })).json.active).toBe(false);
  expect(
    await db.selectFrom('userSessions').select('id').where('userId', '=', id).execute(),
  ).toEqual([]);
  expect(sure(await lastActivity(id)).kind).toBe('user.off');
});

test('after deleting a user, the timelines of their contacts name the app', async () => {
  const { id, name } = await invite();
  const { id: contactId } = await db
    .insertInto('contacts')
    .values({ email: address(), ownerId: id } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  expect((await app('DELETE', `/users/${id}`)).status).toBe(204);
  expect(await refusal(app('DELETE', `/users/${id}`))).toEqual([404, 'no-user']);
  const event = await db
    .selectFrom('contactEvents')
    .select(['userName', 'details'])
    .where('contactId', '=', contactId)
    .orderBy('at', 'desc')
    .executeTakeFirstOrThrow();
  expect(event).toMatchObject({
    userName: null,
    details: { owner: [name, null], reason: 'owner-deleted', app: { name: 'Staff list' } },
  });
});

test('each change needs its own permission', async () => {
  const at = { db, publicUrl: vocator.publicUrl };
  const viewer = await makeTestApp(at, 'Viewer', ['users.view']);
  const { id } = await invite();
  for (const answer of [
    viewer('POST', '/users', { email: address(), roleId: editor }),
    viewer('PATCH', `/users/${id}`, { name: 'X' }),
    viewer('DELETE', `/users/${id}`),
  ]) {
    expect(await refusal(answer)).toEqual([403, 'not-allowed']);
  }
});

test('nobody can choose a role for an app that can do more than they can', async () => {
  const keys = ['apps.view', 'apps.edit', 'users.view', 'users.edit', 'contacts.view'];
  const has = Object.fromEntries(keys.map((key) => [key, 'all' as const]));
  const person = await vocator.logInWithRole(has);
  const json = {
    ...{ name: 'By manager', permissions: ['users.edit', 'users.view'], perMinute: 6000 },
    lastDay: null,
  };
  const make = (roles: string[], send: Send = person) =>
    send('/auth/api/apps', { json: { ...json, name: crypto.randomUUID(), roles } });
  const strong = await makeRole('Strong', { 'contacts.delete': 'all' });
  expect((await make([strong])).status).toBe(403);
  expect((await make([administrator], admin)).status).toBe(400);
  expect((await make([editor])).status).toBe(201);
  const { id } = await (await make([strong], admin)).json();
  const seen = await (await person(`/auth/api/apps/${id}`)).json();
  expect(seen.app).toMatchObject({ mayManage: false, roles: [{ id: strong, name: 'Strong' }] });
  const change = { method: 'PUT', json: { ...json, roles: [] } };
  expect((await person(`/auth/api/apps/${id}`, change)).status).toBe(403);
  expect((await person(`/auth/api/apps/${id}/key`, { json: { oldKey: 'stop' } })).status).toBe(403);
  expect((await admin(`/auth/api/apps/${id}`, change)).status).toBe(200);
  expect(sure(await lastActivity(id)).details).toMatchObject({ roles: ['Strong', ''] });
});

test('without email, an app cannot invite anyone', async () => {
  const other = await createTestDatabase();
  const quiet = await startVocator({ db: other.db });
  await quiet.logInAsAdmin();
  const at = { db: other.db, publicUrl: quiet.publicUrl };
  const lonely = await makeTestApp(at, 'Lonely', all);
  const before = await other.db.selectFrom('users').select('id').execute();
  expect(
    await refusal(lonely('POST', '/users', { email: address(), roleId: sure(before[0]).id })),
  ).toEqual([409, 'cannot-email']);
  quiet.stop();
  await other.drop();
});
