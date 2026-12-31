import express from 'express';
import { sql } from 'kysely';
import { afterAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { AttentionRow, User } from '@vocator/plugin-kit/server';

import { readLayout, saveLayout, seeLayout } from './dashboard-layout.ts';
import type {
  DashboardEntry,
  DashboardSegment,
  DashboardViews,
  NewContacts,
} from './dashboard-parts.ts';
import { createDashboard, forgetResults, type LoadTools, type Source } from './dashboard.ts';
import { formAfter, formTexts } from './form-content.ts';
import { createAllow, createUser } from './permissions.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);
beforeEach(async () => {
  await sql`
    truncate dashboard_layouts, dashboard_results, contacts, contact_imports, segments, activity, command_runs, forms cascade`.execute(
    db,
  );
});

const vocator = await startVocator({ db });
afterAll(vocator.stop);
const admin = await vocator.logInAsAdmin();

/** Opens a part as the page does: what is there, and what is counted when that is old. */
async function count(send: Send, part: string, force = false) {
  const response = await send(`/auth/api/dashboard/parts/${part}/count`, { json: { force } });
  expect(response.status).toBe(200);
  return response.json();
}
const look = async (send: Send, part: string) =>
  (await send(`/auth/api/dashboard/parts/${part}`)).json();

const layoutOf = async (send: Send) => (await send('/auth/api/dashboard')).json();
const arrange = (send: Send, columns: unknown) =>
  send('/auth/api/dashboard/layout', { method: 'PUT', json: { columns } });

const idOf = async (send: Send) =>
  (await (await send('/auth/api/session')).json()).user.id as string;
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day);
const addContact = (values: object = {}) =>
  db
    .insertInto('contacts')
    .values({ email: `${crypto.randomUUID()}@example.com`, ...values })
    .returning('id')
    .executeTakeFirstOrThrow();
/** As if this was counted some minutes ago. */
const makeOlder = (minutes: number) =>
  sql`
    update dashboard_results set counted_at = counted_at - ${minutes} * interval '1 minute',
      failed_at = failed_at - ${minutes} * interval '1 minute'`.execute(db);

const totalOf = ({ data }: { data: NewContacts }) =>
  data.days.reduce((sum, { contacts }) => sum + contacts, 0);

test('new contacts are counted per day, without imports and anonymous contacts', async () => {
  await addContact();
  await addContact();
  await addContact({ createdAt: ago(29) });
  await addContact({ createdAt: ago(31) });
  await addContact({ email: null });
  await addContact({ importId: crypto.randomUUID() });
  await db
    .insertInto('contactImports')
    .values({
      ...{ name: 'fair.csv', userName: 'Noor', status: 'done', startedAt: new Date() },
      result: JSON.stringify({ added: 12400, updated: 0, same: 0, skipped: 0 }),
    } as never)
    .execute();

  expect(await look(admin, 'new-contacts')).toEqual({
    ...{ data: null, age: null, old: true, failed: false },
  });
  const { data } = await count(admin, 'new-contacts');
  const today = new Date().toISOString().slice(0, 10);
  expect(data.days).toHaveLength(30);
  expect(data.days[0]).toEqual({ day: ago(29).toISOString().slice(0, 10), contacts: 1 });
  expect(data.days.at(-1)).toEqual({ day: today, contacts: 2 });
  expect(data.imports).toEqual([{ day: today, contacts: 12400 }]);
  expect(data).toMatchObject({ timeZone: 'UTC', some: true });
});

test('numbers stay for five minutes, and a refresh counts them right away', async () => {
  await addContact();
  expect(totalOf(await count(admin, 'new-contacts'))).toBe(1);
  await addContact();
  // Someone else with the same rights gets the same numbers.
  const colleague = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const seen = await count(colleague, 'new-contacts');
  expect(totalOf(seen)).toBe(1);
  expect(seen).toMatchObject({ old: false, age: expect.any(Number) });

  await makeOlder(6);
  const old = await look(colleague, 'new-contacts');
  expect(totalOf(old)).toBe(1);
  expect(old.old).toBe(true);
  expect(Math.round(old.age / 60)).toBe(6);
  expect(totalOf(await count(colleague, 'new-contacts'))).toBe(2);
  await addContact();
  expect(totalOf(await count(colleague, 'new-contacts', true))).toBe(3);
});

