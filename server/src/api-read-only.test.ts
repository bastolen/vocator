import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;
let nobody: TestApp;
beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  const at = { db, publicUrl: vocator.publicUrl };
  const all = ['emails', 'patterns', 'pages', 'contacts', 'users', 'activity'].map(
    (part) => `${part}.view`,
  );
  app = await makeTestApp(at, 'Report', all);
  nobody = await makeTestApp(at, 'Nothing', ['fields.view']);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

async function ok(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  expect(status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}
const refusal = async (sent: ReturnType<TestApp>) => {
  const { status, json } = await sent;
  return [status, json.code];
};
const made = async (path: string, json: object) =>
  (await (await admin(`/auth/api/${path}`, { json })).json()).id as string;

test('every one of these needs its own permission, and can only be read', async () => {
  for (const path of [
    ...['emails', 'patterns', 'themes', 'pages', 'imports', 'users', 'roles', 'activity'],
  ]) {
    expect(await refusal(nobody('GET', `/${path}`)), path).toEqual([403, 'not-allowed']);
    expect((await app('GET', `/${path}`)).status, path).toBe(200);
  }
  for (const path of ['emails', 'patterns', 'themes', 'pages', 'imports', 'roles', 'activity']) {
    expect((await app('POST', `/${path}`, {})).status, path).toBeGreaterThanOrEqual(404);
  }
});

test('gives an email with its versions and the finished HTML', async () => {
  const id = await made('emails', { name: 'Open day' });
  const { draft, revision } = await (await admin(`/auth/api/emails/${id}`)).json();
  const to = '0'.repeat(32);
  const field = { type: 'field', field: 'contact:first_name', fallback: 'you' };
  const content = {
    ...draft,
    subject: [{ type: 'text', text: 'Hello ' }, field],
    blocks: [
      { id: 'a', type: 'text', lines: [{ text: [{ type: 'text', text: 'Come and see' }] }] },
    ],
  };
  const saved = await admin(`/auth/api/emails/${id}`, {
    ...{ method: 'PUT', json: { name: 'Open day', content, from: [revision], to } },
  });
  expect(saved.status).toBe(200);
  expect((await ok(app('GET', '/emails'))).data).toMatchObject([
    { id, name: 'Open day', version: null, changed: true, changedBy: expect.any(String) },
  ]);
  const shown = await ok(app('GET', `/emails/${id}/content`));
  expect(shown).toMatchObject({ version: null, subject: 'Hello you' });
  expect(shown.html).toContain('Come and see');
  expect(shown.text).toContain('Come and see');
  const published = await admin(`/auth/api/emails/${id}/publish`, { json: { revision: to } });
  expect(published.status).toBe(201);
  const email = await ok(app('GET', `/emails/${id}`));
  expect(email).toMatchObject({ version: 1, changed: false, versions: [{ number: 1 }] });
  const { version } = await ok(app('GET', `/emails/${id}/content?version=${email.versions[0].id}`));
  expect(version).toBe(1);
  const other = crypto.randomUUID();
  expect(await refusal(app('GET', `/emails/${other}`))).toEqual([404, 'no-email']);
  expect(await refusal(app('GET', `/emails/${id}/content?version=${other}`))).toEqual([
    ...[404, 'no-version'],
  ]);
});

test('gives patterns and themes, and not the deleted ones', async () => {
  const lines = [{ text: [{ type: 'text', text: 'Our address' }] }];
  const content = { format: 3, blocks: [{ id: 'a', type: 'text', lines }] };
  const id = await made('patterns', { name: 'Footer', synced: true, content });
  expect((await ok(app('GET', '/patterns'))).data).toMatchObject([
    { id, name: 'Footer', synced: true, published: true, changed: false },
  ]);
  expect((await ok(app('GET', `/patterns/${id}`))).html).toContain('Our address');
  await admin(`/auth/api/patterns/${id}`, { method: 'DELETE' });
  expect(await refusal(app('GET', `/patterns/${id}`))).toEqual([404, 'no-pattern']);

  const { ownLook } = await import('./email-style.ts');
  const { id: theme } = await db
    .insertInto('themes')
    .values({ name: 'Autumn', theme: ownLook, css: '', file: Buffer.from('') })
    .returning('id')
    .executeTakeFirstOrThrow();
  expect((await ok(app('GET', '/themes'))).data).toMatchObject([{ id: theme, name: 'Autumn' }]);
  expect((await ok(app('GET', `/themes/${theme}`))).colors[0]).toEqual({
    ...{ key: 'main', name: 'Main color', value: '#1f1f1f' },
  });
});

test('gives landing pages with their address and status', async () => {
  const id = await made('pages', { name: 'Open day', address: 'courses/open-day' });
  const draft = await made('pages', { name: 'Later', address: 'later' });
  const { revision } = await (await admin(`/auth/api/pages/${id}`)).json();
  const content = {
    ...{ format: 1, title: 'Come by', description: '', language: 'nl' },
    blocks: [{ id: 'a', type: 'text', lines: [{ text: [{ type: 'text', text: 'Hello' }] }] }],
  };
  const to = '1'.repeat(32);
  const json = { content, from: [revision], to };
  expect((await admin(`/auth/api/pages/${id}`, { method: 'PUT', json })).status).toBe(200);
  const published = await admin(`/auth/api/pages/${id}/publish`, { json: { revision: to } });
  expect(published.status).toBe(200);

  const { data } = await ok(app('GET', '/pages'));
  expect(data).toMatchObject([
    {
      ...{ id, name: 'Open day', title: 'Come by', address: 'courses/open-day', language: 'nl' },
      ...{ status: 'published', changed: false, isHome: false },
      ...{ url: `${vocator.publicUrl}/courses/open-day`, publishedAt: expect.any(String) },
    },
    { id: draft, status: 'draft', url: null, publishedAt: null },
  ]);
  expect(await ok(app('GET', `/pages/${id}`))).toEqual(data[0]);
  const only = async (status: string) =>
    (await ok(app('GET', `/pages?status=${status}`))).data.map(({ id }: Json) => id);
  expect([await only('published'), await only('draft')]).toEqual([[id], [draft]]);
  expect((await app('GET', '/pages?status=hidden')).status).toBe(422);
  expect(await refusal(app('GET', `/pages/${crypto.randomUUID()}`))).toEqual([404, 'no-page']);
});

test('says how an import went, without what was in it', async () => {
  const reasons = [{ problem: 'email', field: 'external_id', count: 2, rows: [3, 4] }];
  const result = { added: 5, updated: 1, same: 0, skipped: 2, duplicates: 0, reasons };
  const { rows } = await sql<{ id: string }>`
    insert into contact_imports (name, user_name, status, lines, result)
    values ('people.csv', 'Ada', 'done', 8, ${JSON.stringify(result)}::jsonb) returning id`.execute(
    db,
  );
  const shown = await ok(app('GET', `/imports/${sure(rows[0]).id}`));
  expect(shown).toMatchObject({
    ...{ name: 'people.csv', startedBy: 'Ada', status: 'done', added: 5, skipped: 2, rows: 8 },
    reasons: [{ problem: 'email', field: 'externalId', count: 2 }],
  });
  expect((await ok(app('GET', '/imports'))).data).toEqual([shown]);
  expect(await refusal(app('GET', `/imports/${crypto.randomUUID()}`))).toEqual([404, 'no-import']);
});

test('gives users and roles, without what a role may do', async () => {
  const { data } = await ok(app('GET', '/users'));
  expect(data[0]).toMatchObject({ admin: true, active: true, invited: false });
  expect(await ok(app('GET', `/users/${data[0].id}`))).toEqual(data[0]);
  const roles = (await ok(app('GET', '/roles'))).data;
  expect(roles.find(({ admin }: Json) => admin).id).toBe(data[0].role.id);
  expect(Object.keys(roles[0]).toSorted()).toEqual([
    ...['admin', 'description', 'id', 'mayGive', 'name'],
  ]);
  expect(await refusal(app('GET', `/users/${crypto.randomUUID()}`))).toEqual([404, 'no-user']);
});

test('gives the activity log in pages, also of entries at the same moment', async () => {
  await db.deleteFrom('activity').execute();
  await sql`
    insert into activity (kind, user_name, details, address)
    select 'segment.made', null, '{"app": "Report"}', '203.0.113.7' from generate_series(1, 150)`.execute(
    db,
  );
  await sql`insert into activity (kind, at) values ('login.out', now() - interval '40 days')`.execute(
    db,
  );
  const first = await ok(app('GET', '/activity?kind=segment.made'));
  const second = await ok(app('GET', first.next));
  const ids = [...first.data, ...second.data].map(({ id }: Json) => id);
  expect([ids.length, new Set(ids).size, second.next]).toEqual([150, 150, null]);
  expect(first.data[0]).toMatchObject({
    ...{ by: { type: 'app', name: 'Report', id: null }, details: {}, address: '203.0.113.7' },
  });
  // Too old, so it waits for the clean-up.
  expect((await ok(app('GET', '/activity?kind=login.out'))).data).toEqual([]);
  expect((await ok(app('GET', '/activity?until=2020-01-01T00:00:00Z'))).data).toEqual([]);
});
