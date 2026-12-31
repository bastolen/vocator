import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as ask } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { Router } from 'express';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { createApp } from '../app.ts';
import { sure } from '../sure.ts';
import type { Json } from '../testing-json.ts';
import { createTestDatabase, freePort, startVocator, testSecret } from '../testing.ts';
import { createDevTools } from './index.ts';

const root = resolve(import.meta.dirname, '../../..');
const { db, url, drop } = await createTestDatabase();
const port = await freePort();
const publicUrl = `http://localhost:${port}`;
const cookiePrefix = `vocator-${port}`;
const options = {
  ...{ db, publicUrl, cookiePrefix, secret: testSecret, host: '127.0.0.1' },
  ...{ database: 'vocator', inbox: 'http://localhost:4103' },
};

const folder = await mkdtemp(join(tmpdir(), 'vocator-dev-tools-'));
process.env.FILES_DIR = folder;

let stop: () => void;
beforeAll(async () => {
  const app = await createApp({
    ...options,
    ...{ pluginsDir: '/nowhere', webDir: '/nowhere', activityDays: 31 },
    log: Router().use(await createDevTools(options)),
  });
  const server = app.listen(port, '127.0.0.1');
  await once(server, 'listening');
  stop = () => server.close();

  await db
    .insertInto('roles')
    .values({ name: 'Reader', description: '', permissions: {} })
    .execute();
  await addUser('Noor', 'noor@ateliernoord.example', true);
  await addUser('Ruben', 'ruben@ateliernoord.example', false);
});
afterAll(async () => {
  stop();
  await drop();
  await rm(folder, { recursive: true });
});

const addUser = (name: string, email: string, admin: boolean) =>
  sql`
    insert into users (name, email, role_id)
    select ${name}, ${email}, id from roles where admin = ${admin} limit 1`.execute(db);

interface Sent {
  json?: unknown;
  headers?: Record<string, string>;
}

/** With `node:http`, because `fetch` does not send another Host. */
async function send(path: string, { json, headers }: Sent = {}) {
  const request = ask(`http://127.0.0.1:${port}${path}`, {
    method: json ? 'POST' : 'GET',
    headers: {
      ...{ host: `localhost:${port}`, 'content-type': 'application/json' },
      ...(json ? { origin: publicUrl } : {}),
      ...headers,
    },
  });
  request.end(json && JSON.stringify(json));
  const [response] = await once(request, 'response');
  const body = (await response.toArray()).join('');
  return {
    status: response.statusCode as number,
    cookie: (response.headers['set-cookie']?.[0] ?? '') as string,
    json: response.headers['content-type']?.includes('json') ? JSON.parse(body) : undefined,
  };
}

const about = async (headers = {}) => (await send('/dev-tools', { headers })).json;
const count = async (
  table: 'contacts' | 'emails' | 'patterns' | 'forms' | 'pages' | 'campaigns' | 'users',
) =>
  Number(
    sure((await sql<{ n: string }>`select count(*) n from ${sql.table(table)}`.execute(db)).rows[0])
      .n,
  );

async function signIn(name: string) {
  const { users } = await about();
  const user = users.find((one: { name: string }) => one.name === name).id;
  const { status, cookie } = await send('/dev-tools/sign-in', { json: { user } });
  expect(status).toBe(200);
  return { cookie: sure(cookie.split(';')[0]) };
}

test('one click signs in as the administrator, without a password or a second step', async () => {
  const { users } = await about();
  expect(users.map(({ name }: { name: string }) => name)).toEqual(['Noor', 'Ruben']);
  const headers = await signIn('Noor');
  const session = await send('/auth/api/session', { headers });
  expect(session.json).toMatchObject({ user: { name: 'Noor', admin: true }, settingUp: null });
  // Only for administrators who gave their password a moment ago.
  expect((await send('/auth/api/roles', { headers })).status).toBe(200);
  const role = { name: 'New', description: '', permissions: {} };
  expect((await send('/auth/api/roles', { headers, json: role })).status).toBe(201);
  expect((await about(headers)).user).toBe(users[0].id);
});

