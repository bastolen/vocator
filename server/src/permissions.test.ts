import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { covers, withNeeded } from './permissions.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let adminUser: { id: string; roleId: string };

const everything: Permissions = {
  'users.view': 'all',
  'users.edit': 'all',
  'users.delete': 'all',
  'activity.view': 'all',
  'plugins.view': 'all',
  'mail.view': 'all',
  'mail.edit': 'all',
};

beforeAll(async () => {
  database = await createTestDatabase();
  vocator = await startVocator({ db: database.db });
  admin = await vocator.logInAsAdmin();
  adminUser = (await (await admin('/auth/api/session')).json()).user;
});

afterAll(async () => {
  vocator?.stop();
  await database?.drop();
});

const me = async (send: Send) => (await (await send('/auth/api/session')).json()).user;
const put = (json: unknown) => ({ method: 'PUT', json });
const remove = { method: 'DELETE' };

async function makeRole(permissions: Permissions) {
  const json = { name: crypto.randomUUID(), permissions };
  return (await (await admin('/auth/api/roles', { json })).json()).id as string;
}

const invite = (send: Send, roleId: string) =>
  send('/auth/api/users', {
    json: { email: `${crypto.randomUUID()}@example.com`, roleId, send: false },
  });

async function makeUser(permissions: Permissions) {
  const roleId = await makeRole(permissions);
  const { id } = await (await invite(admin, roleId)).json();
  const change = { name: 'Someone', email: `${id}@example.com`, roleId, active: true };
  return { id: id as string, roleId, change };
}

async function expectRefused(answer: Promise<Response>, code = 'not-allowed') {
  const response = await answer;
  expect(response.status).toBe(403);
  expect((await response.json()).code).toBe(code);
}

test('each permission opens its own part and nothing else', async () => {
  const user = await makeUser({});
  const allowed: Record<string, (send: Send) => Promise<Response>> = {
    'users.view': (send) => send('/auth/api/users'),
    'users.edit': (send) => send(`/auth/api/users/${user.id}`, put(user.change)),
    'activity.view': (send) => send('/auth/api/activity'),
    'mail.view': (send) => send('/auth/api/mail'),
    'users.delete': (send) => send(`/auth/api/users/${user.id}`, remove),
  };
  for (const permission of Object.keys(allowed)) {
    const someone = await vocator.logInWithRole({ [permission]: 'all' });
    await expectRefused(someone('/auth/api/mail/defaults', put({})));
    for (const [key, ask] of Object.entries(allowed)) {
      if (key !== permission) {
        await expectRefused(ask(someone));
      }
    }
    expect((await sure(allowed[permission])(someone)).ok).toBe(true);
    await expectRefused(someone('/auth/api/roles'), 'not-allowed');
    await expectRefused(someone('/auth/api/roles', { json: { name: 'Mine', permissions: {} } }));
  }
});

test('someone with every permission cannot touch an administrator, or make one', async () => {
  const manager = await vocator.logInWithRole(everything);
  const { id, roleId } = adminUser;
  const address = `/auth/api/users/${id}`;
  const change = { name: 'Eve', email: 'eve@example.com', roleId, active: true };
  await expectRefused(manager(address, put(change)), 'role-too-high');
  await expectRefused(manager(address, put({ ...change, active: false })), 'role-too-high');
  await expectRefused(manager(address, remove), 'role-too-high');
  await expectRefused(manager(`${address}/link`, { json: { send: false } }), 'role-too-high');
  await expectRefused(invite(manager, roleId), 'role-too-high');

  const user = await makeUser({});
  const promoted = put({ ...user.change, roleId });
  await expectRefused(manager(`/auth/api/users/${user.id}`, promoted), 'role-too-high');
  expect((await me(admin)).name).toBe('Admin');
  const users = await (await admin('/auth/api/users')).json();
  expect(users.filter((user: { admin: boolean }) => user.admin)).toHaveLength(1);
});

test('nobody can change someone who may do more, or give more than they have', async () => {
  const { 'activity.view': _, ...less } = everything;
  const manager = await vocator.logInWithRole(less);
  const above = await makeUser(everything);
  const below = await makeUser({ 'users.view': 'all' });
  const address = `/auth/api/users/${above.id}`;
  await expectRefused(manager(address, put({ ...above.change, name: 'Eve' })), 'role-too-high');
  await expectRefused(manager(`${address}/link`, { json: { send: false } }), 'role-too-high');
  await expectRefused(invite(manager, above.roleId), 'role-too-high');
  const more = put({ ...below.change, roleId: above.roleId });
  await expectRefused(manager(`/auth/api/users/${below.id}`, more), 'role-too-high');

  // Also not for themselves, with a role that they may give to others.
  const { id, name, email } = await me(manager);
  const own = put({ name, email, roleId: below.roleId, active: true });
  expect((await manager(`/auth/api/users/${id}`, own)).status).toBe(400);

  const offered = (await (await manager('/auth/api/users/roles')).json()).map(
    (role: { id: string }) => role.id,
  );
  expect(offered).toContain(below.roleId);
  expect(offered).not.toContain(above.roleId);
  expect(offered).not.toContain(adminUser.roleId);
  const list = await (await manager('/auth/api/users')).json();
  const mayManage = (id: string) => list.find((user: { id: string }) => user.id === id).mayManage;
  expect([above.id, below.id, adminUser.id].map(mayManage)).toEqual([false, true, false]);
  expect(list[0]).not.toHaveProperty('permissions');

  expect((await manager(`/auth/api/users/${below.id}`, put(below.change))).ok).toBe(true);
  expect((await manager(`/auth/api/users/${below.id}`, remove)).ok).toBe(true);
});

