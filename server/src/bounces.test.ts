import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { countAudience } from './broadcast-people.ts';
import type { SendMail } from './mail.ts';
import { findUser } from './permissions.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let viewer: Send;
let address: string;
/** What Vocator itself sent, with the service that these tests put in place of Mailjet. */
const mails: { To: { Email: string }[]; Subject: string; CustomID?: string }[] = [];
const real = globalThis.fetch;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!String(url).includes('mailjet.com')) {
      return real(url, init);
    }
    mails.push(...JSON.parse(String(init.body)).Messages);
    return Response.json({ Messages: [{ Status: 'success' }] });
  });
  vocator = await startVocator({
    ...{ db, clickPatience: 100, sendMail: (async () => {}) satisfies SendMail },
    env: {
      ...{ MAILJET_API_KEY: 'a1'.repeat(16), MAILJET_SECRET_KEY: 'b2'.repeat(16) },
      MAIL_FROM: 'news@example.com',
    },
  });
  admin = await vocator.logInAsAdmin();
  viewer = await vocator.logInWithRole({ 'mail.view': 'all' });
  address = (await reportsOf(admin)).address.replace(vocator.publicUrl, '');
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  mails.length = 0;
  await db.deleteFrom('sentEmails').execute();
  await db.deleteFrom('broadcasts').execute();
});

async function reportsOf(send: Send) {
  const { services } = await (await send('/auth/api/mail')).json();
  return services.find(({ kind }: { kind: string }) => kind === 'mailjet').reports;
}

async function theAdmin() {
  const { id } = await db
    .selectFrom('users')
    .select('id')
    .where('email', '=', 'admin@example.com')
    .executeTakeFirstOrThrow();
  return sure(await findUser(db, id));
}

let people = 0;
async function person(more = {}) {
  const email = `ada${++people}@example.com`;
  const { id } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', email, fields: '{}', ...more } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id, email };
}

let sent = 0;
async function got({ id: contactId, email }: { id: string; email: string }, more = {}) {
  const serviceId = `number-${++sent}`;
  await db
    .insertInto('sentEmails')
    .values({
      ...{ contactId, name: 'News', address: email, status: 'sent', endedAt: new Date() },
      ...{ code: crypto.randomUUID().replaceAll('-', ''), source: '{"type":"user"}' },
      ...{ serviceId: `env:${serviceId}`, ...more },
    } as never)
    .execute();
  return serviceId;
}

const report = (body: unknown, path = address) =>
  vocator.visitor(path, { method: 'POST', body: JSON.stringify(body) });
const wrong = { event: 'bounce', hard_bounce: true, error: 'user unknown', comment: '550 nobody' };
const full = { event: 'bounce', hard_bounce: false, error: 'quota exceeded' };
const tell = async (CustomID: string, event: object) =>
  expect((await report({ ...event, CustomID })).status).toBe(200);

const read = async (id: string) => (await admin(`/auth/api/contacts/${id}`)).json();
const kinds = async (id: string) =>
  (await (await admin(`/auth/api/contacts/${id}/events`)).json()).events.map(
    ({ kind }: { kind: string }) => kind,
  );

test('only takes reports at its own address, which not everyone sees', async () => {
  expect(address).toMatch(/^\/webhooks\/mail\/env\/[\w-]{32}$/);
  expect((await reportsOf(viewer)).address).toBeNull();
  expect((await report([], `${address.slice(0, -1)}!`)).status).toBe(404);
  expect((await report([], address.replace('env', 'smtp'))).status).toBe(404);
  expect((await report([], address.replace('env', 'ses'))).status).toBe(404);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const broken = await vocator.visitor(address, { method: 'POST', body: 'no json' });
  expect(broken.status).toBe(400);
  await tell('unknown', wrong);
  expect((await reportsOf(admin)).heardAt).not.toBeNull();
});

