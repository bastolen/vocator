import { sql } from 'kysely';
import { afterAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { runBackground } from './background-commands.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';
import { mostNewVisitors } from './tracking.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

beforeEach(async () => {
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('websitePages').execute();
});

const website = 'https://www.example.com';
const browser =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0';
const newCode = () => crypto.randomUUID().replaceAll('-', '');

const start = async (env = {}) => {
  const vocator = await startVocator({
    db,
    env: { TRACKING: 'on', TRACKING_WEBSITES: 'example.com', ...env },
  });
  onTestFinished(vocator.stop);
  const post = (body: object, headers = {}) =>
    fetch(`${vocator.publicUrl}/vo.js`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'User-Agent': browser, Origin: website, ...headers },
    });
  const view = (visitor: string, address = '/', more = {}, headers = {}) =>
    post({ type: 'view', address, title: 'A page', visitor, agreed: true, ...more }, headers);
  const cleanUp = async () => {
    const log: string[] = [];
    const write = (line: string) => void log.push(line);
    await runBackground('visit:clean-up', {
      ...{ db, signal: new AbortController().signal, activityDays: 31 },
      log: { log: write, error: write },
      openApp: async () => vocator.app,
    });
    return log;
  };
  return { ...vocator, post, view, cleanUp };
};
const visits = async () => {
  const rows = await db
    .selectFrom('websiteVisits')
    .innerJoin('websiteVisitPages', 'visitId', 'websiteVisits.id')
    .select(['contactId', 'visitId', 'website', 'address'])
    .orderBy('at')
    .execute();
  return rows;
};
const kinds = async () =>
  (await db.selectFrom('contactEvents').select('kind').orderBy('id').execute()).map(
    ({ kind }) => kind,
  );
const countViews = async () => {
  const rows = await db.selectFrom('websitePageViews').select('views').execute();
  return rows.reduce((sum, { views }) => sum + views, 0);
};

test('someone who agreed becomes an anonymous visitor with visits', async () => {
  const { view, logInAsAdmin } = await start();
  const code = newCode();
  expect((await view(code, '/a')).status).toBe(204);
  await view(code, '/b', { counted: true });
  const [first, second] = await visits();
  expect(second?.visitId).toBe(first?.visitId);
  expect([first?.website, first?.address, second?.address]).toEqual(['example.com', '/a', '/b']);
  // The second one counted before.
  expect(await countViews()).toBe(1);

  const contact = await db.selectFrom('contacts').selectAll().executeTakeFirstOrThrow();
  expect(contact).toMatchObject({ known: false, email: null });
  expect(contact.activeAt).not.toBeNull();
  const saved = await db.selectFrom('websiteBrowsers').selectAll().executeTakeFirstOrThrow();
  expect(saved.agreedOn).toBe('example.com');
  expect(JSON.stringify(saved)).not.toContain(code);
  expect(await kinds()).toEqual(['contact.added', 'visitor.agreed', 'visitor.visited']);
  const admin = await logInAsAdmin();
  const { events } = await (await admin(`/auth/api/contacts/${contact.id}/events`)).json();
  expect(events[1].details).toMatchObject({ website: 'example.com' });

  // After half an hour, the next page is a new visit.
  await sql`update website_visits set last_view_at = now() - interval '31 minutes'`.execute(db);
  await view(code, '/c');
  expect(new Set((await visits()).map(({ visitId }) => visitId)).size).toBe(2);
});

test('two pages at the same moment are one new visitor', async () => {
  const { view } = await start();
  const code = newCode();
  await Promise.all(['/a', '/b', '/c'].map((address) => view(code, address)));
  expect(new Set((await visits()).map(({ contactId }) => contactId)).size).toBe(1);
  expect(await visits()).toHaveLength(3);
});