test('someone else has only their own permissions, and signing out works', async () => {
  const headers = await signIn('Ruben');
  expect((await send('/auth/api/roles', { headers })).status).toBe(403);
  expect((await send('/auth/api/auth/sign-out', { headers, json: {} })).status).toBe(200);
  expect((await send('/auth/api/session', { headers })).json.user).toBeNull();
});

test('each folder has cookies with another name, so they do not sign each other out', async () => {
  expect((await signIn('Noor')).cookie).toMatch(`${cookiePrefix}.session_token=`);
});

test('every tool adds what someone asks for, and leaves the rest alone', async () => {
  const headers = await signIn('Noor');
  const [mine] = await db
    .insertInto('contacts')
    .values({ firstName: 'Mine', email: 'mine@example.com' })
    .returningAll()
    .execute();
  const { tools } = await about();
  expect(tools.map(({ key }: { key: string }) => key)).toEqual([
    ...['contacts', 'contact-fields', 'visitors', 'scores', 'emails', 'patterns'],
    ...[
      'files',
      'forms',
      'form-entries',
      'pages',
      'sent-emails',
      'website-views',
      'website-visits',
      'campaigns',
      'categories',
      'dashboard',
    ],
  ]);
  const tables: Record<string, number> = {
    ...{
      contacts: 0,
      visitors: 0,
      emails: 1,
      patterns: 2,
      forms: 3,
      pages: 4,
      campaigns: 5,
      dashboard: 0,
    },
  };
  const counted = ['contacts', 'emails', 'patterns', 'forms', 'pages', 'campaigns'] as const;
  const counts = () => Promise.all(counted.map(count));
  for (const { key } of tools) {
    const before = await counts();
    // Twice, because nothing of the first time may be in the way.
    for (const n of [300, 7]) {
      expect((await send(`/dev-tools/tools/${key}`, { json: { count: n } })).status).toBe(200);
    }
    const after = await counts();
    expect(after).toEqual(before.map((n, at) => (at === tables[key] ? n + 307 : n)));
  }
  expect(await db.selectFrom('mediaFiles').select('id').execute()).toHaveLength(307);
  const entries = await db.selectFrom('formEntries').select(['spam', 'contactId']).execute();
  expect(entries).toHaveLength(307);
  // As in Vocator itself, what looks like spam belongs to nobody.
  expect(entries.filter(({ spam, contactId }) => spam && contactId)).toEqual([]);
  expect(
    await db.selectFrom('contacts').selectAll().where('id', '=', sure(mine).id).execute(),
  ).toEqual([mine]);

  // Vocator can read all of it.
  const { rows } = await sql<{ known: boolean; days: number; wrong: number }>`
    select known, count(distinct created_at::date)::int as days,
      count(*) filter (where active_at < created_at or active_at > now() or created_at > now())::int
        as wrong
    from contacts group by known order by known`.execute(db);
  expect(rows).toEqual([
    { known: false, days: expect.any(Number), wrong: 0 },
    { known: true, days: expect.any(Number), wrong: 0 },
  ]);
  for (const { days } of rows) {
    expect(days).toBeGreaterThan(100);
  }
  // Families share an address, and nobody else does.
  const shared = await sql<{ people: number }>`
    select count(*)::int as people from contacts where email is not null
    group by email having count(*) > 1`.execute(db);
  expect(shared.rows.length).toBe(11);
  expect(shared.rows.every(({ people }) => people === 2)).toBe(true);
  const [email] = await db.selectFrom('emails').select('id').limit(1).execute();
  expect((await send(`/auth/api/emails/${sure(email).id}/preview`, { headers })).status).toBe(200);
  expect((await send('/auth/api/patterns', { headers })).json).toHaveLength(307);
});