test('an address that does not exist gets nothing any more, until there is another one', async () => {
  const ada = await person();
  const id = await got(ada);
  await tell(id, wrong);
  // The same report comes in twice sometimes.
  await tell(id, wrong);
  expect(await read(ada.id)).toMatchObject({
    ...{ unsubscribedCause: 'bounce', bouncedReason: 'no-mailbox', unsubscribedWith: 'News' },
  });
  expect(await kinds(ada.id)).toEqual(['contact.unsubscribed', 'email.bounced']);

  const user = await theAdmin();
  const segment = await db
    .insertInto('segments')
    .values({ name: 'All', rules: '{"join":"and","rules":[]}', updatedAt: new Date() } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('segmentMembers')
    .values({ segmentId: segment.id, contactId: ada.id })
    .execute();
  const audience = {
    emailId: crypto.randomUUID(),
    segments: [segment.id],
    without: [],
    again: false,
  };
  // Also no service emails.
  expect(await countAudience(db, { ...audience, kind: 'service' }, user)).toMatchObject({
    ...{ people: 0, skipped: { bounced: 1 } },
  });

  const change = { method: 'PATCH', body: JSON.stringify({ email: `new-${ada.email}` }) };
  expect((await admin(`/auth/api/contacts/${ada.id}`, change)).ok).toBe(true);
  expect(await read(ada.id)).toMatchObject({
    ...{ unsubscribedAt: null, unsubscribedCause: null, bouncedAt: null },
  });
  expect((await kinds(ada.id)).slice(0, 2).toSorted()).toEqual([
    'contact.changed',
    'contact.subscribed',
  ]);
});

test('someone who unsubscribed themselves stays unsubscribed with a new address', async () => {
  const ada = await person({ unsubscribedAt: new Date() });
  await tell(await got(ada), wrong);
  expect(await read(ada.id)).toMatchObject({
    unsubscribedCause: null,
    bouncedReason: 'no-mailbox',
  });
  const change = { method: 'PATCH', body: JSON.stringify({ email: `new-${ada.email}` }) };
  expect((await admin(`/auth/api/contacts/${ada.id}`, change)).ok).toBe(true);
  const after = await read(ada.id);
  expect(after.bouncedAt).toBeNull();
  expect(after.unsubscribedAt).not.toBeNull();
});

test('a report about an old address says nothing about the new one', async () => {
  const ada = await person();
  await tell(await got({ ...ada, email: 'old@example.com' }), wrong);
  expect(await read(ada.id)).toMatchObject({ unsubscribedAt: null, bouncedAt: null });
  expect(await kinds(ada.id)).toEqual(['email.bounced']);
});

test('five full mailboxes in a row count, but only over two weeks', async () => {
  const day = (days: number) => ({ endedAt: new Date(Date.now() - days * 86_400_000) });
  const bounceAll = async (days: number[], arrives?: number) => {
    const ada = await person();
    const ids = [];
    for (const one of days) {
      ids.push(await got(ada, day(one)));
    }
    for (const [index, id] of ids.entries()) {
      if (index !== arrives) {
        await tell(id, full);
      }
    }
    return (await read(ada.id)).bouncedReason;
  };
  expect(await bounceAll([15, 12, 8, 4, 0])).toBe('full');
  expect(await bounceAll([13, 12, 8, 4, 0])).toBeNull();
  expect(await bounceAll([15, 8, 4, 0])).toBeNull();
  expect(await bounceAll([20, 15, 12, 8, 4], 2)).toBeNull();
});

test('someone who marks an email as spam still gets service emails', async () => {
  const ada = await person();
  await tell(await got(ada), { event: 'spam' });
  expect(await read(ada.id)).toMatchObject({ unsubscribedCause: 'spam', bouncedAt: null });
  expect(await kinds(ada.id)).toEqual(['contact.unsubscribed', 'email.spam']);
  const json = { way: 'subscribed', reason: 'Was a mistake' };
  expect((await admin(`/auth/api/contacts/${ada.id}/contactable`, { json })).ok).toBe(true);
  expect(await read(ada.id)).toMatchObject({ unsubscribedAt: null, unsubscribedCause: null });
});

test('someone who unsubscribes at the mail service gets no more marketing emails', async () => {
  const ada = await person();
  const id = await got(ada);
  await tell(id, { event: 'unsub' });
  await tell(id, { event: 'unsub' });
  expect(await read(ada.id)).toMatchObject({
    ...{ unsubscribedAt: expect.any(String), unsubscribedCause: null, bouncedAt: null },
  });
  expect(await kinds(ada.id)).toEqual(['contact.unsubscribed']);
  const { unsubscribedAt } = await db
    .selectFrom('sentEmails')
    .select('unsubscribedAt')
    .where('contactId', '=', ada.id)
    .executeTakeFirstOrThrow();
  expect(unsubscribedAt).toEqual(expect.any(Date));
});

test('an email has its own number at the service, and can say that it arrived', async () => {
  const ada = await person();
  const content = {
    ...{ format: 3, preview: [], replyTo: '', subject: [{ type: 'text', text: 'Hello' }] },
    blocks: [{ id: 'a', type: 'text', lines: [{ text: [{ type: 'text', text: 'Hello' }] }] }],
  };
  const emails = '/auth/api/emails';
  const { id } = await (await admin(emails, { json: { name: 'Hi', kind: 'service' } })).json();
  const { revision } = await (await admin(`${emails}/${id}`)).json();
  const to = crypto.randomUUID().replaceAll('-', '');
  const json = { name: 'Hi', content, from: [revision], to };
  await admin(`${emails}/${id}`, { method: 'PUT', json });
  await admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } });
  const once = crypto.randomUUID().replaceAll('-', '');
  await admin(`/auth/api/contacts/${ada.id}/emails`, { json: { email: id, once } });
  const [mail] = mails;
  expect(mail).toMatchObject({ To: [{ Email: ada.email }], CustomID: expect.any(String) });
  await tell(sure(sure(mail).CustomID), { event: 'sent', time: Math.floor(Date.now() / 1000) - 5 });
  const { numbers } = await (await admin(`${emails}/${id}/results`)).json();
  expect(numbers).toMatchObject({ sent: 1, arrived: 1, bounced: 0, spam: 0 });
  await tell(sure(sure(mail).CustomID), wrong);
  const { people } = await (await admin(`${emails}/${id}/results/people?only=bounced`)).json();
  expect(people).toMatchObject([{ contactId: ada.id, bounceReason: 'no-mailbox', status: 'sent' }]);
});