test('a limited role only gets numbers of its own contacts', async () => {
  const one = await vocator.logInWithRole({ 'contacts.view': 'own' });
  const other = await vocator.logInWithRole({ 'contacts.view': 'own' });
  const role = await vocator.logInWithRole({ 'contacts.view': 'role' });
  await addContact();
  await addContact({ ownerId: await idOf(one) });
  await addContact({ ownerId: await idOf(one) });
  await addContact({ ownerId: await idOf(role) });
  expect(totalOf(await count(admin, 'new-contacts'))).toBe(4);
  expect(totalOf(await count(one, 'new-contacts'))).toBe(2);
  expect(totalOf(await count(other, 'new-contacts'))).toBe(0);
  expect(totalOf(await count(role, 'new-contacts'))).toBe(1);
});

test('everyone only sees the parts of pages that they may open', async () => {
  expect(await layoutOf(admin)).toEqual({
    ...{ bar: true, arranged: false, others: [] },
    columns: [
      ['attention', 'campaigns', 'imports', 'activity'],
      ['segments', 'views', 'form-entries'],
    ],
  });
  const nobody = await vocator.logInWithRole({});
  expect(await layoutOf(nobody)).toMatchObject({ bar: false, columns: [[], []], others: [] });
  const reader = await vocator.logInWithRole({ 'segments.view': 'all' });
  expect(await layoutOf(reader)).toMatchObject({ bar: false, columns: [['segments'], []] });

  for (const part of [
    'new-contacts',
    'attention',
    'views',
    'imports',
    'form-entries',
    'activity',
  ]) {
    expect((await reader(`/auth/api/dashboard/parts/${part}`)).status).toBe(403);
    const counted = await reader(`/auth/api/dashboard/parts/${part}/count`, { json: {} });
    expect(counted.status).toBe(403);
  }
  expect((await admin('/auth/api/dashboard/parts/other')).status).toBe(404);
  // One source of a part is not a part.
  expect((await admin('/auth/api/dashboard/parts/attention%2Fcommands')).status).toBe(404);
  expect((await vocator.visitor('/auth/api/dashboard')).status).toBe(401);
});

test('everyone arranges their own dashboard', async () => {
  const one = await vocator.logInWithRole({ 'segments.view': 'all', 'contacts.edit': 'all' });
  const other = await vocator.logInWithRole({ 'segments.view': 'all', 'contacts.edit': 'all' });
  const before = await layoutOf(other);
  const response = await arrange(one, [[], ['segments', 'attention']]);
  expect(await response.json()).toEqual({
    ...{ bar: false, arranged: true, columns: [[], ['segments', 'attention']] },
    others: [{ id: 'imports', isNew: false }],
  });
  expect((await layoutOf(one)).columns).toEqual([[], ['segments', 'attention']]);
  expect(await layoutOf(other)).toEqual(before);

  await one('/auth/api/dashboard/layout', { method: 'DELETE' });
  expect(await layoutOf(one)).toEqual(before);
  expect((await vocator.visitor('/auth/api/dashboard/layout', { method: 'DELETE' })).status).toBe(
    401,
  );
});

test('a dashboard only has parts that exist, that someone may see, and once', async () => {
  const reader = await vocator.logInWithRole({ 'segments.view': 'all' });
  for (const columns of [
    [['segments'], ['segments']],
    [['activity'], []],
    [['other'], []],
    [['segments']],
  ]) {
    expect((await arrange(reader, columns)).status).toBe(400);
  }
  expect((await layoutOf(reader)).arranged).toBe(false);
});