test('without permission it only counts, and a browser can refuse', async () => {
  const { view } = await start();
  await view(newCode(), '/a', { agreed: false });
  expect([await countViews(), (await visits()).length]).toEqual([1, 0]);

  const everyone = await start({ TRACKING_MODE: 'follow' });
  await everyone.view(newCode(), '/b', { agreed: false }, { 'Sec-GPC': '1' });
  await everyone.view(newCode(), '/b', { agreed: false }, { DNT: '1' });
  expect((await visits()).length).toBe(0);
  await everyone.view(newCode(), '/b', { agreed: false });
  expect((await visits()).length).toBe(1);
  expect(await kinds()).toEqual(['contact.added', 'visitor.visited']);
});

test('after withdrawing, the same number is not recognized any more', async () => {
  const { view, post } = await start();
  const code = newCode();
  await view(code);
  const elsewhere = { Origin: 'https://gone.example' };
  expect((await post({ type: 'withdraw', visitor: code }, elsewhere)).status).toBe(204);
  // Not known, or not any more, and the answer does not tell.
  expect((await post({ type: 'withdraw', visitor: code })).status).toBe(204);
  expect(await kinds()).toEqual([
    ...['contact.added', 'visitor.agreed', 'visitor.visited', 'visitor.withdrew'],
  ]);
  const saved = await db.selectFrom('websiteBrowsers').selectAll().executeTakeFirstOrThrow();
  expect(saved.withdrawnAt).not.toBeNull();
  // A page that was still on its way counts, without who it was.
  await view(code);
  expect(await visits()).toHaveLength(1);
  expect(await countViews()).toBe(2);
});

test('ignores what is over the limit of a visitor, and too many new visitors', async () => {
  const { view } = await start({ TRACKING_PER_VISITOR: '10' });
  const code = newCode();
  for (let count = 0; count < 12; count += 1) {
    await view(code);
  }
  // A new minute can begin in between, and then two more count.
  expect([10, 12]).toContain((await visits()).length);
  const from = { 'X-Forwarded-For': '198.51.100.77' };
  await Promise.all(
    Array.from({ length: mostNewVisitors + 5 }, () => view(newCode(), '/new', {}, from)),
  );
  const added = (await visits()).filter(({ address }) => address === '/new');
  expect([mostNewVisitors, mostNewVisitors + 5]).toContain(added.length);
});

test('sets the cookie from the server only under the same domain', async () => {
  const { view, publicUrl } = await start();
  const other = await view(newCode(), '/', { domain: 'example.com' });
  expect(other.headers.get('Set-Cookie')).toBeNull();
  expect(publicUrl).toContain('127.0.0.1');
});

test('merging contacts takes the visits and the browsers along', async () => {
  const { view, logInAsAdmin } = await start();
  await view(newCode());
  const { id: visitor } = await db
    .updateTable('contacts')
    .set({ externalId: 'n-1' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db.insertInto('contacts').values({ email: 'nina@example.org' }).execute();
  const contacts = await db.selectFrom('contacts').select(['id', 'changedAt']).execute();
  const admin = await logInAsAdmin();
  const response = await admin('/auth/api/contacts/merge', { json: { contacts } });
  expect(response.status, await response.clone().text()).toBe(200);
  const { id } = await response.json();
  const browsers = await db.selectFrom('websiteBrowsers').select('contactId').execute();
  expect(browsers).toEqual([{ contactId: id }]);
  expect((await visits()).map(({ contactId }) => contactId)).toEqual([id]);
  expect(contacts.map((contact) => contact.id)).toContain(visitor);
});

const timeline = async (send: Send, id: string) =>
  (await (await send(`/auth/api/contacts/${id}/events`)).json()).events;

test('a visit comes after the permission in the timeline, also when the clocks differ', async () => {
  const { view, logInAsAdmin } = await start();
  const admin = await logInAsAdmin();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 2000 });
  onTestFinished(() => void vi.useRealTimers());
  await view(newCode(), '/a');
  vi.useRealTimers();
  const { id } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  const kinds = (await timeline(admin, id)).map(({ kind }: { kind: string }) => kind);
  expect(kinds.slice(0, 2)).toEqual(['visitor.visited', 'visitor.agreed']);
});