test('the example fields have values that fit together, and leave the rest alone', async () => {
  const fill = async () => {
    const { json } = await send('/dev-tools/tools/contact-fields', { json: { count: 1000 } });
    const contacts = await db.selectFrom('contacts').selectAll().orderBy('id').execute();
    const fields = await db.selectFrom('contactFields').selectAll().orderBy('id').execute();
    const groups = await db.selectFrom('contactFieldGroups').selectAll().orderBy('id').execute();
    const { rows } = await sql`select count(*) from contact_events`.execute(db);
    return { contacts, fields, groups, events: rows, added: json.added };
  };
  const own = { portfolio: 'https://mine.example.com' };
  const [mine] = await db
    .insertInto('contacts')
    .values({ firstName: 'Mine', email: 'me@example.com', fields: JSON.stringify(own) })
    .returningAll()
    .execute();
  const id = crypto.randomUUID().slice(-12);
  await db
    .insertInto('contacts')
    .values({ email: `contact.${id}@example.com`, fields: JSON.stringify({ city: 'Gouda' }) })
    .execute();

  const first = await fill();
  // Nothing is added twice, also not a field that someone changed, or a group with another name.
  await db
    .updateTable('contactFieldGroups')
    .set({ title: 'Money' })
    .where('title', '=', 'Billing')
    .execute();
  await db
    .updateTable('contactFields')
    .set({ title: 'Class' })
    .where('name', '=', 'course')
    .execute();
  const second = await fill();
  expect(first.added).toBeGreaterThan(0);
  expect(second.added).toBe(0);
  expect(second.contacts).toEqual(first.contacts);
  expect(second.events).toEqual(first.events);
  expect(second.fields.map(({ title }) => title)).toContain('Class');
  expect(second.groups.map(({ title }) => title)).toEqual(['', 'Courses', 'Preferences', 'Money']);

  expect(first.contacts.find((contact) => contact.id === sure(mine).id)).toEqual(mine);
  const filled = sure(first.contacts.find(({ email }) => email?.includes(id)));
  expect(filled.fields).toMatchObject({ city: 'Gouda', interests: expect.any(Array) });
  const [event] = await db
    .selectFrom('contactEvents')
    .selectAll()
    .where('contactId', '=', filled.id)
    .execute();
  expect(event).toMatchObject({ kind: 'contact.changed', details: { plugin: 'Example data' } });

  // A course never ends before it starts.
  const people = first.contacts.map(({ fields, createdAt }) => ({
    ...(fields as Json),
    createdAt,
  }));
  const students = people.filter(({ course }) => course);
  expect(students.length).toBeGreaterThan(100);
  for (const { createdAt, trial_lesson, course_start, course_end, course_rating } of students) {
    expect(course_start > createdAt.toISOString() && course_start < course_end).toBe(true);
    if (trial_lesson) {
      expect(trial_lesson < course_start).toBe(true);
    }
    if (course_rating) {
      expect(new Date(course_end).getTime()).toBeLessThan(Date.now());
    }
  }
  const drawing = students.filter(({ course }) => course === 'life_drawing');
  expect(drawing.every(({ interests }) => interests.includes('drawing'))).toBe(true);
  // The timeline never has a value of a sensitive field.
  const { rows: leaks } = await sql`
    select from contact_events where details #> '{fields,allergies}' <> 'null'`.execute(db);
  expect(leaks).toEqual([]);
});

test('it asks for the name of the database when someone has their own data in it', async () => {
  await addUser('Someone', 'someone@example.com', true);
  onTestFinished(async () => {
    await db.deleteFrom('users').where('email', '=', 'someone@example.com').execute();
  });
  expect((await about()).hasOwnData).toBe(true);
  const before = await count('contacts');
  for (const confirmed of [undefined, '', 'another']) {
    const answer = await send('/dev-tools/tools/contacts', { json: { count: 1, confirmed } });
    expect(answer).toMatchObject({ status: 409, json: { code: 'confirm-database' } });
  }
  expect(await count('contacts')).toBe(before);
  const json = { count: 1, confirmed: 'vocator' };
  expect((await send('/dev-tools/tools/contacts', { json })).status).toBe(200);
  expect(await count('contacts')).toBe(before + 1);
});

