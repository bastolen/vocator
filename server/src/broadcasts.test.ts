import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { runBackground } from './background-commands.ts';
import { estimate } from './broadcast-people.ts';
import type { Content } from './email-content.ts';
import type { Failure, SendMail } from './mail.ts';
import { findUser } from './permissions.ts';
import { sure } from './sure.ts';
import { createTestDatabase, setTestMode, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const got: string[] = [];
/** What goes wrong with an email, when something does. */
let failure: (to: string) => Partial<Failure> | undefined;
let whileSending: () => Promise<unknown>;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** May send to their own contacts only. */
let owner: Send;
/** May see emails, and nothing else. */
let viewer: Send;

const may = { 'emails.view': 'all', 'segments.view': 'all' } as const;

beforeAll(async () => {
  vocator = await startVocator({
    db,
    env: { MAIL_PER_SECOND: '1000' },
    async sendMail({ to }: Parameters<SendMail>[0]) {
      await whileSending();
      const wrong = failure(to);
      if (wrong) {
        throw Object.assign(new Error('No mail today'), wrong);
      }
      // Signing in sends emails too.
      if (!to.startsWith('admin')) {
        got.push(to);
      }
    },
  });
  admin = await vocator.logInAsAdmin();
  owner = await vocator.logInWithRole({
    ...may,
    'contacts.view': 'own',
    'emails.broadcast': 'all',
  });
  viewer = await vocator.logInWithRole({ 'emails.view': 'all' });
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  got.length = 0;
  failure = () => undefined;
  whileSending = async () => {};
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await db.deleteFrom('sentEmails').execute();
  await db.deleteFrom('broadcasts').execute();
  await db.deleteFrom('activity').execute();
});

const content = (words: string): Content => ({
  ...{ format: 3, preview: [], replyTo: '' },
  subject: [{ type: 'text', text: words }],
  blocks: [{ id: 'text', type: 'text', lines: [{ text: [{ type: 'text', text: words }] }] }],
});

const newRevision = () => crypto.randomUUID().replaceAll('-', '');

async function makeEmail({ kind = 'service', isPublished = true } = {}) {
  const emails = '/auth/api/emails';
  const made = await admin(emails, { json: { name: 'News', kind } });
  const { id } = await made.json();
  if (isPublished) {
    await publish(id);
  }
  return id as string;
}

async function publish(id: string, words = 'Hello') {
  const path = `/auth/api/emails/${id}`;
  const { revision } = await (await admin(path)).json();
  const to = newRevision();
  const json = { name: 'News', content: content(words), from: [revision], to };
  expect((await admin(path, { method: 'PUT', json })).status).toBe(200);
  const done = await admin(`${path}/publish`, { json: { revision: to, note: '' } });
  expect(done.ok, await done.text()).toBe(true);
}

let people = 0;
const addressOf = new Map<string, string>();
async function person(more = {}) {
  const email = `person${++people}@example.com`;
  const { id } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', email, fields: '{}', ...more })
    .returning('id')
    .executeTakeFirstOrThrow();
  addressOf.set(id, email);
  return id;
}
const persons = (count: number) => Promise.all(Array.from({ length: count }, () => person()));

async function segment(name: string, members: string[]) {
  const { id } = await db
    .insertInto('segments')
    .values({ name, rules: JSON.stringify(anyone), updatedAt: new Date() } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  await join(id, members);
  return id;
}
const anyone = { join: 'and', rules: [] };
const join = async (segmentId: string, members: string[]) => {
  if (!members.length) {
    return;
  }
  const rows = members.map((contactId) => ({ segmentId, contactId }));
  await db.insertInto('segmentMembers').values(rows).execute();
};

const ask = async (path: string, json?: unknown, from = admin) => {
  const response = await from(`/auth/api/broadcasts${path}`, json ? { json } : undefined);
  return { http: response.status, ...(await response.json()) };
};
const start = (email: string, segments: string[], more = {}, from = admin) =>
  ask('', { id: crypto.randomUUID(), email, segments, way: 'background', ...more }, from);

async function run() {
  const log: string[] = [];
  const write = (line: string) => void log.push(line);
  const good = await runBackground('email:send', {
    ...{ db, signal: new AbortController().signal, activityDays: 31 },
    log: { log: write, error: write },
    openApp: async () => vocator.app,
  });
  return { good, log };
}

const kinds = async () =>
  (await db.selectFrom('activity').select('kind').orderBy('at').execute())
    .map(({ kind }) => kind)
    .filter((kind) => kind.startsWith('broadcast.'));
const addresses = (contacts: string[]) => contacts.map((id) => sure(addressOf.get(id))).toSorted();

test('everyone in the segments gets it once, and a second run sends nothing', async () => {
  const [one, both, other] = (await persons(3)) as [string, string, string];
  const email = await makeEmail();
  const segments = [await segment('A', [one, both]), await segment('B', [both, other])];
  const made = await start(email, segments);
  expect(made).toMatchObject({ http: 201, status: 'planned', isWaiting: true, total: null });
  expect(got).toEqual([]);

  expect(await run()).toEqual({ good: true, log: ['Sent 3 of 3 emails.'] });
  expect(got.toSorted()).toEqual(addresses([one, both, other]));
  expect(await ask(`/${made.id}`)).toMatchObject({
    ...{ status: 'sent', total: 3, count: { sent: 3 }, isWaiting: false },
  });
  await run();
  expect(got).toHaveLength(3);
  expect(await kinds()).toEqual(['broadcast.sent']);
});

test('two contacts with the same address each get their own', async () => {
  const members = await Promise.all(
    ['1', '2'].map((externalId) => person({ email: 'same@example.com', externalId })),
  );
  await start(await makeEmail(), [await segment('Same', members)]);
  await run();
  expect(got).toEqual(['same@example.com', 'same@example.com']);
});

test('pressing twice makes one broadcast', async () => {
  const id = crypto.randomUUID();
  const email = await makeEmail();
  const segments = [await segment('Twice', await persons(1))];
  await start(email, segments, { id });
  expect(await start(email, segments, { id })).toMatchObject({ http: 201, id });
  await run();
  expect(got).toHaveLength(1);
  expect(await kinds()).toEqual(['broadcast.sent']);
});

test('it counts who does not get it, and why', async () => {
  const now = new Date();
  const left = await person();
  const members = [
    ...(await persons(2)),
    left,
    await person({ email: null }),
    await person({ blockedAt: now, unsubscribedAt: now }),
    await person({ unsubscribedAt: now }),
  ];
  const segments = [await segment('Everyone', members)];
  const without = [await segment('Left out', [left])];
  const email = await makeEmail({ kind: 'marketing' });
  expect(await ask('/count', { email, segments, without })).toEqual({
    ...{ http: 200, people: 2, isEstimate: false },
    skipped: { without: 1, 'no-address': 1, blocked: 1, unsubscribed: 1 },
  });
  // Who unsubscribed still gets what is no marketing.
  const service = await makeEmail();
  expect(await ask('/count', { email: service, segments, without })).toMatchObject({ people: 3 });

  await start(email, segments, { without });
  await run();
  expect(got.toSorted()).toEqual(addresses(members.slice(0, 2)));

  expect(await ask('/count', { email, segments })).toMatchObject({
    people: 1,
    skipped: { got: 2 },
  });
  expect(await ask('/count', { email, segments, again: true })).toMatchObject({ people: 3 });
});

test('an estimate says that it is one', async () => {
  const segments = [await segment('Many', await persons(3))];
  const { id } = await db
    .selectFrom('users')
    .select('id')
    .where('email', '=', 'admin@example.com')
    .executeTakeFirstOrThrow();
  const user = sure(await findUser(db, id));
  const audience = { emailId: await makeEmail(), kind: 'service' as const, segments, without: [] };
  const all = { ...audience, again: false };
  // With so few contacts, it looks at all of them.
  expect(await estimate(db, all, user)).toEqual({ people: 3, skipped: {}, isEstimate: true });
});

test('it goes to who is there when it starts, and nobody comes in later', async () => {
  const [early, late] = (await persons(2)) as [string, string];
  const id = await segment('Changes', [early]);
  const email = await makeEmail();
  const soon = new Date(Date.now() + 60 * 60_000).toISOString();
  const plan = await start(email, [id], { startAt: soon, way: 'browser' });
  // Nobody has to keep a page open for later.
  expect(plan).toMatchObject({ status: 'planned', way: 'background', isWaiting: false });
  await run();
  expect(got).toEqual([]);

  await join(id, [late]);
  await db
    .updateTable('broadcasts')
    .set({ startAt: sql`now()` })
    .execute();
  let isFirst = true;
  whileSending = async () => {
    if (!isFirst) {
      return;
    }
    isFirst = false;
    await join(id, await persons(1));
  };
  await run();
  expect(got.toSorted()).toEqual(addresses([early, late]));
  expect(await kinds()).toEqual(['broadcast.planned']);
});

test('everyone gets the newest version of the moment it goes out', async () => {
  const email = await makeEmail();
  const { id } = await start(email, [await segment('Newest', await persons(2))]);
  await publish(email, 'Newer');
  await run();
  const rows = await db
    .selectFrom('sentEmails')
    .select('version')
    .where('broadcastId', '=', id)
    .execute();
  expect(rows).toEqual([{ version: 2 }, { version: 2 }]);
});

test('someone who unsubscribes on the way does not get it', async () => {
  const [first, second] = (await persons(2)) as [string, string];
  const email = await makeEmail({ kind: 'marketing' });
  const made = await start(email, [await segment('Leaves', [first, second])]);
  // It started, and nothing went out yet.
  failure = () => ({ problem: 'limit', forNow: true }) as Partial<Failure>;
  await run();
  failure = () => undefined;
  await sql`update contacts set unsubscribed_at = now() where id = ${first}`.execute(db);
  await db
    .updateTable('sentEmails')
    .set({ tryAt: sql`now()` })
    .execute();
  await run();
  expect(got).toEqual(addresses([second]));
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'sent', count: { sent: 1, held: 1 } });
});