test('whoever may delete users can delete everyone except administrators', async () => {
  const someone = await vocator.logInWithRole({ 'users.delete': 'all' });
  const above = await makeUser(everything);
  const { id, roleId } = await me(someone);
  const same = await (await invite(admin, roleId)).json();
  const address = (id: string) => `/auth/api/users/${id}`;
  expect((await someone(address(above.id), remove)).ok).toBe(true);
  expect((await someone(address(same.id), remove)).ok).toBe(true);
  await expectRefused(someone(address(adminUser.id), remove), 'role-too-high');
  expect((await someone(address(id), remove)).status).toBe(400);
  const ids = (await (await admin('/auth/api/users')).json()).map(({ id }: { id: string }) => id);
  expect(ids).toEqual(expect.arrayContaining([adminUser.id, id]));
  expect(ids).not.toContain(above.id);
  expect(ids).not.toContain(same.id);

  // An administrator can delete another one.
  const other = await (await invite(admin, adminUser.roleId)).json();
  await expectRefused(someone(address(other.id), remove), 'role-too-high');
  expect((await admin(address(other.id), remove)).ok).toBe(true);
});

test('whoever may edit users can invite them, but not delete them', async () => {
  const link = { json: { send: false } };
  const editor = await vocator.logInWithRole({ 'users.edit': 'all' });
  const others = await vocator.logInWithRole({ 'users.view': 'all', 'users.delete': 'all' });
  const { roleId } = await makeUser({});
  const { id } = await (await invite(editor, roleId)).json();
  expect((await editor(`/auth/api/users/${id}/link`, link)).ok).toBe(true);
  await expectRefused(editor(`/auth/api/users/${id}`, remove));
  await expectRefused(invite(others, roleId));
  await expectRefused(others(`/auth/api/users/${id}/link`, link));
});

test('whoever may edit items also views them, and at least as many', () => {
  const permission = (key: string, owned: boolean, needs?: string) => ({
    ...{ key, owned, needs },
    title: key,
    titles: {},
    description: key,
    descriptions: {},
  });
  const group = (owned: boolean) => [
    {
      ...{ id: 'notes', title: 'Notes', titles: {}, plugin: true },
      permissions: [
        permission('notes.view', owned),
        permission('notes.edit', true, 'notes.view'),
        permission('notes.delete', true, 'notes.view'),
      ],
    },
  ];
  const view = (permissions: Permissions, owned = true) =>
    withNeeded(permissions, group(owned))['notes.view'];
  expect(view({})).toBeUndefined();
  expect(view({ 'notes.edit': 'own' })).toBe('own');
  expect(view({ 'notes.edit': 'own' }, false)).toBe('all');
  expect(view({ 'notes.view': 'own', 'notes.edit': 'role' })).toBe('role');
  expect(view({ 'notes.view': 'all', 'notes.edit': 'own' })).toBe('all');
  expect(view({ 'notes.edit': 'all', 'notes.delete': 'own' })).toBe('all');
});

test('a role gets the permissions that the others need, and a change works at once', async () => {
  const roleId = await makeRole({ 'users.edit': 'all' });
  const roles = async () => (await (await admin('/auth/api/roles')).json()).roles;
  const saved = (await roles()).find(({ id }: { id: string }) => id === roleId);
  expect(saved.permissions).toEqual({ 'users.edit': 'all', 'users.view': 'all' });

  const someone = await vocator.logInWithRole({ 'users.view': 'all' });
  expect((await someone('/auth/api/users')).ok).toBe(true);
  const { roleId: own } = await me(someone);
  await admin(`/auth/api/roles/${own}`, put({ name: 'Nothing left', permissions: {} }));
  await expectRefused(someone('/auth/api/users'));
});

test('a role covers another when it can do at least as much', () => {
  const user = (permissions: Permissions, admin = false) => ({
    admin,
    roleId: 'mine',
    permissions,
  });
  const role = (permissions: Permissions, id = 'other') => ({ id, admin: false, permissions });
  expect(covers(user({}, true), { id: 'x', admin: true, permissions: {} })).toBe(true);
  expect(covers(user({ a: 'all' }), role({ a: 'role' }))).toBe(true);
  expect(covers(user({ a: 'role' }), role({ a: 'all' }))).toBe(false);
  expect(covers(user({ a: 'role' }), role({ a: 'own' }))).toBe(true);
  expect(covers(user({ a: 'own' }), role({ a: 'own' }))).toBe(true);
  expect(covers(user({ a: 'own' }), role({ a: 'role' }))).toBe(false);
  // The same words, but about other people.
  expect(covers(user({ a: 'role' }), role({ a: 'role' }))).toBe(false);
  expect(covers(user({ a: 'role' }), role({ a: 'role' }, 'mine'))).toBe(true);
});
