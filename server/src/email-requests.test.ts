import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Email } from '@vocator/emails';
import type { Permissions } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, password, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: (Email & { to: string })[] = [];
let sendMail = async (mail: Email & { to: string }): Promise<unknown> => mails.push(mail);
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let adminRole: string;

beforeAll(async () => {
  vocator = await startVocator({ db, sendMail: (mail) => sendMail(mail) });
  admin = await vocator.logInAsAdmin();
  adminRole = (await me(admin)).roleId;
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  sendMail = async (mail) => mails.push(mail);
  await db.deleteFrom('emailChangeRequests').execute();
  await db.deleteFrom('activity').execute();
  mails.length = 0;
});

const editor: Permissions = { 'users.view': 'all', 'users.edit': 'all' };
const own = '/auth/api/account/email-request';
const list = '/auth/api/users/email-requests';
const put = (json: unknown) => ({ method: 'PUT', json });
const me = async (send: Send) => (await (await send('/auth/api/session')).json()).user;
const newAddress = () => `new-${crypto.randomUUID()}@example.com`;
const ask = (send: Send, email: string) => send(own, { json: { email } });
const decide = (send: Send, id: string, choice: 'approve' | 'decline') =>
  send(`${list}/${id}/${choice}`, { method: 'POST' });
const openRequests = async (send = admin) => (await (await send(list)).json()) as Json[];
const currentRequest = async (send: Send) => (await (await send(own)).json()).request;
const kinds = async () =>
  (
    await db
      .selectFrom('activity')
      .select('kind')
      .where('kind', 'like', 'request.%')
      .orderBy('id')
      .execute()
  ).map(({ kind }) => kind);
const refusal = async (answer: Response | Promise<Response>) => {
  const response = await answer;
  return [response.status, (await response.json()).code];
};

/** Someone with an open request. */
async function withRequest(permissions: Permissions = {}) {
  const send = await vocator.logInWithRole(permissions);
  const { id: userId, email: before, roleId } = await me(send);
  const after = newAddress();
  const response = await ask(send, after);
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  const change = {
    name: 'Someone',
    email: before as string,
    roleId: roleId as string,
    active: true,
  };
  return { send, id, userId: userId as string, before: before as string, after, change };
}

/** From here on, counts only the emails to these people. Those to administrators can still arrive. */
function onlyMailsTo(...people: string[]) {
  sendMail = async (mail) => people.includes(mail.to) && mails.push(mail);
  mails.length = 0;
}

test('only who may edit users changes their own address, and everyone their own name', async () => {
  const send = await vocator.logInWithRole({ 'users.view': 'all', 'users.delete': 'all' });
  const { email } = await me(send);
  const account = (json: object, by = send) => by('/auth/api/account', put(json));
  expect(await refusal(account({ name: 'Eve', email: newAddress() }))).toEqual([
    403,
    'not-allowed',
  ]);
  expect(await me(send)).toMatchObject({ name: 'Someone', email });
  expect((await account({ name: 'Eve' })).status).toBe(200);
  expect((await account({ name: 'Eva', email: email.toUpperCase() })).status).toBe(200);
  expect(await me(send)).toMatchObject({ name: 'Eva', email });

  const other = await vocator.logInWithRole(editor);
  const changed = newAddress();
  expect((await account({ name: 'Ed', email: changed }, other)).status).toBe(200);
  expect(await me(other)).toMatchObject({ name: 'Ed', email: changed });
});

test('no other address of the server changes an email address', async () => {
  const send = await vocator.logInWithRole({});
  const { email, id, roleId } = await me(send);
  const wanted = newAddress();
  const json = { email: wanted, newEmail: wanted, name: 'Eve', roleId, active: true };
  for (const path of ['change-email', 'update-user', 'admin/update-user', 'verify-email']) {
    for (const method of ['POST', 'PUT', 'PATCH']) {
      expect((await send(`/auth/api/auth/${path}`, { method, json })).status).toBe(404);
    }
  }
  expect((await send(`/auth/api/users/${id}`, put(json))).status).toBe(403);
  expect((await send('/auth/api/account/mode', put({ mode: 'dark', email: wanted }))).ok).toBe(
    true,
  );
  const change = { currentPassword: password, newPassword: password, email: wanted };
  expect((await send('/auth/api/auth/change-password', { json: change })).ok).toBe(true);
  expect((await me(send)).email).toBe(email);
});