/** At most so many marketing emails in so many days. No `emails` is no limit. */
async function limitTo(emails: number, days = 7) {
  const { limit } = await (await admin('/auth/api/mail')).json();
  const json = { emails: String(emails), days: String(days), version: limit.version };
  const answer = await admin('/auth/api/mail/limit', { method: 'PUT', json });
  expect(answer.status).toBe(200);
}

describe('the frequency limit', () => {
  afterEach(() => limitTo(0));

  /** Lets it look as if all emails until now went out so many days ago. */
  const daysAgo = (days: number) =>
    sql`update sent_emails set started_at = started_at - ${days} * interval '1 day'`.execute(db);

  test('skips who got enough marketing emails, and says how many', async () => {
    const members = await persons(3);
    const [often] = members as [string];
    const segments = [await segment('Newsletter', members)];
    const few = [await segment('Often', [often])];
    const marketing = () => makeEmail({ kind: 'marketing' });
    await limitTo(2);
    await start(await marketing(), few);
    // Service emails do not count.
    await start(await makeEmail(), segments);
    await run();
    const second = await marketing();
    expect(await ask('/count', { email: second, segments })).toMatchObject({ people: 3 });
    await start(second, segments);
    await run();

    got.length = 0;
    const third = await marketing();
    expect(await ask('/count', { email: third, segments })).toMatchObject({
      ...{ people: 2, skipped: { limit: 1 } },
    });
    const { id } = await start(third, segments);
    await run();
    expect(got.toSorted()).toEqual(addresses(members.slice(1)));
    expect(await ask(`/${id}`)).toMatchObject({ total: 2, limited: 1, count: { sent: 2 } });

    // They still get what is no marketing.
    const service = await makeEmail();
    expect(await ask('/count', { email: service, segments })).toMatchObject({ people: 3 });
  });

  test('counts whole days, so a weekly newsletter always goes out', async () => {
    const segments = [await segment('Weekly', await persons(1))];
    await limitTo(1);
    await start(await makeEmail({ kind: 'marketing' }), segments);
    await run();
    const email = await makeEmail({ kind: 'marketing' });
    await daysAgo(6);
    expect(await ask('/count', { email, segments })).toMatchObject({ people: 0 });
    await daysAgo(1);
    expect(await ask('/count', { email, segments })).toMatchObject({ people: 1 });
  });

  test('two broadcasts at the same moment never send too many together', async () => {
    const members = await persons(4);
    const segments = [await segment('Both', members)];
    await limitTo(1);
    const made = [
      await start(await makeEmail({ kind: 'marketing' }), segments),
      await start(await makeEmail({ kind: 'marketing' }), segments),
    ];
    await run();
    expect(got.toSorted()).toEqual(addresses(members));
    const counts = await Promise.all(made.map(({ id }) => ask(`/${id}`)));
    const sum = (key: 'sent' | 'held') =>
      counts.reduce((total, { count }) => total + (count[key] ?? 0), 0);
    expect([sum('sent'), sum('held')]).toEqual([4, 4]);
    const { rows } = await sql`
      select distinct details ->> 'problem' as problem from contact_events
      where kind = 'email.held' and contact_id = any(${members}::uuid[])`.execute(db);
    expect(rows).toEqual([{ problem: 'enough' }]);
  });

  test('an email to one contact goes out above the limit, and counts', async () => {
    const [contact] = (await persons(1)) as [string];
    await limitTo(1);
    const letter = await makeEmail({ kind: 'marketing' });
    const send = () =>
      admin(`/auth/api/contacts/${contact}/emails`, {
        json: { email: letter, once: newRevision() },
      });
    expect(await (await send()).json()).toMatchObject({ status: 'sent' });
    expect(await (await send()).json()).toMatchObject({ status: 'sent' });
    const segments = [await segment('One', [contact])];
    const email = await makeEmail({ kind: 'marketing' });
    expect(await ask('/count', { email, segments })).toMatchObject({ people: 0 });
  });
});

