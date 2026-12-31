import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { findApp } from './app-rights.ts';
import { runBackground } from './background-commands.ts';
import type { Content } from './email-content.ts';
import type { Failure, SendMail } from './mail.ts';
import { sure } from './sure.ts';
import {
  createTestDatabase,
  makeTestApp,
  setTestMode,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
let failure: Partial<Failure> | undefined;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** Only sends emails to one person. */
let shop: TestApp;
let planner: TestApp;
/** Changes contacts, and cannot send. */
let crm: TestApp;

const at = () => ({ db, publicUrl: vocator.publicUrl });

beforeAll(async () => {
  vocator = await startVocator({
    db,
    env: { MAIL_PER_SECOND: '1000' },
    async sendMail(mail) {
      if (failure) {
        throw Object.assign(new Error('No mail today'), failure);
      }
      if (!mail.to.startsWith('admin')) {
        mails.push(mail);
      }
    },
  });
  admin = await vocator.logInAsAdmin();
  shop = await makeTestApp(at(), 'Webshop', ['emails.view', 'emails.send']);
  planner = await makeTestApp(at(), 'Planner', [
    ...['emails.view', 'emails.broadcast', 'segments.view', 'contacts.view'],
  ]);
  crm = await makeTestApp(at(), 'CRM', ['contacts.view', 'contacts.edit']);
});
beforeEach(async () => {
  mails.length = 0;
  failure = undefined;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await sql`truncate broadcasts, contacts, segments, activity cascade`.execute(db);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

const order: Partial<Content> = {
  subject: [
    { type: 'text', text: 'Order ' },
    { type: 'field', field: 'data:order_number', fallback: 'without a number' },
  ],
  data: [
    { name: 'order_number', example: '1042' },
    { name: 'total', example: '€ 10' },
  ],
  blocks: [
    {
      ...{ id: 'text', type: 'text' },
      lines: [{ text: [{ type: 'field', field: 'data:total', fallback: 'nothing' }] }],
    },
  ],
};

async function makeEmail(kind = 'service', more: Partial<Content> = order, isPublished = true) {
  const made = await admin('/auth/api/emails', { json: { name: 'Order', kind } });
  const { id } = await made.json();
  if (!isPublished) {
    return id as string;
  }
  const path = `/auth/api/emails/${id}`;
  const { revision } = await (await admin(path)).json();
  const to = crypto.randomUUID().replaceAll('-', '');
  const content = { format: 3, subject: [], preview: [], blocks: [], ...more };
  const saved = await admin(path, {
    method: 'PUT',
    json: { name: 'Order', content, from: [revision], to },
  });
  expect(saved.status, await saved.text()).toBe(200);
  const done = await admin(`${path}/publish`, { json: { revision: to, note: '' } });
  expect(done.ok, await done.text()).toBe(true);
  return id as string;
}

let people = 0;
async function person(more: object = {}) {
  const { id } = await db
    .insertInto('contacts')
    .values({ firstName: 'Eva', email: `eva${++people}@example.com`, fields: '{}', ...more })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
const send = (email: string, contactId: string, data?: object, headers = {}) =>
  shop('POST', `/emails/${email}/send`, { contactId, data }, headers);
/** Vocator sends it after the answer. */
const whenDone = (id: string, from = shop) =>
  vi.waitFor(async () => {
    const { json } = await from('GET', `/sent-emails/${id}`);
    expect(['waiting', 'sending']).not.toContain(json.status);
    return json;
  });
const eventsOf = (contactId: string) =>
  db
    .selectFrom('contactEvents')
    .select(['kind', 'details'])
    .where('contactId', '=', contactId)
    .orderBy('at')
    .execute();

test('an app sends an email with extra data, and sees what happened', async () => {
  const [email, eva] = [await makeEmail(), await person()];
  const { json: before } = await shop('GET', `/emails/${email}`);
  expect(before.data).toEqual(order.data);
  expect(before.totals).toMatchObject({
    sent: 0,
    arrived: null,
    opened: null,
    clicked: null,
    bounced: 0,
  });
  const { status, json } = await send(email, eva, { order_number: 1042, total: '€ 49.95 <b>' });
  expect(status, JSON.stringify(json)).toBe(201);
  expect(json).toMatchObject({ contactId: eva, emailId: email, status: 'waiting', sentAt: null });
  expect(await whenDone(json.id)).toMatchObject({
    ...{ status: 'sent', problem: null, version: 1, sentAt: expect.any(String) },
    ...{ openedAt: null, clickedAt: null, bounce: null },
  });
  expect(mails).toHaveLength(1);
  expect(mails[0]).toMatchObject({ subject: 'Order 1042' });
  expect(sure(mails[0]).html).toContain('€ 49.95 &#60;b&#62;');
  const app = { name: 'Webshop' };
  expect(await eventsOf(eva)).toMatchObject([{ kind: 'email.sent', details: { app } }]);
  // Nothing stays that the email does not need.
  const { data } = await db.selectFrom('sentEmails').select('data').executeTakeFirstOrThrow();
  expect(data).toEqual({});
});

test('data that is left out is empty, and an unknown name is refused', async () => {
  const [email, eva] = [await makeEmail(), await person()];
  const wrong = await send(email, eva, { order: '1' });
  expect(wrong).toMatchObject({ status: 422, json: { errors: [{ field: 'data.order' }] } });
  const { json } = await send(email, eva);
  await whenDone(json.id);
  expect(mails.map(({ subject }) => subject)).toEqual(['Order without a number']);
});

test('the same Idempotency-Key sends one email', async () => {
  const [email, eva] = [await makeEmail(), await person()];
  const header = { 'Idempotency-Key': 'order 1042' };
  const first = await send(email, eva, {}, header);
  const second = await send(email, eva, {}, header);
  expect(second.json.id).toBe(first.json.id);
  await whenDone(first.json.id);
  expect(mails).toHaveLength(1);
});

test('says right away who does not get it', async () => {
  const marketing = await makeEmail('marketing');
  const service = await makeEmail();
  const gone = await person({ unsubscribedAt: new Date() });
  const held = await send(marketing, gone);
  expect(held).toMatchObject({ status: 201, json: { status: 'held', problem: 'unsubscribed' } });
  expect((await eventsOf(gone)).map(({ kind }) => kind)).toEqual(['email.held']);
  await whenDone((await send(service, gone)).json.id);
  expect(mails).toHaveLength(1);

  const blocked = await person({ blockedAt: new Date() });
  expect((await send(service, blocked)).json).toMatchObject({ status: 'held', problem: 'blocked' });
  const codes = await Promise.all([
    send(service, await person({ email: null, externalId: '7' })),
    send(service, crypto.randomUUID()),
    send(crypto.randomUUID(), gone),
    send(await makeEmail('service', order, false), gone),
  ]);
  expect(codes.map(({ status, json }) => [status, json.code])).toEqual([
    [409, 'contact-no-email'],
    [404, 'no-contact'],
    [404, 'no-email'],
    [409, 'not-published'],
  ]);
});

test('it tries again later with the same data', async () => {
  failure = { problem: 'offline', forNow: true };
  const [email, eva] = [await makeEmail(), await person()];
  const { json } = await send(email, eva, { order_number: '7' });
  await vi.waitFor(async () => {
    const now = await shop('GET', `/sent-emails/${json.id}`);
    expect(now.json).toMatchObject({ status: 'waiting', problem: 'offline' });
  });
  failure = undefined;
  await sql`update sent_emails set try_at = now()`.execute(db);
  await run();
  expect(mails.map(({ subject }) => subject)).toEqual(['Order 7']);
});

test('an app only sees what it sent, and needs a permission for each', async () => {
  const [email, eva] = [await makeEmail(), await person()];
  const { json } = await send(email, eva);
  await whenDone(json.id);
  const other = await makeTestApp(at(), 'Other', ['emails.view', 'emails.send']);
  expect((await other('GET', `/sent-emails/${json.id}`)).json.code).toBe('no-sent-email');
  const refused = await Promise.all([
    planner('POST', `/emails/${email}/send`, { contactId: eva }),
    shop('POST', '/broadcasts', { emailId: email, segments: [crypto.randomUUID()] }),
    crm('POST', `/emails/${email}/send`, { contactId: eva }),
  ]);
  expect(refused.map(({ status }) => status)).toEqual([403, 403, 403]);
});

test('unsubscribes contacts, and subscribes one again with a reason', async () => {
  const eva = await person({ email: 'known@example.com' });
  const contact = {
    email: 'known@example.com',
    unsubscribed: true,
    unsubscribedReason: 'By phone',
  };
  const saved = await crm('POST', '/contacts', {
    contacts: [
      contact,
      { email: 'new@example.com', unsubscribed: true },
      { ...contact, unsubscribed: false },
    ],
  });
  expect(saved.json.results).toMatchObject([
    { status: 'updated', id: eva },
    { status: 'added' },
    { status: 'refused', problem: 'check-input', field: 'unsubscribed' },
  ]);
  const read = async () => (await crm('GET', `/contacts/${eva}`)).json;
  expect(await read()).toMatchObject({
    ...{ unsubscribedAt: expect.any(String), unsubscribedReason: 'By phone', blockedAt: null },
  });
  const why = { kind: 'contact.unsubscribed', details: { why: 'By phone', app: { name: 'CRM' } } };
  expect(await eventsOf(eva)).toContainEqual(expect.objectContaining({ kind: why.kind }));
  expect((await eventsOf(eva)).find(({ kind }) => kind === why.kind)).toMatchObject(why);

  const change = (json: object) => crm('PATCH', `/contacts/${eva}`, json);
  expect(await change({ unsubscribed: false })).toMatchObject({
    ...{ status: 400, json: { code: 'reason-needed' } },
  });
  expect((await read()).unsubscribedAt).not.toBeNull();
  expect((await change({ unsubscribed: false, unsubscribedReason: 'Asked for it' })).status).toBe(
    200,
  );
  expect(await read()).toMatchObject({ unsubscribedAt: null, unsubscribedReason: null });
});

async function segment(members: string[]) {
  const { id } = await db
    .insertInto('segments')
    .values({
      name: `S${++people}`,
      rules: '{"join":"and","rules":[]}',
      updatedAt: new Date(),
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  if (members.length) {
    const rows = members.map((contactId) => ({ segmentId: id, contactId }));
    await db.insertInto('segmentMembers').values(rows).execute();
  }
  return id;
}
const run = () =>
  runBackground('email:send', {
    ...{ db, signal: new AbortController().signal, activityDays: 31 },
    log: { log: () => {}, error: () => {} },
    openApp: async () => vocator.app,
  });

test('an app starts a broadcast, which leaves out who unsubscribed', async () => {
  const email = await makeEmail('marketing');
  const eva = await person();
  const members = [eva, await person(), await person({ unsubscribedAt: new Date() })];
  const wanted = { emailId: email, segments: [await segment(members)] };
  const { status, json } = await planner('POST', '/broadcasts', wanted);
  expect(status, JSON.stringify(json)).toBe(201);
  expect(json).toMatchObject({ status: 'planned', startedBy: 'Planner', people: null });
  await run();
  expect(mails).toHaveLength(2);
  expect((await planner('GET', `/broadcasts/${json.id}`)).json).toMatchObject({
    ...{ status: 'sent', people: 2, counts: { sent: 2, waiting: 0 } },
  });
  expect(await eventsOf(eva)).toMatchObject([{ details: { app: { name: 'Planner' } } }]);
  const activity = await db.selectFrom('activity').select(['kind', 'details']).execute();
  expect(activity).toContainEqual({ kind: 'broadcast.sent', details: { app: 'Planner' } });
  // The email arrived twice, and one of them opened it. Clicks do not count in this email.
  await db.updateTable('sentEmails').set({ arrivedAt: new Date(), followsClicks: false }).execute();
  await sql`insert into email_opens (email_id, broadcast_id, hour, opens)
    values (${email}, ${json.id}, date_trunc('hour', now()), 1)`.execute(db);
  const totals = {
    ...{ sent: 2, arrived: 2, opened: 1, clicked: null, bounced: 0, spam: 0, unsubscribed: 0 },
  };
  const totalsOf = async (path: string) => (await planner('GET', path)).json.totals;
  expect(await totalsOf(`/broadcasts/${json.id}`)).toEqual(totals);
  expect(await totalsOf(`/emails/${email}`)).toEqual(totals);
  // In the bin, the email is as good as gone, until someone restores it.
  const inBin = (deletedAt: Date | null) =>
    db.updateTable('emails').set({ deletedAt }).where('id', '=', email).execute();
  await inBin(new Date());
  expect(await totalsOf(`/broadcasts/${json.id}`)).toBeNull();
  await inBin(null);
  // The screen shows it too.
  const shown = await (await admin(`/auth/api/broadcasts?email=${email}`)).json();
  expect(shown).toMatchObject([{ id: json.id, userName: 'Planner' }]);
});

test('plans, stops, pauses and continues, but not after bounces', async () => {
  const emailId = await makeEmail();
  const segments = [await segment([await person()])];
  const startAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const add = async (more = {}) =>
    (await planner('POST', '/broadcasts', { emailId, segments, ...more })).json;
  const planned = await add({ startAt });
  await run();
  expect(mails).toHaveLength(0);
  const change = (id: string, way: string) => planner('POST', `/broadcasts/${id}/${way}`);
  expect(await change(planned.id, 'stop')).toMatchObject({
    status: 200,
    json: { status: 'stopped' },
  });
  expect((await add({ startAt: '2020-01-01T00:00:00Z' })).code).toBe('moment-past');

  const { id } = await add();
  const set = (values: object) =>
    db.updateTable('broadcasts').set(values).where('id', '=', id).execute();
  await set({ status: 'sending', startedAt: new Date() });
  expect((await change(id, 'pause')).json.status).toBe('paused');
  expect((await change(id, 'continue')).json.status).toBe('sending');
  await set({ status: 'paused', problem: 'bounces' });
  expect(await change(id, 'continue')).toMatchObject({
    ...{ status: 409, json: { code: 'broadcast-reports' } },
  });
  expect((await change(crypto.randomUUID(), 'stop')).json.code).toBe('no-broadcast');
});

test('gives broadcasts in pages without skipping one', async () => {
  const emailId = await makeEmail();
  const values = Array.from({ length: 130 }, () => ({
    ...{ id: crypto.randomUUID(), emailId, name: 'Order', segments: '[]', again: false },
    ...{ without: '[]', way: 'background' as const, status: 'sent' as const, userName: 'Ada' },
  }));
  await db.insertInto('broadcasts').values(values).execute();
  const first = await planner('GET', `/broadcasts?emailId=${emailId}`);
  const second = await planner('GET', first.json.next);
  expect(second.json.next).toBeNull();
  const ids = [...first.json.data, ...second.json.data].map(({ id }) => id);
  expect(new Set(ids).size).toBe(130);
});

test('a planned broadcast waits for someone when the app lost its permission', async () => {
  const lost = await makeTestApp(at(), 'Lost', [
    ...['emails.view', 'emails.broadcast', 'segments.view', 'contacts.view'],
  ]);
  const wanted = { emailId: await makeEmail(), segments: [await segment([await person()])] };
  const { json } = await lost('POST', '/broadcasts', wanted);
  await sql`update apps set permissions = permissions - 'emails.broadcast' where name = 'Lost'`.execute(
    db,
  );
  await run();
  expect(mails).toHaveLength(0);
  expect((await planner('GET', `/broadcasts/${json.id}`)).json).toMatchObject({
    ...{ status: 'paused', problem: 'no-right' },
  });
});

test('an app of a user may do what both may do now, until they disconnect it', async () => {
  const permissions = {
    'emails.view': 'all',
    'emails.broadcast': 'all',
    'contacts.view': 'all',
  } as const;
  const { id } = await db
    .insertInto('apps')
    .values({ name: 'Phone', permissions, makerName: 'Ada', access: 'user' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await vocator.logInWithRole({ 'emails.view': 'all', 'contacts.view': 'own' });
  const user = await db
    .selectFrom('users')
    .select('id')
    .orderBy('createdAt', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();
  expect(await findApp(db, id, user.id)).toBeUndefined();
  const consent = { clientId: id, userId: user.id, scopes: '[]' };
  await db
    .insertInto('oauthConsents')
    .values(consent as never)
    .execute();
  const app = await findApp(db, id, user.id);
  expect(app?.permissions).toEqual(['emails.view', 'contacts.view']);
  expect(app?.user?.permissions).toEqual({ 'emails.view': 'all', 'contacts.view': 'own' });
  expect(await findApp(db, id, null)).toBeUndefined();
});

test('an email cannot use extra data that it does not name', async () => {
  const id = await makeEmail('service', order, false);
  const path = `/auth/api/emails/${id}`;
  const { revision } = await (await admin(path)).json();
  const to = crypto.randomUUID().replaceAll('-', '');
  const content = { format: 3, preview: [], ...order, data: [{ name: 'total', example: '1' }] };
  await admin(path, { method: 'PUT', json: { name: 'Order', content, from: [revision], to } });
  const { problems } = await (await admin(path)).json();
  expect(problems).toEqual([{ at: 'subject', problem: 'tag', detail: '{{data:order_number}}' }]);
});

test('in test mode, an app sees that it is on and why an email was held back', async () => {
  const email = await makeEmail();
  await setTestMode(admin, ['*.example.com']);
  expect((await shop('GET', '/app')).json).toMatchObject({ testMode: true });
  const held = (await send(email, await person())).json;
  expect(await whenDone(held.id)).toMatchObject({ status: 'held', problem: 'test-mode' });
  const sent = (await send(email, await person({ email: 'eva@news.example.com' }))).json;
  expect(await whenDone(sent.id)).toMatchObject({ status: 'sent' });
  expect(mails).toHaveLength(1);
  await setTestMode(admin, undefined);
  expect((await shop('GET', '/app')).json).toMatchObject({ testMode: false });
});