test('a part that someone may not see for a while comes back in its place', async () => {
  const send = await vocator.logInWithRole({ 'segments.view': 'all', 'contacts.edit': 'all' });
  await arrange(send, [['imports', 'segments', 'attention'], []]);
  const { roleId } = await db
    .selectFrom('users')
    .select('roleId')
    .where('id', '=', await idOf(send))
    .executeTakeFirstOrThrow();
  const give = (permissions: object) =>
    db
      .updateTable('roles')
      .set({ permissions: JSON.stringify(permissions) } as never)
      .where('id', '=', roleId)
      .execute();
  await give({ 'contacts.edit': 'all', 'contacts.view': 'all' });
  expect(await layoutOf(send)).toMatchObject({
    columns: [['imports', 'attention'], []],
    others: [],
  });
  await arrange(send, [['attention'], ['imports']]);
  await give({ 'segments.view': 'all', 'contacts.edit': 'all', 'contacts.view': 'all' });
  expect((await layoutOf(send)).columns).toEqual([['segments', 'attention'], ['imports']]);
});

test('a new part is only new for who arranged the dashboard, until they saw it', async () => {
  const user = { id: await idOf(admin) };
  const all = (...ids: string[]) => ids.map((id) => ({ id, isDefault: id !== 'extra' }));
  // Without an arrangement, a new part is there by itself. One that is not in the default has to be added.
  expect(await readLayout(db, user, all('a', 'b', 'c', 'extra'))).toEqual({
    ...{ columns: [['a', 'c'], ['b']], arranged: false },
    others: [{ id: 'extra', isNew: false }],
  });
  await saveLayout(db, user, all('a', 'b'), [['b'], []]);
  const isNew = async () => (await readLayout(db, user, all('a', 'b', 'c'))).others;
  const old = { id: 'a', isNew: false };
  expect(await isNew()).toEqual([old, { id: 'c', isNew: true }]);
  // Another change does not mean that they saw it.
  await saveLayout(db, user, all('a', 'b', 'c'), [[], ['b']]);
  expect(await isNew()).toEqual([old, { id: 'c', isNew: true }]);
  await seeLayout(db, user, all('a', 'b', 'c'));
  expect(await isNew()).toEqual([old, { id: 'c', isNew: false }]);
});

test('live campaigns show how many people are in them, without suspected spam', async () => {
  const add = async (name: string, isLive: boolean) => {
    const { rows } = await sql<{ id: string }>`
      with campaign as (
        insert into campaigns (name, draft, revision)
        values (${name}, '{"format":1,"start":{"type":"form"},"steps":[]}', 'a') returning id
      )
      insert into campaign_versions (campaign_id, number, content)
      select id, 1, '{"format":1,"start":{"type":"form"},"steps":[]}' from campaign
      returning campaign_id as id`.execute(db);
    const { id } = sure(rows[0]);
    if (isLive) {
      await sql`update campaigns set live_version = (
        select id from campaign_versions where campaign_id = ${id}
      ) where id = ${id}`.execute(db);
    }
    return id;
  };
  const id = await add('Welcome', true);
  await add('Over', false);
  await addContact();
  await sql`insert into campaign_runs (campaign_id, version_id, contact_id)
    select ${id}, live_version, (select id from contacts limit 1) from campaigns
    where id = ${id}`.execute(db);
  const { data } = await count(admin, 'campaigns');
  expect(data).toEqual([{ id, name: 'Welcome', isPaused: false, runsNow: 1, started: 1 }]);
  await db.deleteFrom('campaigns').execute();
});

test('segments show the largest ones, and how many people they had each day', async () => {
  for (const people of [10, 60, 30, 20, 50, 40]) {
    await db
      .insertInto('segments')
      .values({ name: `Segment ${people}`, people } as never)
      .execute();
  }
  const { id } = await db
    .selectFrom('segments')
    .select('id')
    .where('people', '=', 60)
    .executeTakeFirstOrThrow();
  await db
    .insertInto('segmentCounts')
    .values([
      { segmentId: id, at: ago(10.01), people: 45, joined: 45, left: 0 },
      { segmentId: id, at: ago(2.01), people: 60, joined: 15, left: 0 },
    ] as never)
    .execute();
  const { data }: { data: DashboardSegment[] } = await count(admin, 'segments');
  expect(data.map(({ people }) => people)).toEqual([60, 50, 40, 30, 20]);
  const points = sure(data[0]).points.map(({ people }) => people);
  expect(points).toHaveLength(31);
  expect(points[0]).toBeNull();
  expect(points.at(-5)).toBe(45);
  expect(points.at(-1)).toBe(60);
});