test('two contacts that became one on the way get one email', async () => {
  const [stays, goes] = (await persons(2)) as [string, string];
  const made = await start(await makeEmail(), [await segment('Merged', [stays, goes])]);
  failure = () => ({ problem: 'limit', forNow: true });
  await run();
  await sql`update sent_emails set contact_id = ${stays}, try_at = now()`.execute(db);
  failure = () => undefined;
  await run();
  expect(got).toEqual(addresses([stays]));
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'sent', count: { sent: 1 } });
});

test('pause, continue and stop', async () => {
  const email = await makeEmail();
  const made = await start(email, [await segment('Pauses', await persons(60))]);
  /** Asks for it at the third email. All after that one wait for the answer, also on a slow computer. */
  const during = (what: 'pause' | 'stop') => {
    let count = 0;
    let asked: Promise<unknown> | undefined;
    whileSending = async () => {
      if (++count >= 3) {
        await (asked ??= ask(`/${made.id}/${what}`, {}));
      }
    };
  };
  during('pause');
  await run();
  const paused = await ask(`/${made.id}`);
  expect(paused).toMatchObject({ status: 'paused', problem: null, total: 60 });
  expect(got.length).toBeLessThan(60);
  const before = got.length;
  await run();
  expect(got).toHaveLength(before);

  during('stop');
  const goOn = () => ask(`/${made.id}/continue`, { way: 'background' });
  expect(await goOn()).toMatchObject({ status: 'sending' });
  await run();
  const stopped = await ask(`/${made.id}`);
  expect(stopped.status).toBe('stopped');
  expect(stopped.count).toEqual({ sent: got.length });
  expect(got.length).toBeLessThan(60);
  expect(new Set(got).size).toBe(got.length);
  // It is over.
  expect(await goOn()).toMatchObject({ status: 'stopped' });
  expect(await kinds()).toEqual([
    ...['broadcast.sent', 'broadcast.paused', 'broadcast.continued', 'broadcast.stopped'],
  ]);
});