test('the example users only go in a database without users', async () => {
  const before = await count('users');
  expect((await send('/dev-tools/examples', { json: {} })).status).toBe(409);
  expect(await count('users')).toBe(before);
});

test.each([
  ['another computer', { 'x-forwarded-for': '192.168.1.20' }],
  ['another computer behind two proxies', { 'x-forwarded-for': '203.0.113.5, 127.0.0.1' }],
  ['a tunnel', { 'x-forwarded-host': 'vocator.example.com' }],
  ['another name for this computer', { host: 'vocator.example.com' }],
  ['a name that only starts like it', { host: 'localhost.example.com' }],
  ['a proxy that uses Forwarded', { forwarded: 'for=203.0.113.5' }],
])('there is nothing for %s', async (_who, headers) => {
  const { users } = await about();
  for (const [path, json] of [
    ['', undefined],
    ['/sign-in', { user: users[0].id }],
    ['/tools/contacts', { count: 1 }],
    ['/examples', {}],
  ] as const) {
    const answer = await send(`/dev-tools${path}`, { headers, json });
    expect(answer).toMatchObject({ status: 404, cookie: '' });
  }
});

test('another website cannot use it', async () => {
  const { users } = await about();
  for (const origin of ['https://example.com', 'null', 'http://localhost:1', '']) {
    const answer = await send('/dev-tools/sign-in', {
      ...{ headers: { origin }, json: { user: users[0].id } },
    });
    expect(answer).toMatchObject({ status: 403, cookie: '' });
  }
});

test('it refuses to start for a real Vocator', async () => {
  await expect(createDevTools({ ...options, host: '0.0.0.0' })).rejects.toThrow('localhost');
  await expect(
    createDevTools({ ...options, publicUrl: 'https://vocator.example.com' }),
  ).rejects.toThrow('localhost');
  vi.stubEnv('NODE_ENV', 'production');
  onTestFinished(() => void vi.unstubAllEnvs());
  await expect(createDevTools(options)).rejects.toThrow('not for a real one');
});

test('`dev.ts` stops when someone starts it as a real Vocator', async () => {
  const env = { ...process.env, NODE_ENV: 'production', DATABASE_URL: url };
  const file = join(root, 'server/src/dev.ts');
  await expect(promisify(execFile)(process.execPath, [file], { env })).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining('not for a real one'),
  });
});

test('a real Vocator has no address for it', async () => {
  const { db, drop } = await createTestDatabase();
  const vocator = await startVocator({ db });
  onTestFinished(async () => {
    vocator.stop();
    await drop();
  });
  expect((await vocator.visitor('/dev-tools')).status).toBe(404);
  expect((await vocator.visitor('/dev-tools/sign-in', { json: {} })).status).toBe(404);
});

test('nothing that `vocator` starts loads it', () => {
  const found = new Set<string>();
  const follow = (file: string) => {
    if (found.has(file) || !existsSync(file)) {
      return;
    }
    found.add(file);
    for (const [, path] of readFileSync(file, 'utf8').matchAll(/['"](\.{1,2}\/[^'"]+\.ts)['"]/g)) {
      follow(join(dirname(file), sure(path)));
    }
  };
  follow(join(root, 'server/src/cli.ts'));
  expect(found).toContain(join(root, 'server/src/auth.ts'));
  expect([...found].filter((file) => /dev-tools|\/dev\.ts$/.test(file))).toEqual([]);
});

test('the Docker image leaves it out', () => {
  const ignored = readFileSync(join(root, '.dockerignore'), 'utf8').split('\n');
  expect(ignored).toEqual(expect.arrayContaining(['server/src/dev.ts', 'server/src/dev-tools']));
  // A later line with a ! would bring them back.
  expect(ignored.slice(ignored.indexOf('server/src/dev.ts')).join('\n')).not.toContain('!');
});