test('the timeline has one line for a visit, with its pages, where it began and the device', async () => {
  const { view, logInAsAdmin, logInWithRole } = await start();
  const from = {
    'X-Forwarded-For': '203.0.113.77',
    'Accept-Language': 'nl-NL,nl;q=0.9,en;q=0.8',
  };
  const code = newCode();
  const origin = { source: 'www.google.com', utm: { utm_campaign: 'spring' } };
  await view(code, '/a', origin, from);
  await view(code, '/b', {}, from);
  const { id } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  const admin = await logInAsAdmin();
  const [visit] = await timeline(admin, id);
  const only = await (await admin(`/auth/api/contacts/${id}/events?only=visits`)).json();
  expect(only.events.map(({ kind }: { kind: string }) => kind)).toEqual([
    ...['visitor.visited', 'visitor.agreed'],
  ]);
  expect(only.counts.visits).toBe(2);
  expect(visit).toMatchObject({
    kind: 'visitor.visited',
    details: { website: 'example.com' },
    visit: {
      ...{ count: 2, source: 'google.com', utm: { utm_campaign: 'spring' } },
      pages: [{ address: '/a', title: 'A page' }, { address: '/b' }],
    },
    device: {
      ...{ kind: 'computer', browser: 'Chrome', system: 'macOS' },
      ...{ languages: from['Accept-Language'], address: '203.0.113.0' },
    },
  });
  // Only administrators see the address, and nobody sees the whole one.
  const editor = await logInWithRole({ 'contacts.view': 'all' });
  const [seen] = await timeline(editor, id);
  expect(seen.device).toMatchObject({ browser: 'Chrome' });
  expect(JSON.stringify(seen)).not.toContain('203.0.113');
  const stored = await db.selectFrom('contactDevices').selectAll().execute();
  expect(JSON.stringify(stored)).not.toContain('203.0.113.77');
  expect(stored).toHaveLength(1);
});

test('someone who comes from the same website came from nowhere else', async () => {
  const { view } = await start();
  await view(newCode(), '/a', { source: 'www.example.com' });
  const { source } = await db
    .selectFrom('websiteVisitPages')
    .select('source')
    .executeTakeFirstOrThrow();
  expect(source).toBeNull();
});

test('deletes only the visits of a contact, and says so in the timeline', async () => {
  const { view, logInAsAdmin, logInWithRole } = await start();
  await view(newCode());
  const { id } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  const forget = (send: Send) =>
    send(`/auth/api/contacts/${id}/visits`, { method: 'DELETE' }).then(({ status }) => status);
  expect(await forget(await logInWithRole({ 'contacts.view': 'all' }))).toBe(403);
  const admin = await logInAsAdmin();
  expect(await forget(admin)).toBe(200);
  expect(await visits()).toEqual([]);
  expect(await db.selectFrom('contactDevices').selectAll().execute()).toEqual([]);
  expect(await kinds()).toEqual(['contact.added', 'visitor.agreed', 'visitor.forgotten']);
  // Nothing is left, so nothing happened.
  expect(await forget(admin)).toBe(200);
  expect(await kinds()).toHaveLength(3);
});