test('a page sends it in parts, and closing the page pauses it', async () => {
  await vocator.stop();
  vocator = await restart({ MAIL_PER_SECOND: '2' });
  const email = await makeEmail();
  const made = await start(email, [await segment('Page', await persons(6))], { way: 'browser' });
  // The command leaves it alone.
  await run();
  expect(got).toEqual([]);
  expect(await ask(`/${made.id}/next`, {})).toMatchObject({
    ...{ status: 'sending', total: 6, count: { sent: 4, waiting: 2 }, wait: 0 },
  });
  await db
    .updateTable('broadcasts')
    .set({ seenAt: sql`now() - interval '2 minutes'` })
    .execute();
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'paused', problem: 'closed' });
  const { http } = await ask(`/${made.id}/next`, {});
  expect([http, got.length]).toEqual([200, 4]);

  await ask(`/${made.id}/continue`, { way: 'browser' });
  expect(await ask(`/${made.id}/next`, {})).toMatchObject({ status: 'sent', count: { sent: 6 } });
  expect(new Set(got).size).toBe(6);
});

/** With another .env. */
async function restart(env: Record<string, string>) {
  const next = await startVocator({
    ...{ db, env },
    async sendMail({ to }: Parameters<SendMail>[0]) {
      await whileSending();
      const wrong = failure(to);
      if (wrong) {
        throw Object.assign(new Error('No mail today'), wrong);
      }
      // Signing in sends emails too.
      if (!to.startsWith('admin')) {
        got.push(to);
      }
    },
  });
  vocator = next;
  admin = await next.logInAsAdmin();
  owner = await next.logInWithRole({ ...may, 'contacts.view': 'own', 'emails.broadcast': 'all' });
  viewer = await next.logInWithRole({ 'emails.view': 'all' });
  return next;
}

