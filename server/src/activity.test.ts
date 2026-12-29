import { execFile } from 'node:child_process';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { forgetActivity, kinds, record, recordPlugins } from './activity.ts';
import { createAuth } from './auth.ts';
import type { Plugin } from './plugins.ts';
import { sure } from './sure.ts';
import { createTestDatabase, password, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let adminId: string;
let adminRole: string;
let mailWorks = true;
const mails: string[] = [];

/** Everything that may never be in an entry. */
const secrets = [password];
const links: string[] = [];

beforeAll(async () => {
  vocator = await startVocator({
    db,
    sendMail: async ({ text }) => {
      if (!mailWorks) {
        throw new Error('No mail today');
      }
      mails.push(text);
    },
  });
  admin = await vocator.logInAsAdmin();
  const { user } = await (await admin('/auth/api/session')).json();
  adminId = user.id;
  adminRole = user.roleId;
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => void (await db.deleteFrom('activity').execute()));

const put = (json: unknown) => ({ method: 'PUT', json });
const signIn = (email: string, typed = password, send = vocator.browser()) =>
  send('/auth/api/auth/sign-in/email', { json: { email, password: typed } });

/** The log from old to new, without what is different in every test. */
async function log() {
  const rows = await db.selectFrom('activity').selectAll().orderBy('at').orderBy('id').execute();
  return rows.map(({ kind, userName, subjectName, details }) => ({
    kind,
    who: userName,
    what: subjectName,
    details,
  }));
}

async function newUser(name: string) {
  const email = `${name.toLowerCase()}@example.com`;
  const { id, link } = await (
    await admin('/auth/api/users', { json: { email, roleId: adminRole } })
  ).json();
  links.push(link);
  const send = await vocator.logIn(email, link);
  await db.deleteFrom('activity').execute();
  return { id, email, name, send };
}

const by = { who: 'Admin' };

test('an invitation, the first sign-in, and signing out', async () => {
  const json = { email: 'ada@example.com', roleId: adminRole };
  const { link } = await (await admin('/auth/api/users', { json })).json();
  const ada = vocator.browser();
  const token = new URL(link).hash.slice(1);
  await ada('/auth/api/link/use', { json: { token, password, name: 'Ada Vos' } });
  await ada('/auth/api/auth/sign-out', { json: {} });
  await signIn('ada@example.com');
  const role = { name: 'Administrator', admin: true };
  expect(await log()).toEqual([
    {
      kind: 'user.invited',
      ...by,
      what: 'Ada',
      details: { email: 'ada@example.com', role, byEmail: true },
    },
    { kind: 'user.joined', who: 'Ada', what: null, details: {} },
    { kind: 'user.changed', who: 'Ada Vos', what: null, details: { name: ['Ada', 'Ada Vos'] } },
    { kind: 'login.in', who: 'Ada Vos', what: null, details: {} },
    { kind: 'login.out', who: 'Ada Vos', what: null, details: {} },
    { kind: 'login.in', who: 'Ada Vos', what: null, details: {} },
  ]);
  const addresses = await db.selectFrom('activity').select('address').distinct().execute();
  for (const { address } of addresses) {
    expect(address).toMatch(/^203\.0\.113\.\d+$/);
  }
});

test('a link for someone, by email or to pass on, and when the email fails', async () => {
  const { id, email } = await newUser('Bo');
  const make = async (send: boolean) =>
    links.push((await (await admin(`/auth/api/users/${id}/link`, { json: { send } })).json()).link);
  await make(true);
  await make(false);
  const entry = (byEmail: boolean) => ({
    kind: 'password.link',
    ...by,
    what: 'Bo',
    details: { email, byEmail },
  });
  expect(await log()).toEqual([entry(true), entry(false)]);

  mailWorks = false;
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  await make(true);
  quiet.mockRestore();
  mailWorks = true;
  expect((await log()).slice(2)).toEqual([entry(true), entry(false)]);
});

test('passwords: changed, forgotten and chosen with a link', async () => {
  const { email, send } = await newUser('Cas');
  const changed = 'another long password';
  secrets.push(changed);
  const json = { currentPassword: password, newPassword: changed, revokeOtherSessions: true };
  const before = mails.length;
  expect((await send('/auth/api/auth/change-password', { json })).status).toBe(200);
  // This email comes after the answer, and has a link too.
  await vi.waitFor(() => expect(mails).toHaveLength(before + 1));

  const ask = (email: string) =>
    vocator.browser()('/auth/api/auth/request-password-reset', { json: { email } });
  await ask('nobody@example.com');
  await ask(email);
  await vi.waitFor(() => expect(mails).toHaveLength(before + 2));
  const link = sure(sure(mails.at(-1)).match(/http\S+/))[0];
  links.push(link);
  await vocator.logIn(email, link);
  expect(await log()).toEqual([
    { kind: 'password.changed', who: 'Cas', what: null, details: {} },
    { kind: 'password.asked', who: null, what: 'Cas', details: {} },
    { kind: 'password.reset', who: 'Cas', what: null, details: {} },
    { kind: 'login.in', who: 'Cas', what: null, details: {} },
  ]);
});

test('a password that is not saved leaves no entry', async () => {
  const { email, send, id } = await newUser('Dee');
  const change = (currentPassword: string, newPassword: string) =>
    send('/auth/api/auth/change-password', { json: { currentPassword, newPassword } });
  expect((await change('wrong password', 'another long password')).ok).toBe(false);
  expect((await change(password, 'short')).ok).toBe(false);
  // The database refuses it in the end, after the entry was written.
  await sql`
    create function refuse() returns trigger language plpgsql as $$ begin raise 'refused'; end $$`.execute(
    db,
  );
  await sql`create trigger refuse before update on user_logins execute function refuse()`.execute(
    db,
  );
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await change(password, 'another long password')).ok).toBe(false);
  quiet.mockRestore();
  await sql`drop function refuse cascade`.execute(db);
  expect(await log()).toEqual([]);
  expect((await signIn(email)).status).toBe(200);
  await db.deleteFrom('users').where('id', '=', id).execute();
});