test('visit:clean-up deletes what is too old, and leaves the rest', async () => {
  const { view, cleanUp } = await start({
    TRACKING_VISIT_DAYS: '100',
    TRACKING_VISITOR_DAYS: '10',
  });
  const codes = [newCode(), newCode(), newCode()];
  for (const code of codes) {
    await view(code);
  }
  const [old, known, fresh] = (await visits()).map(({ contactId }) => contactId);
  await db
    .updateTable('contacts')
    .set({ email: 'nina@example.com' })
    .where('id', '=', sure(known))
    .execute();
  const age = (days: number, id = '') =>
    Promise.all(
      (
        [
          ['website_visits', 'last_view_at'],
          ['website_browsers', 'last_view_at'],
          ['contact_devices', 'at'],
        ] as const
      ).map(([table, column]) =>
        sql`update ${sql.table(table)} set ${sql.ref(column)} = now() - ${days}::int * interval '1 day'
          where contact_id = ${id}`.execute(db),
      ),
    );
  await age(11, old);
  await age(101, known);
  // Someone made this one by hand, or the developer tools did.
  const { id: other } = await db
    .insertInto('contacts')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  expect(await cleanUp()).toEqual([
    'Deleted 1 anonymous visitors, 1 visits, 1 devices, 1 browsers.',
  ]);
  const left = (await db.selectFrom('contacts').select('id').execute()).map(({ id }) => id);
  expect(left.sort()).toEqual([known, fresh, other].sort());
  expect((await visits()).map(({ contactId }) => contactId)).toEqual([fresh]);
  const told = db.selectFrom('contactEvents').select('contactId');
  expect(await told.where('kind', '=', 'visitor.visited').execute()).toEqual([
    { contactId: fresh },
  ]);
  expect(await countViews()).toBe(3);
  expect(await cleanUp()).toEqual(['There was nothing to delete.']);
});

const events = () =>
  db
    .selectFrom('websiteVisitEvents')
    .select(['kind', 'address', 'name', 'details'])
    .orderBy('at')
    .execute();

test('keeps what someone does, in the same visit as the pages', async () => {
  const { view, post, logInAsAdmin } = await start({ TRACKING_LINKS: 'off' });
  const visitor = newCode();
  const event = (kind: string, more = {}) =>
    post({ type: 'event', kind, address: '/courses?a=1', visitor, agreed: true, ...more });
  await view(visitor, '/courses');
  await event('bottom', { name: 'ignored' });
  await event('download', { name: 'https://www.example.com/Spring.pdf?key=secret' });
  await event('search', { name: 'nina@example.com' });
  await event('link', { name: 'example.org' });
  await event('event', { name: ' added to cart ', details: { product: 'Mug' } });
  const address = '/courses';
  expect(await events()).toEqual([
    { kind: 'bottom', address, name: '', details: {} },
    { kind: 'download', address, name: 'example.com/Spring.pdf', details: {} },
    // The words are only there when the settings allow it.
    { kind: 'search', address, name: '', details: {} },
    { kind: 'event', address, name: 'added to cart', details: { product: 'Mug' } },
  ]);
  expect(await db.selectFrom('websiteVisits').select('id').execute()).toHaveLength(1);
  const { id } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  const admin = await logInAsAdmin();
  const { events: lines } = await (await admin(`/auth/api/contacts/${id}/events`)).json();
  expect(lines[0].visit).toMatchObject({ count: 1, eventCount: 4 });
  expect(lines[0].visit.events[3]).toMatchObject({ name: 'added to cart' });
  await db.deleteFrom('contacts').execute();
  expect(await events()).toEqual([]);
});

test('an event of someone who did not agree is not kept, and a wrong one gets a reason', async () => {
  const { post } = await start({ TRACKING_SEARCH_WORDS: 'on' });
  const event = (more: object) =>
    post({ type: 'event', kind: 'event', address: '/', visitor: newCode(), agreed: true, ...more });
  expect((await event({ name: 'left', agreed: false })).status).toBe(204);
  expect(await events()).toEqual([]);
  const details = Object.fromEntries(Array.from({ length: 21 }, (_, number) => [number, 'x']));
  for (const wrong of [{}, { name: 'x'.repeat(101) }, { name: 'left', details }]) {
    const response = await event(wrong);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/^An event needs a name/);
  }
  // Also when it is the first that Vocator hears of someone.
  await event({ kind: 'search', name: 'blue mugs' });
  expect(await events()).toMatchObject([{ kind: 'search', name: 'blue mugs' }]);
  expect(await visits()).toEqual([]);
});