test('it never goes faster than the setting', async () => {
  await vocator.stop();
  vocator = await restart({ MAIL_PER_SECOND: '10' });
  await db.updateTable('emailPace').set({ nextAt: new Date() }).execute();
  await start(await makeEmail(), [await segment('Slow', await persons(8))]);
  const from = performance.now();
  await run();
  expect(got).toHaveLength(8);
  // The first one goes at once.
  expect(performance.now() - from).toBeGreaterThan(650);
  await vocator.stop();
  vocator = await restart({ MAIL_PER_SECOND: '1000' });
});

test('a wrong setting pauses it, and nobody is skipped', async () => {
  const made = await start(await makeEmail(), [await segment('Login', await persons(12))]);
  failure = () => ({ problem: 'login' }) as Partial<Failure>;
  expect((await run()).good).toBe(false);
  const paused = await ask(`/${made.id}`);
  expect(paused).toMatchObject({ status: 'paused', problem: 'login' });

  failure = () => undefined;
  await ask(`/${made.id}/continue`, { way: 'background' });
  await db
    .updateTable('sentEmails')
    .set({ tryAt: sql`now()` })
    .execute();
  await run();
  expect(got).toHaveLength(12);
});

test('a full service gets the rest later', async () => {
  const made = await start(await makeEmail(), [await segment('Busy', await persons(40))]);
  let tries = 0;
  failure = () => (++tries, { problem: 'limit', forNow: true }) as Partial<Failure>;
  await run();
  expect(tries).toBeLessThan(40);
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'sending', count: { waiting: 40 } });
  failure = () => undefined;
  await db
    .updateTable('sentEmails')
    .set({ tryAt: sql`now()` })
    .execute();
  await run();
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'sent', count: { sent: 40 } });
});