test('changes to a user, each with the old and the new value', async () => {
  const { id, email } = await newUser('Eva');
  const role = await (
    await admin('/auth/api/roles', { json: { name: 'Writer', permissions: {} } })
  ).json();
  await db.deleteFrom('activity').execute();
  const change = (json: object) =>
    admin(
      `/auth/api/users/${id}`,
      put({ name: 'Eva', email, roleId: adminRole, active: true, ...json }),
    );
  await change({});
  expect(await log()).toEqual([]);
  await change({ name: 'Eva Mol', email: 'mol@example.com', roleId: role.id, active: false });
  await change({ name: 'Eva Mol', email: 'mol@example.com', roleId: role.id });
  // A change that is refused is not in the log.
  expect((await change({ email: 'admin@example.com' })).status).toBe(409);
  await admin(`/auth/api/users/${id}`, { method: 'DELETE' });
  await admin(`/auth/api/users/${id}`, { method: 'DELETE' });
  const administrator = { name: 'Administrator', admin: true };
  const writer = { name: 'Writer', admin: false };
  expect(await log()).toEqual([
    {
      kind: 'user.changed',
      ...by,
      what: 'Eva',
      details: { name: ['Eva', 'Eva Mol'], email: [email, 'mol@example.com'] },
    },
    { kind: 'user.role', ...by, what: 'Eva', details: { role: [administrator, writer] } },
    { kind: 'user.off', ...by, what: 'Eva', details: {} },
    { kind: 'user.on', ...by, what: 'Eva Mol', details: {} },
    { kind: 'user.deleted', ...by, what: 'Eva Mol', details: { email: 'mol@example.com' } },
  ]);
});

test('people change their own name and address, and keep their entries when they are deleted', async () => {
  const { id, email, send } = await newUser('Fay');
  await send('/auth/api/account', put({ name: 'Fay', email }));
  await send('/auth/api/account', put({ name: 'Fay Bos', email: 'bos@example.com' }));
  await admin(`/auth/api/users/${id}`, { method: 'DELETE' });
  const details = { name: ['Fay', 'Fay Bos'], email: [email, 'bos@example.com'] };
  expect((await log())[0]).toEqual({ kind: 'user.changed', who: 'Fay Bos', what: null, details });

  const { entries } = await (await admin(`/auth/api/activity?person=${id}`)).json();
  expect(entries.map(({ kind }: { kind: string }) => kind)).toEqual([
    'user.deleted',
    'user.changed',
  ]);
  const { people } = await (await admin('/auth/api/activity/about')).json();
  expect(people).toContainEqual({ id, name: 'Fay Bos' });
});