test('a request goes to every active administrator, and changes nothing yet', async () => {
  const inactive = await db
    .insertInto('users')
    .values([
      { name: 'Off', email: 'off@example.com', roleId: adminRole, active: false },
      { name: 'Invited', email: 'invited@example.com', roleId: adminRole },
    ])
    .returning('id')
    .execute();
  const { send, id, before, after } = await withRequest();
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  const [mail] = mails;
  expect(sure(mail).to).toBe('admin@example.com');
  const link = `${vocator.publicUrl}/auth/settings/users?request=${id}`;
  for (const part of ['Someone', before, after, link]) {
    expect(sure(mail).text).toContain(part);
  }

  expect((await me(send)).email).toBe(before);
  expect(await currentRequest(send)).toMatchObject({ id, email: after });
  expect(await openRequests()).toEqual([
    { id, name: 'Someone', before, after, taken: false, requestedAt: expect.any(String) },
  ]);
  expect(await kinds()).toEqual(['request.made']);
  await db
    .deleteFrom('users')
    .where(
      'id',
      'in',
      inactive.map(({ id }) => id),
    )
    .execute();
});

test('a request needs a recent password, another address and no open request', async () => {
  const send = await vocator.logInWithRole({});
  const { id, email } = await me(send);
  await sql`update user_sessions set confirmed_at = now() - interval '16 minutes' where user_id = ${id}`.execute(
    db,
  );
  expect(await refusal(ask(send, newAddress()))).toEqual([403, 'confirm-password']);
  await send('/auth/api/session/confirm', { json: { password } });
  expect(await refusal(ask(send, email))).toEqual([400, 'same-email']);
  expect(await refusal(ask(send, 'nonsense'))).toEqual([400, 'check-input']);
  const answers = await Promise.all([ask(send, newAddress()), ask(send, newAddress())]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await refusal(ask(send, newAddress()))).toEqual([409, 'request-open']);
  expect(await openRequests()).toHaveLength(1);
  expect((await vocator.visitor(own)).status).toBe(401);
});

test('someone withdraws their own request, and can make three in a day', async () => {
  const { send, id } = await withRequest();
  const withdraw = () => send(own, { method: 'DELETE' });
  expect((await withdraw()).ok).toBe(true);
  expect((await withdraw()).ok).toBe(true);
  expect(await currentRequest(send)).toBe(null);
  expect(await refusal(decide(admin, id, 'approve'))).toEqual([404, 'no-request']);
  expect(await kinds()).toEqual(['request.made', 'request.withdrawn']);

  for (let count = 2; count <= 3; count++) {
    expect((await ask(send, newAddress())).status).toBe(201);
    await withdraw();
  }
  expect(await refusal(ask(send, newAddress()))).toEqual([429, 'too-many-requests']);
  await sql`update email_limits set since = now() - interval '25 hours'`.execute(db);
  expect((await ask(send, newAddress())).status).toBe(201);
});

test('approving changes the address, tells both and ends password links', async () => {
  const { send, id, userId, before, after } = await withRequest();
  onlyMailsTo(before, after);
  const { link } = await (
    await admin(`/auth/api/users/${userId}/link`, { json: { send: false } })
  ).json();
  await db.deleteFrom('activity').execute();

  expect((await decide(admin, id, 'approve')).status).toBe(200);
  expect((await me(send)).email).toBe(after);
  expect(await currentRequest(send)).toBe(null);
  await vi.waitFor(() => expect(mails).toHaveLength(2));
  expect(mails.map(({ to }) => to).sort()).toEqual([before, after].sort());
  const { address } = await db.selectFrom('activity').select('address').executeTakeFirstOrThrow();
  for (const { text } of mails) {
    expect(text).toContain('by Admin.');
    expect(text).not.toContain(address);
  }
  const token = new URL(link).hash.slice(1);
  expect((await vocator.visitor('/auth/api/link', { json: { token } })).status).toBe(400);
  const [entry] = await db.selectFrom('activity').selectAll().execute();
  expect(entry).toMatchObject({
    ...{ kind: 'request.approved', userName: 'Admin', subjectId: userId },
    details: { email: [before, after] },
  });
});

test('declining tells who asked, and changes nothing', async () => {
  const { send, id, before, after } = await withRequest();
  onlyMailsTo(before);
  expect((await decide(admin, id, 'decline')).status).toBe(200);
  expect((await me(send)).email).toBe(before);
  expect(await openRequests()).toEqual([]);
  await vi.waitFor(() => expect(mails).toHaveLength(1));
  expect(sure(mails[0]).to).toBe(before);
  for (const part of ['Admin declined', after]) {
    expect(sure(mails[0]).text).toContain(part);
  }
  expect(await kinds()).toEqual(['request.made', 'request.declined']);
});

test('two decisions at once: only the first one counts', async () => {
  for (const choices of [
    ['approve', 'approve'],
    ['approve', 'decline'],
  ] as const) {
    await db.deleteFrom('activity').execute();
    const { id } = await withRequest();
    const answers = await Promise.all(choices.map((choice) => decide(admin, id, choice)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 404]);
    expect(await kinds()).toHaveLength(2);
  }
});