test('one bad address stops nobody else', async () => {
  const members = await persons(3);
  const bad = addressOf.get(sure(members[1]));
  failure = (to) => (to === bad ? ({ problem: 'address' } as Partial<Failure>) : undefined);
  const made = await start(await makeEmail(), [await segment('Bad', members)]);
  await run();
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'sent', count: { sent: 2, failed: 1 } });
});

test('it only goes to people that the sender may see', async () => {
  const { id } = (await (await owner('/auth/api/session')).json()).user;
  const mine = await person({ ownerId: id });
  const segments = [await segment('Mixed', [mine, ...(await persons(2))])];
  const email = await makeEmail();
  expect(await ask('/count', { email, segments }, owner)).toMatchObject({
    ...{ people: 1, skipped: { hidden: 2 } },
  });
  await start(email, segments, {}, owner);
  await run();
  expect(got).toEqual(addresses([mine]));
});

test('it pauses when the sender lost the right to send', async () => {
  const email = await makeEmail();
  const made = await start(email, [await segment('Lost', await persons(1))], {}, owner);
  const id = (await (await owner('/auth/api/session')).json()).user.id as string;
  const permissions = JSON.stringify(may);
  await sql`update roles set permissions = ${permissions}::jsonb from users
    where roles.id = role_id and users.id = ${id}`.execute(db);
  await run();
  expect(got).toEqual([]);
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'paused', problem: 'no-right' });
  // Whoever continues it is the sender from then on.
  await ask(`/${made.id}/continue`, { way: 'background' });
  await run();
  expect(got).toHaveLength(1);
});

test('what it refuses', async () => {
  const email = await makeEmail();
  const segments = [await segment('No', await persons(1))];
  const code = async (answer: ReturnType<typeof ask>) => {
    const { http, code } = await answer;
    return [http, code];
  };
  const draft = await makeEmail({ isPublished: false });
  expect(await code(start(draft, segments))).toEqual([409, 'not-published']);
  const past = new Date(Date.now() - 60_000).toISOString();
  expect(await code(start(email, segments, { startAt: past }))).toEqual([400, 'moment-past']);
  const far = new Date(Date.now() + 500 * 24 * 60 * 60_000).toISOString();
  expect(await code(start(email, segments, { startAt: far }))).toEqual([400, 'moment-far']);
  expect((await start(email, [crypto.randomUUID()])).http).toBe(404);
  expect((await start(email, [])).http).toBe(400);
  expect((await start(email, segments, {}, viewer)).http).toBe(403);
  expect((await ask(`/${crypto.randomUUID()}`)).http).toBe(404);
  const made = await start(email, segments);
  for (const what of ['pause', 'stop', 'next']) {
    expect((await ask(`/${made.id}/${what}`, {}, viewer)).http).toBe(403);
  }
  // Who may see emails sees the results, without the names of segments.
  const [seen] = await (await viewer(`/auth/api/broadcasts?email=${email}`)).json();
  expect(seen).toMatchObject({ id: made.id, segments: [{ name: null }] });
});

test('what it uses stays until it is over', async () => {
  const email = await makeEmail();
  const id = await segment('Used', await persons(1));
  const made = await start(email, [id]);
  const remove = async (path: string) => {
    const response = await admin(`/auth/api${path}`, { method: 'DELETE' });
    return [response.status, (await response.json().catch(() => ({}))).code];
  };
  expect(await remove(`/segments/${id}`)).toEqual([409, 'segment-in-broadcast']);
  expect(await remove(`/emails/${email}`)).toEqual([409, 'email-in-broadcast']);
  await run();
  expect((await remove(`/segments/${id}`))[0]).toBeLessThan(300);
  expect((await remove(`/emails/${email}`))[0]).toBeLessThan(300);
  // What went out is still known.
  expect(await ask(`/${made.id}`)).toMatchObject({ status: 'sent', segments: [{ name: 'Used' }] });
});