test('roles, with every permission that changed', async () => {
  const make = { name: 'Editor', description: 'Writes', permissions: { 'a.view': 'own' } };
  const { id } = await (await admin('/auth/api/roles', { json: make })).json();
  expect((await admin('/auth/api/roles', { json: make })).status).toBe(409);
  await admin(`/auth/api/roles/${id}`, put(make));
  await admin(
    `/auth/api/roles/${id}`,
    put({ name: 'Author', description: 'Writes', permissions: { 'a.edit': 'all' } }),
  );
  await admin(`/auth/api/roles/${id}`, { method: 'DELETE' });
  // The administrator role stays, so there is nothing to write down.
  await admin(`/auth/api/roles/${adminRole}`, { method: 'DELETE' });
  expect(await log()).toEqual([
    {
      kind: 'role.made',
      ...by,
      what: 'Editor',
      details: { description: 'Writes', 'a.view': 'own' },
    },
    {
      kind: 'role.changed',
      ...by,
      what: 'Editor',
      details: { name: ['Editor', 'Author'], 'a.view': ['own', null], 'a.edit': [null, 'all'] },
    },
    { kind: 'role.deleted', ...by, what: 'Author', details: {} },
  ]);
});

test('the setup of the first administrator', async () => {
  const empty = await createTestDatabase();
  const fresh = await startVocator({ db: empty.db });
  const json = { name: 'Ada Vos', email: 'ada@example.com', password };
  await Promise.all([1, 2, 3].map(() => fresh.browser()('/auth/api/setup', { json })));
  const rows = await empty.db.selectFrom('activity').select(['kind', 'userName']).execute();
  expect(rows).toEqual([
    { kind: 'user.first', userName: 'Ada Vos' },
    { kind: 'login.in', userName: 'Ada Vos' },
  ]);
  fresh.stop();
  await empty.drop();
});

test('admin:create on the server', async () => {
  const args = ['--link', '--email', 'gus@example.com', '--name', 'Gus Pol'];
  const env = { ...process.env, DATABASE_URL: url, SECRET: 'x'.repeat(32), SMTP_URL: '' };
  const out = await new Promise<string>((resolve) =>
    execFile('node', ['server/src/cli.ts', 'admin:create', ...args], { env }, (_, out, error) =>
      resolve(out + error),
    ),
  );
  links.push(sure(out.match(/http\S+/))[0]);
  const { id } = await db
    .selectFrom('users')
    .select('id')
    .where('email', '=', 'gus@example.com')
    .executeTakeFirstOrThrow();
  // What the command does with a password that was typed.
  const auth = createAuth({ db, publicUrl: vocator.publicUrl, secret: 'x'.repeat(32) });
  await auth.setPassword({ id, name: 'Gus Pol' }, password);
  const what = 'Gus Pol';
  expect(await log()).toEqual([
    { kind: 'user.admin', who: null, what, details: { email: 'gus@example.com' } },
    { kind: 'password.link', who: null, what, details: {} },
    { kind: 'password.changed', who: null, what, details: {} },
  ]);
});

/** Pretends that the wait after five wrong passwords is over. */
const stopWaiting = () => sql`update login_attempts set next_at = now()`.execute(db);
/** Pretends that every wrong password was typed longer ago. */
const age = (email: string, minutes: number) =>
  sql`
    update login_attempts set failures = jsonb_set(failures, '{tries}', (
      select jsonb_agg(jsonb_set(try, '{at}', to_jsonb((try->>'at')::bigint - ${minutes * 60_000}::bigint)))
      from jsonb_array_elements(failures->'tries') as try))
    where email = ${email}`.execute(db);
const triesOf = async (email: string) => {
  const { rows } = await sql<{ count: number }>`
    select coalesce(jsonb_array_length(failures->'tries'), 0)::int as count
    from login_attempts where email = ${email}`.execute(db);
  return rows[0]?.count ?? 0;
};
/** Types a wrong password, and waits until it is counted, which the answer does not wait for. */
async function guess(email: string, send?: Send) {
  const before = await triesOf(email);
  await stopWaiting();
  expect((await signIn(email, 'my typed secret', send)).status).toBe(401);
  await vi.waitFor(async () => expect(await triesOf(email)).not.toBe(before));
}
secrets.push('my typed secret');

const failed = (what: string, attempts: number, signedIn = false) => ({
  kind: 'login.failed',
  who: null,
  what,
  details: { attempts, signedIn },
});