/** A broadcast that goes out now, of which so many emails are gone. */
async function broadcast(gone: number) {
  const user = await theAdmin();
  const id = crypto.randomUUID();
  await db
    .insertInto('broadcasts')
    .values({
      ...{ id, name: 'Spring', segments: '[]', without: '[]', again: false },
      ...{ way: 'background', status: 'sending', userId: user.id, userName: user.name },
      ...{ startAt: new Date(), startedAt: new Date(), total: gone + 1, language: 'nl' },
    } as never)
    .execute();
  const { id: contactId } = await person();
  await sql`
    insert into sent_emails (contact_id, name, code, source, broadcast_id, status, ended_at, service_id)
    select ${contactId}, 'Spring', md5(${id} || n), '{"type":"broadcast"}', ${id}, 'sent', now(),
      'env:' || ${id} || n
    from generate_series(1, ${gone}::int) n`.execute(db);
  // One still waits, so it does not end.
  await sql`
    insert into sent_emails (contact_id, name, code, source, broadcast_id)
    values (${contactId}, 'Spring', md5(${id}), '{"type":"broadcast"}', ${id})`.execute(db);
  const now = () =>
    db
      .selectFrom('broadcasts')
      .select(['status', 'problem', 'ignoresReports'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
  const tellAbout = (from: number, to: number, event: object) => tellMany(id, from, to, event);
  return { id, now, tellAbout };
}

async function tellMany(id: string, from: number, to: number, event: object) {
  const all = Array.from({ length: to - from + 1 }, (_, n) => ({
    ...{ ...event, CustomID: `${id}${from + n}` },
  }));
  expect((await report(all)).status).toBe(200);
}

test('a broadcast pauses at 5% bounces, tells who started it, and does so once', async () => {
  const { id, now, tellAbout } = await broadcast(500);
  await tellAbout(1, 24, full);
  expect(await now()).toMatchObject({ status: 'sending' });
  await tellAbout(25, 25, full);
  expect(await now()).toMatchObject({ status: 'paused', problem: 'bounces' });
  expect(mails).toMatchObject([{ Subject: expect.stringContaining('Spring') }]);
  expect(sure(mails[0]).Subject).toContain('gepauzeerd');

  const json = { way: 'background' };
  const answer = await admin(`/auth/api/broadcasts/${id}/continue`, { json });
  expect(answer.status, await answer.text()).toBe(200);
  expect(await now()).toMatchObject({ status: 'sending', ignoresReports: true });
  await tellAbout(26, 40, full);
  expect(await now()).toMatchObject({ status: 'sending' });
  expect(mails).toHaveLength(1);
});

test('a broadcast pauses at 0.3% spam reports, but not in its first 500 emails', async () => {
  const small = await broadcast(499);
  await small.tellAbout(1, 40, { event: 'spam' });
  expect(await small.now()).toMatchObject({ status: 'sending' });
  const { now, tellAbout } = await broadcast(1000);
  await tellAbout(1, 2, { event: 'spam' });
  // What the service never sent, says nothing about the list.
  await tellAbout(100, 200, { event: 'blocked', error: 'preblocked' });
  expect(await now()).toMatchObject({ status: 'sending' });
  await tellAbout(3, 3, { event: 'spam' });
  expect(await now()).toMatchObject({ status: 'paused', problem: 'spam' });
});