test('only who may change the address of someone decides, with the role of that moment', async () => {
  const viewer = await vocator.logInWithRole({ 'users.view': 'all', 'users.delete': 'all' });
  const manager = await vocator.logInWithRole(editor);
  const below = await withRequest();
  const above = await withRequest({ 'activity.view': 'all' });

  expect((await viewer(list)).status).toBe(403);
  expect(await refusal(decide(viewer, below.id, 'approve'))).toEqual([403, 'not-allowed']);
  expect(await refusal(decide(below.send, below.id, 'approve'))).toEqual([403, 'not-allowed']);
  expect((await openRequests(manager)).map(({ id }) => id)).toEqual([below.id]);
  expect((await openRequests()).map(({ id }) => id)).toEqual([below.id, above.id]);
  for (const choice of ['approve', 'decline'] as const) {
    expect(await refusal(decide(manager, above.id, choice))).toEqual([403, 'role-too-high']);
  }

  // Someone who became an administrator is only for administrators.
  const promoted = put({ ...below.change, roleId: adminRole });
  expect((await admin(`/auth/api/users/${below.userId}`, promoted)).ok).toBe(true);
  expect(await openRequests(manager)).toEqual([]);
  expect(await refusal(decide(manager, below.id, 'approve'))).toEqual([403, 'role-too-high']);
  expect((await decide(admin, below.id, 'approve')).ok).toBe(true);
  const { email } = await db
    .selectFrom('users')
    .select('email')
    .where('id', '=', below.userId)
    .executeTakeFirstOrThrow();
  expect(email).toBe(below.after);
});

test('deciding needs a recent password', async () => {
  const { id } = await withRequest();
  const manager = await vocator.logInWithRole(editor);
  const { id: userId } = await me(manager);
  await sql`update user_sessions set confirmed_at = now() - interval '16 minutes' where user_id = ${userId}`.execute(
    db,
  );
  for (const choice of ['approve', 'decline'] as const) {
    expect(await refusal(decide(manager, id, choice))).toEqual([403, 'confirm-password']);
  }
  expect(await openRequests()).toHaveLength(1);
});

test('a taken address is only told to who decides', async () => {
  const send = await vocator.logInWithRole({});
  const free = await vocator.logInWithRole({});
  const answers = [await ask(send, 'Admin@example.com'), await ask(free, newAddress())];
  expect(answers.map(({ status }) => status)).toEqual([201, 201]);
  const bodies = await Promise.all(answers.map((answer) => answer.json()));
  expect(bodies.map((body) => Object.keys(body))).toEqual([['id'], ['id']]);
  expect(Object.keys(await currentRequest(send)).sort()).toEqual(['email', 'id', 'requestedAt']);

  expect((await openRequests()).map(({ taken }) => taken)).toEqual([true, false]);
  const { id } = bodies[0];
  expect(await refusal(decide(admin, id, 'approve'))).toEqual([409, 'email-taken']);
  expect(await openRequests()).toHaveLength(2);
  expect((await decide(admin, id, 'decline')).ok).toBe(true);
});

test('a request ends when the account is switched off, deleted or gets another address', async () => {
  const address = ({ userId }: { userId: string }) => `/auth/api/users/${userId}`;
  const off = await withRequest();
  await admin(address(off), put({ ...off.change, active: false }));
  const deleted = await withRequest();
  await admin(address(deleted), { method: 'DELETE' });
  const changed = await withRequest();
  await admin(address(changed), put({ ...changed.change, email: newAddress() }));
  // Another name or role is no reason to end it.
  const renamed = await withRequest();
  await admin(address(renamed), put({ ...renamed.change, name: 'Renamed' }));

  for (const { id } of [off, deleted, changed]) {
    expect(await refusal(decide(admin, id, 'approve'))).toEqual([404, 'no-request']);
  }
  expect(await openRequests()).toMatchObject([{ id: renamed.id, name: 'Renamed' }]);
});

test('without email, the request is still there', async () => {
  const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
  sendMail = async () => {
    throw new Error('The mail server is gone.');
  };
  const { id } = await withRequest();
  await vi.waitFor(() => expect(silent).toHaveBeenCalled());
  expect((await openRequests()).map((request) => request.id)).toEqual([id]);
  expect((await decide(admin, id, 'approve')).ok).toBe(true);
  await vi.waitFor(() => expect(silent.mock.calls.length).toBeGreaterThan(2));
  silent.mockRestore();

  const { db: other, drop } = await createTestDatabase();
  const quiet = await startVocator({ db: other });
  try {
    const boss = await quiet.logInAsAdmin();
    const send = await quiet.logInWithRole({});
    expect((await ask(send, newAddress())).status).toBe(201);
    expect(await openRequests(boss)).toHaveLength(1);
  } finally {
    quiet.stop();
    await drop();
  }
});