test('the timeline says which broadcast it was, and the dashboard shows a paused one', async () => {
  const [contact] = (await persons(1)) as [string];
  const email = await makeEmail();
  await start(email, [await segment('Readers', [contact])]);
  await run();
  const { events } = await (await admin(`/auth/api/contacts/${contact}/events?only=emails`)).json();
  expect(events[0]).toMatchObject({
    ...{ kind: 'email.sent', details: { broadcast: { segments: ['Readers'] } } },
  });

  const made = await start(email, [await segment('More', await persons(1))], { way: 'browser' });
  await db.updateTable('broadcasts').set({ status: 'paused' }).where('id', '=', made.id).execute();
  const path = '/auth/api/dashboard/parts/attention/count';
  const text = await (await admin(path, { json: { force: true } })).text();
  expect(text).toContain('The broadcast of {name} is paused');
});

describe('in test mode', () => {
  afterEach(() => setTestMode(admin, undefined, { pause: false }));

  test('only allowed addresses get it, and the others are counted apart', async () => {
    const members = await persons(3);
    const [first] = members as [string];
    const segments = [await segment('Test', members)];
    const email = await makeEmail({ kind: 'marketing' });
    await setTestMode(admin, addresses([first]));
    expect(await ask('/count', { email, segments })).toMatchObject({
      ...{ people: 1, skipped: { 'test-mode': 2 } },
    });
    const { id } = await start(email, segments);
    await run();
    expect(got).toEqual(addresses([first]));
    expect(await ask(`/${id}`)).toMatchObject({
      ...{ status: 'sent', total: 3, isTest: true, count: { sent: 1, test: 2 } },
    });
    // What was held back is no email that they already got.
    await setTestMode(admin, undefined);
    expect(await ask('/count', { email, segments })).toMatchObject({
      ...{ people: 2, skipped: { got: 1 } },
    });
  });

  test('who unsubscribed keeps that reason', async () => {
    const gone = await person({ unsubscribedAt: new Date() });
    const email = await makeEmail({ kind: 'marketing' });
    await setTestMode(admin, []);
    expect(await ask('/count', { email, segments: [await segment('Gone', [gone])] })).toMatchObject(
      { people: 0, skipped: { unsubscribed: 1 } },
    );
  });

  test('one that started stays a test after test mode is off', async () => {
    const members = await persons(2);
    const [first] = members as [string];
    await setTestMode(admin, addresses([first]));
    const { id } = await start(await makeEmail(), [await segment('Halfway', members)]);
    let isFirst = true;
    whileSending = async () => {
      if (isFirst) {
        isFirst = false;
        await setTestMode(admin, undefined);
      }
    };
    await run();
    await run();
    expect(got).toEqual(addresses([first]));
    expect(await ask(`/${id}`)).toMatchObject({ status: 'sent', count: { sent: 1, test: 1 } });
  });

  test('turning it off pauses a planned one, and someone continues it', async () => {
    await setTestMode(admin, []);
    const soon = new Date(Date.now() + 60 * 60_000).toISOString();
    const members = await persons(1);
    const segments = [await segment('Later', members)];
    const { id } = await start(await makeEmail(), segments, { startAt: soon });
    await setTestMode(admin, undefined);
    expect(await ask(`/${id}`)).toMatchObject({ status: 'paused', problem: 'test-mode' });
    await run();
    expect(got).toEqual([]);
    expect((await ask(`/${id}/continue`, { way: 'background' })).http).toBe(200);
  });
});