test('recent activity has no IP addresses', async () => {
  const address = '203.0.113.77';
  await db
    .insertInto('activity')
    .values([
      { kind: 'login.in', userName: 'Noor', details: '{}' as never, address },
      { kind: 'access.list', details: JSON.stringify({ added: [address] }) as never, address },
    ] as never)
    .execute();
  const answer = await count(admin, 'activity');
  expect(answer.data).toHaveLength(2);
  expect(JSON.stringify(answer)).not.toContain(address);
});

test('needs attention has what failed first, and only what someone may open', async () => {
  const started = ago(0.5);
  await db
    .insertInto('commandRuns')
    .values([
      { command: 'cleanup:run', startedAt: started, endedAt: started, failed: true },
      // Nobody works on it, and it did not end, so it crashed.
      { command: 'import:run', startedAt: started, endedAt: null, failed: false },
      { command: 'api:app:notify', startedAt: started, endedAt: started, failed: false },
    ])
    .execute();
  await db
    .insertInto('segments')
    .values({ name: 'Never updated' } as never)
    .execute();
  await db
    .insertInto('contactImports')
    .values([
      { name: 'fair.csv', userName: 'Noor', status: 'stopped', problem: 'import-failed' },
      { name: 'by-hand.csv', userName: 'Noor', status: 'stopped' },
    ])
    .execute();
  const pair = [(await addContact()).id, (await addContact()).id].toSorted();
  await db
    .insertInto('possibleDuplicates')
    .values({ contactId: sure(pair[0]), otherId: sure(pair[1]), reasons: ['email'] })
    .execute();
  await db.updateTable('duplicateRules').set({ checked: true }).execute();

  const textsOf = async (send: Send) =>
    (await count(send, 'attention')).data.rows.map(({ level, text, values }: AttentionRow) => [
      level,
      text.replace(/\{(\w+)\}/g, (_, key) => {
        const value = sure(values)[key] as string | { code: string };
        return typeof value === 'object' ? value.code : String(value);
      }),
    ]);
  const duplicates = ['info', '1 possible duplicate'];
  const failed = ['warning', 'fair.csv could not be imported'];
  expect(await textsOf(admin)).toEqual([
    ['bad', 'import:run failed'],
    ['bad', 'cleanup:run failed'],
    ['warning', 'segment:update has never run'],
    failed,
    duplicates,
  ]);
  const editor = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  expect(await textsOf(editor)).toEqual([failed, duplicates]);
  // Someone who may not see both contacts, also does not hear that they look the same.
  const limited = await vocator.logInWithRole({ 'contacts.view': 'own' });
  expect(await textsOf(limited)).toEqual([]);
  await db
    .updateTable('contacts')
    .set({ ownerId: await idOf(limited) })
    .execute();
  await count(limited, 'attention', true);
  expect(await textsOf(limited)).toEqual([duplicates]);
});

test('needs attention says how many did not fit', async () => {
  const names = Array.from({ length: 8 }, (_, n) => `${n}.csv`);
  await db
    .insertInto('contactImports')
    .values(
      names.map((name) => ({ name, userName: 'Noor', status: 'stopped', problem: 'x' }) as const),
    )
    .execute();
  const { data } = await count(admin, 'attention');
  expect(data.rows).toHaveLength(5);
  expect(data.more).toBe(3);
});

/** Starts only the dashboard, with one part. */
async function startPart(part: Partial<Source> & Pick<Source, 'load'>, longest?: number) {
  const user = createUser({
    ...{ id: crypto.randomUUID(), roleId: crypto.randomUUID(), name: '', email: '', role: '' },
    ...{ admin: false, permissions: { 'contacts.view': 'own' } },
  });
  const source = { id: 'slow', version: '1', ...part };
  const { router } = createDashboard({
    ...{ db, longest, parts: [source], attention: [], timeZone: async () => 'UTC' },
    allow: createAllow([]),
  });
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    request.user = user as User;
    next();
  });
  app.use(router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as { port: number };
  return async (force = false) => {
    const response = await fetch(`http://127.0.0.1:${port}/parts/slow/count`, {
      ...{ method: 'POST', body: JSON.stringify({ force }) },
      headers: { 'Content-Type': 'application/json' },
    });
    return response.json();
  };
}