test('a typo is nowhere in the log, and the right password starts from zero', async () => {
  const { email } = await newUser('Hal');
  for (let round = 0; round < 2; round++) {
    await guess(email);
    await guess(email);
    expect((await signIn(email)).status).toBe(200);
  }
  const { entries } = await (await admin('/auth/api/activity')).json();
  expect(entries.map(({ kind }: { kind: string }) => kind)).toEqual(['login.in', 'login.in']);
});

test('three wrong passwords are one entry, which counts on during an attack', async () => {
  const { email } = await newUser('Ida');
  for (let count = 0; count < 3; count++) {
    await guess(email);
  }
  expect(await log()).toEqual([failed('Ida', 3)]);
  for (let count = 0; count < 4; count++) {
    await guess(email);
  }
  expect(await log()).toEqual([failed('Ida', 7)]);

  // A try during the wait is refused before the password is checked, so it does not count.
  await sql`update login_attempts set next_at = now() + interval '1 minute' where email = ${email}`.execute(
    db,
  );
  expect((await signIn(email, 'my typed secret')).status).toBe(429);
  expect(await triesOf(email)).toBe(7);

  // After fifteen minutes a new entry begins, again only after three.
  await age(email, 16);
  await guess(email);
  await guess(email);
  expect(await log()).toHaveLength(1);
  await guess(email);
  expect(await log()).toEqual([failed('Ida', 7), failed('Ida', 3)]);
});

test('wrong passwords only count together within 15 minutes', async () => {
  const { email } = await newUser('Jip');
  await guess(email);
  await age(email, 10);
  await guess(email);
  await age(email, 10);
  await stopWaiting();
  await signIn(email, 'my typed secret');
  // The first one is too long ago, so this is the second.
  await vi.waitFor(async () => {
    const { rows } = await sql<{ last: number }>`
      select (failures->'tries'->-1->>'at')::bigint::float8 as last
      from login_attempts where email = ${email}`.execute(db);
    expect(sure(rows[0]).last).toBeGreaterThan(Date.now() - 60_000);
  });
  expect(await triesOf(email)).toBe(2);
  expect(await log()).toEqual([]);
});

test('many wrong passwords at the same moment are one entry', async () => {
  const { email } = await newUser('Kim');
  await Promise.all(Array.from({ length: 5 }, () => signIn(email, 'my typed secret')));
  await vi.waitFor(async () => expect(await triesOf(email)).toBe(5));
  expect(await log()).toEqual([failed('Kim', 5)]);
});

test('wrong passwords of someone who is signed in count too, and unknown addresses never', async () => {
  const { email, send } = await newUser('Lea');
  await guess(email);
  await send('/auth/api/session/confirm', { json: { password: 'my typed secret' } });
  await vi.waitFor(async () => expect(await triesOf(email)).toBe(2));
  const json = { currentPassword: 'my typed secret', newPassword: 'another long password' };
  await send('/auth/api/auth/change-password', { json });
  await vi.waitFor(async () => expect(await log()).toEqual([failed('Lea', 3, true)]));

  for (let count = 0; count < 3; count++) {
    await guess('nobody@example.com');
  }
  expect(await log()).toHaveLength(1);
});

test('only administrators see the log, and nobody can change it', async () => {
  const editor = await vocator.logInWithRole({ 'contacts.view': 'all' });
  for (const path of ['/auth/api/activity', '/auth/api/activity/about']) {
    expect((await vocator.visitor(path)).status).toBe(401);
    const refused = await editor(path);
    expect(refused.status).toBe(403);
    expect(await refused.text()).not.toContain('Admin"');
    expect((await admin(path)).status).toBe(200);
  }
  await db.deleteFrom('activity').execute();
  const id = await record(db, { kind: 'login.in', userId: adminId });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const path of ['/auth/api/activity', `/auth/api/activity/${id}`]) {
      expect((await admin(path, { method, json: {} })).status).toBe(404);
    }
  }
  expect(await log()).toHaveLength(1);
});