test('two people who ask at the same time start one count, also on two servers', async () => {
  let counts = 0;
  const load = async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return ++counts;
  };
  const [one, other] = [await startPart({ load }), await startPart({ load })];
  const answers = await Promise.all([one(true), one(true), other(true), other()]);
  expect(counts).toBe(1);
  expect(answers.map(({ data }) => data)).toEqual([1, 1, 1, 1]);
});

test('a count that takes too long or fails keeps the last numbers', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  let load = async (_: LoadTools): Promise<unknown> => 'first';
  let tries = 0;
  const ask = await startPart(
    {
      load(tools) {
        tries++;
        return load(tools);
      },
    },
    // Long enough for a count that works, also on a slow computer.
    2000,
  );
  expect(await ask()).toMatchObject({ data: 'first', failed: false });

  await makeOlder(6);
  load = ({ db }) => sql`select pg_sleep(20)`.execute(db);
  const since = Date.now();
  expect(await ask()).toMatchObject({ data: 'first', failed: true, old: false });
  expect(Date.now() - since).toBeLessThan(15_000);
  // It does not try again for everyone who opens the page, but does when someone asks for it.
  await ask();
  expect(tries).toBe(2);
  // Something that never answers, such as another website.
  load = () => new Promise(() => {});
  expect(await ask(true)).toMatchObject({ data: 'first', failed: true });
  load = async () => 'again';
  expect(await ask(true)).toMatchObject({ data: 'again', failed: false });
  expect(tries).toBe(4);
});

test('a source has to say what its numbers depend on', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  const permission = 'contacts.view';
  // Forgets that a role can be limited.
  const all = await startPart({ id: 'slow', permission, load: async () => 'everyone' });
  expect(await all()).toMatchObject({ data: null, failed: true });
  const other = await startPart({
    permission,
    reach: false,
    load: async ({ may }) => may('x.view'),
  });
  expect(await other(true)).toMatchObject({ data: null, failed: true });
  expect(log.mock.calls.join()).toContain('does not say that it depends on "x.view"');
});

test('numbers of another version do not show, and old ones go away', async () => {
  const first = await startPart({ load: async () => 'first' });
  await first();
  const second = await startPart({ version: '2', load: async () => 'second' });
  expect(await second()).toMatchObject({ data: 'second' });
  await makeOlder(60 * 23);
  await forgetResults(db);
  expect(await db.selectFrom('dashboardResults').selectAll().execute()).toHaveLength(1);
  await makeOlder(61);
  await forgetResults(db);
  expect(await db.selectFrom('dashboardResults').selectAll().execute()).toHaveLength(0);
});

test('form entries show the newest ones, and a contact only to who may see it', async () => {
  const content = { format: 1, blocks: [], texts: formTexts.en, after: formAfter.en } as const;
  const { id: formId } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Open day', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const limited = { 'forms.view': 'all', 'entries.view': 'all', 'contacts.view': 'own' } as const;
  const owner = await vocator.logInWithRole(limited);
  const { 'contacts.view': _contacts, ...onlyEntries } = limited;
  const reader = await vocator.logInWithRole(onlyEntries);
  const mine = await addContact({ firstName: 'Ada', ownerId: await idOf(owner) });
  const other = await addContact({ firstName: 'Bob' });
  const add = (days: number, contactId: string | null, spam: string[] | null = null) =>
    db
      .insertInto('formEntries')
      .values({
        ...{ formId, contactId, spam, createdAt: ago(days), visit: crypto.randomUUID() },
        answers: { secret: 'wheelchair' },
      } as never)
      .execute();
  await add(0, null, ['trap']);
  await add(1, mine.id);
  await add(2, other.id);
  await add(3, null);
  for (const days of [6, 5, 4]) {
    await add(days, null);
  }

  const namesFor = async (send: Send) =>
    (await count(send, 'form-entries')).data.map(({ contact }: DashboardEntry) => contact);
  expect(await namesFor(admin)).toEqual(['Ada', 'Bob', null, null, null]);
  expect(await namesFor(owner)).toEqual(['Ada', null, null, null, null]);
  expect(await namesFor(reader)).toEqual([null, null, null, null, null]);
  const { data } = await count(admin, 'form-entries');
  expect(data[0]).toMatchObject({ form: { id: formId, name: 'Open day' } });
  expect(JSON.stringify(data)).not.toContain('wheelchair');
});

test('the graph also knows on which days a broadcast went out', async () => {
  const day = await db
    .insertInto('broadcasts')
    .values({
      ...{ id: crypto.randomUUID(), name: 'News', segments: '[]', without: '[]' },
      ...{ way: 'background', status: 'sent' },
      ...{ userName: 'Robin', startAt: new Date(), startedAt: new Date() },
    } as never)
    .returning(['id', 'startedAt'])
    .executeTakeFirstOrThrow();
  const { id: contactId } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', fields: '{}' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const source = JSON.stringify({ type: 'user', id: crypto.randomUUID(), name: 'Robin' });
  for (const status of ['sent', 'failed']) {
    const code = crypto.randomUUID();
    const row = { contactId, name: 'News', status, code, broadcastId: day.id, source };
    await db
      .insertInto('sentEmails')
      .values(row as never)
      .execute();
  }
  const { data } = await count(admin, 'sends');
  expect(data).toEqual({ days: [{ day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), emails: 1 }] });
});

test('warns when old visitors of websites stay, because visit:clean-up never ran', async () => {
  const rows = async () => JSON.stringify((await count(admin, 'attention')).data.rows);
  const { id: contactId } = await db
    .insertInto('contacts')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  const browser = { contactId, codeHash: Buffer.from('one'), website: 'example.com' };
  await db
    .insertInto('websiteBrowsers')
    .values({ ...browser, lastViewAt: ago(89) })
    .execute();
  expect(await rows()).not.toContain('visit:clean-up');
  await db
    .updateTable('websiteBrowsers')
    .set({ lastViewAt: ago(91) })
    .execute();
  // The answer is kept for a while.
  await db.deleteFrom('dashboardResults').execute();
  expect(await rows()).toContain('visit:clean-up');
});

test('views of websites and landing pages count together, for 30 days', async () => {
  const make = async (name: string, address: string) =>
    (await (await admin('/auth/api/pages', { json: { name, address } })).json()).id as string;
  const spring = await make('Spring', 'spring');
  const { id: mugs } = await db
    .insertInto('websitePages')
    .values({ website: 'example.com', address: '/mugs', title: 'Mugs' })
    .returning('id')
    .executeTakeFirstOrThrow();
  onTestFinished(async () => {
    await sql`truncate pages, website_pages cascade`.execute(db);
  });
  const on = (days: number) =>
    sql<string>`(now() at time zone 'Europe/Amsterdam')::date - ${days}::int`;
  const values = (pageId: string, days: number, views: number) => ({
    pageId,
    day: on(days),
    views,
  });
  await db
    .insertInto('websitePageViews')
    .values([values(mugs, 0, 3), values(mugs, 29, 2), values(mugs, 30, 100)])
    .execute();
  await db
    .insertInto('pageViews')
    .values([values(spring, 0, 7), values(spring, 30, 50)])
    .execute();
  const { data } = (await count(admin, 'views', true)) as { data: DashboardViews };
  expect(data.days).toHaveLength(30);
  expect([data.days[0]?.views, data.days.at(-1)?.views]).toEqual([2, 10]);
  expect(data.pages).toEqual([
    { id: spring, website: null, address: '/spring', title: 'Spring', views: 7 },
    { id: mugs, website: 'example.com', address: '/mugs', title: 'Mugs', views: 5 },
  ]);
});