test('a long log comes in pages, also when many entries have the same time', async () => {
  await sql`
    insert into activity (at, kind, user_id, user_name)
    select date_trunc('hour', now()) - (n / 40) * interval '1 hour',
      case when n % 2 = 0 then 'login.in' else 'login.out' end, ${adminId}, 'Admin'
    from generate_series(1, 230) as n`.execute(db);
  const read = async (query: string) => {
    const ids: string[] = [];
    const sizes: number[] = [];
    for (let before = ''; ;) {
      const path = `/auth/api/activity?${query}${before && `&before=${before}`}`;
      const { entries, more } = await (await admin(path)).json();
      ids.push(...entries.map(({ id }: { id: string }) => id));
      sizes.push(entries.length);
      if (!more) {
        return { ids, sizes };
      }
      before = sure(ids.at(-1));
    }
  };
  const all = await read('');
  expect(all.sizes).toEqual([50, 50, 50, 50, 30]);
  const inOrder = await db
    .selectFrom('activity')
    .select('id')
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  expect(all.ids).toEqual(inOrder.map(({ id }) => id));
  expect((await read('kind=login.in')).sizes).toEqual([50, 50, 15]);
  expect((await read(`person=${adminId}&kind=login.out`)).ids).toHaveLength(115);
  expect((await read(`person=${crypto.randomUUID()}`)).ids).toEqual([]);

  const from = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const recent = (await read(`from=${from}`)).ids.length;
  const old = (await read(`until=${from}`)).ids.length;
  expect(recent).toBeGreaterThan(0);
  expect(old).toBeGreaterThan(0);
  expect(recent + old).toBe(230);
  expect((await admin('/auth/api/activity?person=nobody')).status).toBe(400);
});

test('old entries are deleted', async () => {
  await sql`
    insert into activity (at, kind) values
      (now() - interval '32 days', 'login.in'), (now() - interval '30 days', 'login.out')`.execute(
    db,
  );
  await forgetActivity(db, 31);
  expect((await log()).map(({ kind }) => kind)).toEqual(['login.out']);
});

test.each(['0', '-1', '1.5', 'forever', ' '])(
  'Vocator does not start with ACTIVITY_DAYS=%s',
  async (days) => {
    const env = { ...process.env, DATABASE_URL: url, SECRET: 'x'.repeat(32), ACTIVITY_DAYS: days };
    const [code, output] = await new Promise<[unknown, string]>((resolve) =>
      execFile('node', ['server/src/cli.ts', 'start'], { env }, (error, out, problem) =>
        resolve([error?.code, out + problem]),
      ),
    );
    expect(code).toBe(1);
    expect(output).toContain('Set ACTIVITY_DAYS to a whole number of days, 1 or more');
  },
);

test('plugins are compared with the last start, and the first time only remembered', async () => {
  const plugin = (packageName: string, version: string) =>
    ({ packageName, version, title: packageName.toUpperCase() }) as Plugin;
  await db.deleteFrom('knownPlugins' as never).execute();
  await recordPlugins(db, [plugin('a', '1.0.0'), plugin('b', '1.0.0')]);
  await recordPlugins(db, [plugin('a', '1.0.0'), plugin('b', '1.0.0')]);
  expect(await log()).toEqual([]);
  const next = [plugin('b', '1.1.0'), plugin('c', '2.0.0')];
  await Promise.all([recordPlugins(db, next), recordPlugins(db, next)]);
  expect(await log()).toEqual([
    { kind: 'plugin.updated', who: null, what: 'B', details: { version: ['1.0.0', '1.1.0'] } },
    { kind: 'plugin.added', who: null, what: 'C', details: { version: '2.0.0' } },
    { kind: 'plugin.removed', who: null, what: 'A', details: { version: '1.0.0' } },
  ]);
});

test('an entry never holds a password, a link or a code', async () => {
  // Go through every way to give a password or a link once more, and look at the raw table.
  const { id, email, send } = await newUser('Max');
  for (let count = 0; count < 3; count++) {
    await guess(email);
  }
  await stopWaiting();
  const json = { currentPassword: password, newPassword: 'another long password' };
  await send('/auth/api/auth/change-password', { json });
  const { link } = await (await admin(`/auth/api/users/${id}/link`, { json: {} })).json();
  links.push(link);
  await vocator.logIn(email, link);
  const { rows } = await sql<{ all: string }>`
    select string_agg(activity::text, ' ') as all from activity`.execute(db);
  expect((await log()).length).toBeGreaterThan(3);
  for (const secret of [...secrets, ...links.map((link) => new URL(link).hash.slice(1))]) {
    expect(secret.length).toBeGreaterThan(10);
    expect(sure(rows[0]).all).not.toContain(secret);
  }
  expect(sure(rows[0]).all).not.toMatch(/argon2|http|reset-password/);
});

test('the filter offers every kind', async () => {
  const about = await (await admin('/auth/api/activity/about')).json();
  expect(about).toMatchObject({ days: 31, kinds: [...kinds], plugins: [] });
});
