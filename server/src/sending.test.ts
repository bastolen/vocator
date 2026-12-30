import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { runBackground } from './background-commands.ts';
import type { Content } from './email-content.ts';
import type { Failure, SendMail } from './mail.ts';
import { readPerson } from './merge-values.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
/** What goes wrong with every email, until a test empties it. */
let failure: Partial<Failure> | undefined;
let whileSending = async () => {};
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** May send, and may not see sensitive fields. */
let writer: Send;

beforeAll(async () => {
  vocator = await startVocator({
    db,
    async sendMail(mail) {
      await whileSending();
      if (failure) {
        throw Object.assign(new Error('No mail today'), failure);
      }
      mails.push(mail);
    },
  });
  admin = await vocator.logInAsAdmin();
  writer = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'emails.view': 'all', 'emails.send': 'all' },
  });
  const field = { name: 'diet', title: 'Diet', type: 'text', sensitive: true };
  const response = await admin('/auth/api/contact-fields', { json: field });
  expect(response.status, await response.text()).toBe(201);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(() => {
  mails.length = 0;
  failure = undefined;
  whileSending = async () => {};
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const viewOnline = '{{email:view_online_link}}';

const content = (words: string): Content => ({
  format: 3,
  subject: [
    { type: 'text', text: `${words} for ` },
    { type: 'field', field: 'contact:first_name', fallback: 'you' },
  ],
  preview: [],
  replyTo: 'answers@example.com',
  blocks: [
    {
      ...{ id: 'text', type: 'text' },
      lines: [
        {
          text: [
            { type: 'text', text: `${words}. You eat ` },
            { type: 'field', field: 'contact:diet', fallback: 'everything' },
          ],
        },
      ],
    },
    { id: 'button', type: 'button', text: [{ type: 'text', text: 'Online' }], link: viewOnline },
  ],
});

/** Saves and publishes. Gives the ID. */
async function publish(words: string, old?: string) {
  const emails = '/auth/api/emails';
  const id: string = old ?? (await (await admin(emails, { json: { name: 'Welcome' } })).json()).id;
  const { revision } = await (await admin(`${emails}/${id}`)).json();
  const to = crypto.randomUUID().replaceAll('-', '');
  const json = { name: 'Welcome', content: content(words), from: [revision], to };
  expect((await admin(`${emails}/${id}`, { method: 'PUT', json })).status).toBe(200);
  const response = await admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } });
  expect(response.ok, await response.text()).toBe(true);
  return id;
}

let people = 0;
async function person(more = {}) {
  const { id } = await db
    .insertInto('contacts')
    .values({
      ...{ firstName: 'Ada', email: `ada${++people}@example.com` },
      fields: JSON.stringify({ diet: 'no nuts' }),
      ...more,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

const newOnce = () => crypto.randomUUID().replaceAll('-', '');
async function send(contact: string, email: string, from = writer, once = newOnce()) {
  const response = await from(`/auth/api/contacts/${contact}/emails`, { json: { email, once } });
  return { http: response.status, ...(await response.json()) };
}

const events = async (contact: string) =>
  (await (await admin(`/auth/api/contacts/${contact}/events?only=emails`)).json()).events;
const row = (id: string) =>
  db.selectFrom('sentEmails').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

/** The command. What waits has to go now, unless `early` is off. */
async function run({ early = true } = {}) {
  if (early) {
    await db
      .updateTable('sentEmails')
      .set({ tryAt: sql`now()` })
      .execute();
  }
  const log: string[] = [];
  const write = (line: string) => void log.push(line);
  const good = await runBackground('email:send', {
    ...{ db, signal: new AbortController().signal, activityDays: 31 },
    log: { log: write, error: write },
    openApp: async () => vocator.app,
  });
  return { good, log };
}

test('one person gets the newest version, with their own details', async () => {
  const [email, contact] = [await publish('One'), await person()];
  await publish('Two', email);
  const sent = await send(contact, email);
  expect(sent).toMatchObject({ http: 201, status: 'sent', problem: null });
  const { code, address } = await row(sent.id);
  expect(mails).toHaveLength(1);
  const [mail] = mails;
  expect(mail).toMatchObject({
    ...{ to: address, subject: 'Two for Ada', replyTo: 'answers@example.com' },
  });
  // The contact gets the real value, whoever sends it.
  expect(sure(mail).html).toContain('You eat no nuts');
  expect(sure(mail).html).toContain(`href="${vocator.publicUrl}/v/${code}"`);
  expect(sure(mail).text).toContain(`${vocator.publicUrl}/v/${code}`);

  const [event, ...more] = await events(contact);
  expect(more).toEqual([]);
  expect(event).toMatchObject({
    ...{ kind: 'email.sent', userName: 'Someone' },
    details: { email: { id: email, name: 'Welcome', version: 2, sent: sent.id } },
  });
  // The log stays when a contact is deleted, so it does not say who got it.
  const logged = await db
    .selectFrom('activity')
    .selectAll()
    .where('kind', '=', 'email.sent')
    .execute();
  expect(logged).toHaveLength(1);
  expect(JSON.stringify(logged)).not.toMatch(new RegExp(`${address}|${contact}`));
});

test('sending twice with the same key sends one email', async () => {
  const [email, contact, once] = [await publish('Hi'), await person(), newOnce()];
  const [one, two] = await Promise.all([
    send(contact, email, writer, once),
    send(contact, email, writer, once),
  ]);
  expect(two.id).toBe(one.id);
  expect(await send(contact, email, writer, once)).toMatchObject({ id: one.id, status: 'sent' });
  expect(mails).toHaveLength(1);
  await send(contact, email);
  expect(mails).toHaveLength(2);
});

test('only who may send can, and only to contacts that they may see', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  const reader = await vocator.logInWithRole({ 'contacts.view': 'all', 'emails.view': 'all' });
  expect((await send(contact, email, reader)).http).toBe(403);
  const own = await vocator.logInWithRole({
    ...{ 'contacts.view': 'own', 'emails.view': 'all', 'emails.send': 'all' },
  });
  expect(await send(contact, email, own)).toMatchObject({ http: 404 });
  expect(await send(await person({ email: null }), email)).toMatchObject({
    ...{ http: 400, code: 'contact-no-email' },
  });
  const { id } = await (await admin('/auth/api/emails', { json: { name: 'Draft' } })).json();
  expect(await send(contact, id)).toMatchObject({ http: 409, code: 'not-published' });
  expect(mails).toEqual([]);
});

test('what does not work now is tried again, with longer pauses, for a day', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  failure = { problem: 'limit', forNow: true };
  const { id, status, problem } = await send(contact, email);
  expect([status, problem]).toEqual(['waiting', 'limit']);
  const wait = async () => {
    const { tryAt } = await row(id);
    return Math.round((tryAt.getTime() - Date.now()) / 60_000);
  };
  expect(await wait()).toBe(1);
  // Too early, so the command leaves it.
  expect(await run({ early: false })).toEqual({ good: true, log: ['No emails were waiting.'] });
  const pauses = [];
  for (let n = 0; n < 3; n++) {
    expect((await run()).log).toEqual(['Sent 0 of 1 emails.', 'Not sent, limit: 1.']);
    pauses.push(await wait());
  }
  expect(pauses).toEqual([5, 15, 30]);
  // One line in the timeline, not one for every try.
  expect(await events(contact)).toMatchObject([
    { kind: 'email.waiting', details: { problem: 'limit' } },
  ]);

  failure = undefined;
  expect(await run()).toEqual({ good: true, log: ['Sent 1 of 1 emails.'] });
  expect(mails).toHaveLength(1);
  expect((await events(contact)).map(({ kind }: { kind: string }) => kind)).toEqual(['email.sent']);

  failure = { problem: 'limit', forNow: true };
  const late = await send(contact, email);
  const old = sql<Date>`now() - interval '24 hours'`;
  await db.updateTable('sentEmails').set({ createdAt: old }).where('id', '=', late.id).execute();
  await run();
  expect(await row(late.id)).toMatchObject({ status: 'failed', problem: 'limit', filled: {} });
});

test('what someone has to change first makes the command fail', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  failure = { problem: 'limit', forNow: true };
  await send(contact, email);
  failure = { problem: 'key', forNow: false };
  expect((await run()).good).toBe(false);
  expect(await events(contact)).toMatchObject([
    { kind: 'email.failed', details: { problem: 'key' } },
  ]);
});

test('nobody gets an email twice when it is not clear whether it went out', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  failure = { problem: 'timeout', forNow: true, maybeSent: true };
  const { id, status } = await send(contact, email);
  expect(status).toBe('unclear');
  failure = undefined;
  await run();
  expect(mails).toEqual([]);
  expect(await events(contact)).toMatchObject([{ kind: 'email.unclear' }]);

  // A server that stopped in the middle.
  const started = sql<Date>`now() - interval '6 minutes'`;
  await db
    .updateTable('sentEmails')
    .set({ status: 'sending', startedAt: started })
    .where('id', '=', id)
    .execute();
  expect((await run()).log).toEqual([
    ...['Not clear whether they were sent: 1.', 'No emails were waiting.'],
  ]);
  expect((await row(id)).status).toBe('unclear');
  expect(mails).toEqual([]);
});

test('two servers never send the same email', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  failure = { problem: 'limit', forNow: true };
  await send(contact, email);
  failure = undefined;
  await db
    .updateTable('sentEmails')
    .set({ tryAt: sql`now()` })
    .execute();
  whileSending = () => new Promise((resolve) => setTimeout(resolve, 50));
  const quiet = { log() {}, error() {} };
  const { signal } = new AbortController();
  await Promise.all([1, 2, 3].map(() => vocator.app.broadcasts.run(signal, quiet)));
  expect(mails).toHaveLength(1);
});

test('a colleague does not see sensitive fields in an email, not even in the address', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  const { id } = await send(contact, email);
  const { code } = await row(id);
  const path = `/auth/api/contacts/${contact}/emails/${id}`;
  const [hiding, open] = [await writer(path), await admin(path)];
  expect(await hiding.json()).toMatchObject({ subject: 'Hi for Ada', version: 1, hides: true });
  expect(await open.json()).toMatchObject({ hides: false });
  const page = await writer(`${path}/html`);
  expect(page.headers.get('content-security-policy')).toContain('sandbox');
  const html = await page.text();
  expect(html).toContain('You eat ••••');
  expect(html).not.toMatch(new RegExp(`no nuts|${code}`));
  const whole = await (await admin(`${path}/html`)).text();
  expect(whole).toContain('You eat no nuts');
  expect(whole).not.toContain(code);

  // The preview for a contact does the same.
  const preview = `/auth/api/emails/${email}/preview?version=newest&contact=${contact}`;
  expect(await (await writer(preview)).text()).toContain('You eat ••••');
  expect(await (await admin(preview)).text()).toContain('You eat no nuts');
  const inbox = `/auth/api/emails/${email}/inbox?version=newest&contact=${contact}`;
  expect(await (await writer(inbox)).json()).toMatchObject({ subject: 'Hi for Ada', hides: true });

  // Of an empty field it does not say that it is empty.
  const nobody = await person({ fields: '{}' });
  const empty = `/auth/api/emails/${email}/preview?contact=${nobody}`;
  expect(await (await writer(empty)).text()).toContain('You eat ••••');
  const other = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect((await other(preview)).status).toBe(404);
  expect((await other(path)).status).toBe(404);
  const contactsOnly = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await contactsOnly(path)).status).toBe(403);
});

test('someone can read their email in the browser, without logging in', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  const { id } = await send(contact, email);
  const { code } = await row(id);
  const page = await vocator.visitor(`/v/${code}`);
  expect(page.status).toBe(200);
  expect(Object.fromEntries(page.headers)).toMatchObject({
    ...{ 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer' },
    'cache-control': 'private, no-store',
  });
  const policy = page.headers.get('content-security-policy');
  expect(policy).toContain("default-src 'none'");
  expect(policy).toMatch(/sandbox (?!.*allow-(scripts|same-origin))/);
  // Without what counts opens: the picture, and the code in links.
  const html = sure(sure(mails[0]).html)
    .replace(/<img [^>]*\.gif[^>]*>/, '')
    .replace(/\?o(=|&#61;)[\w-]+/g, '');
  expect(await page.text()).toBe(html);

  // It stays as it was, also after a new version and other details.
  await publish('Later', email);
  await db.updateTable('contacts').set({ firstName: 'Eva' }).where('id', '=', contact).execute();
  expect(await (await vocator.visitor(`/v/${code}`)).text()).toBe(html);

  expect((await vocator.visitor('/v/example')).status).toBe(200);
  for (const wrong of ['x', code.slice(1), `${code.slice(0, -1)}!`, 'a'.repeat(32)]) {
    const gone = await vocator.visitor(`/v/${wrong}`, { headers: { 'Accept-Language': 'nl' } });
    expect(gone.status).toBe(404);
    expect(await gone.text()).toContain('Deze e-mail is er niet');
  }
});

test('an email that was sent stays after someone deletes the email, not after the contact', async () => {
  const [email, contact] = [await publish('Hi'), await person()];
  const { id } = await send(contact, email);
  const { code } = await row(id);
  expect((await admin(`/auth/api/emails/${email}`, { method: 'DELETE' })).ok).toBe(true);
  expect((await vocator.visitor(`/v/${code}`)).status).toBe(200);
  expect((await events(contact))[0].details.email).toMatchObject({ name: 'Welcome', sent: id });
  await db.deleteFrom('contacts').where('id', '=', contact).execute();
  expect((await vocator.visitor(`/v/${code}`)).status).toBe(404);
  expect(await db.selectFrom('sentEmails').where('id', '=', id).execute()).toEqual([]);
});

test('an email that waits stops when the email or the address is gone', async () => {
  const [email, one, two] = [await publish('Hi'), await person(), await person()];
  failure = { problem: 'offline', forNow: true };
  await send(one, email);
  const { id } = await send(two, email);
  failure = undefined;
  await db.updateTable('contacts').set({ email: null }).where('id', '=', one).execute();
  await run();
  expect(await events(one)).toMatchObject([
    { kind: 'email.failed', details: { problem: 'no-address' } },
  ]);
  expect((await row(id)).status).toBe('sent');

  failure = { problem: 'offline', forNow: true };
  await send(two, email);
  failure = undefined;
  await admin(`/auth/api/emails/${email}`, { method: 'DELETE' });
  await run();
  expect((await events(two))[0]).toMatchObject({
    ...{ kind: 'email.failed', details: { problem: 'no-email' } },
  });
});

test('merging contacts keeps what both got, and what waits goes to the one that stays', async () => {
  const [email, stays, goes] = [await publish('Hi'), await person(), await person()];
  const sent = await send(goes, email);
  failure = { problem: 'offline', forNow: true };
  const waits = await send(goes, email);
  failure = undefined;
  const seen = await db
    .selectFrom('contacts')
    .select(['id', 'changedAt'])
    .where('id', 'in', [stays, goes])
    .execute();
  const response = await admin('/auth/api/contacts/merge', {
    json: { contacts: seen, main: { email: stays }, fields: {} },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const { id } = await response.json();
  expect((await row(sent.id)).contactId).toBe(id);
  await run();
  const { email: address } = await db
    .selectFrom('contacts')
    .select('email')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  expect(await row(waits.id)).toMatchObject({ contactId: id, status: 'sent', address });
  const kinds = (await events(id)).map(({ kind }: { kind: string }) => kind);
  expect(kinds).toEqual(['email.sent', 'email.sent']);
});

test('dates and choices are in the language of the contact', async () => {
  const field = { name: 'born', title: 'Born', type: 'date' };
  expect((await admin('/auth/api/contact-fields', { json: field })).status).toBe(201);
  const tools = { values: new Map(), timeZone: async () => 'Europe/Amsterdam' };
  const read = async (language?: string) => {
    const id = await person({ fields: JSON.stringify({ born: '1990-05-17', language }) });
    return (await readPerson(db, id, ['contact:born'], tools))['contact:born'];
  };
  expect(await read()).toBe('17 May 1990');
  expect(await read('nl')).toBe('17 mei 1990');
  expect(await read('not a language')).toBe('17 May 1990');
});

const linkIn = (html: string) => html.match(/\/unsubscribe\/[\w-]{32}/)?.[0] ?? '';
const page = async (path: string, form?: Record<string, string>) => {
  const response = await fetch(vocator.publicUrl + path, {
    ...(form && { method: 'POST', body: new URLSearchParams(form) }),
  });
  return { status: response.status, headers: response.headers, html: await response.text() };
};
const stateOf = (id: string) =>
  db
    .selectFrom('contacts')
    .select(['unsubscribedAt', 'unsubscribedReason', 'blockedAt', 'blockedReason'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();

test('marketing always has a way to unsubscribe, and opening the page changes nothing', async () => {
  const contact = await person();
  const email = await publish('News');
  const value = 'Seen <enough>? {{email:unsubscribe_link|Leave & go}}, bye.';
  const json = { unsubscribeLine: { value, version: 0 } };
  expect((await admin('/auth/api/general', { method: 'PUT', json })).status).toBe(200);
  expect(await send(contact, email)).toMatchObject({ http: 201, status: 'sent' });
  const [{ html, text, headers }] = mails as [(typeof mails)[number]];
  const link = linkIn(html);
  expect(html).toContain('Seen &#60;enough&#62;? <a');
  expect(html).toContain('>Leave &#38; go</a>, bye.</td></tr></table></div>');
  expect(text).toContain('Seen <enough>? Leave & go, bye.\n');
  expect(html.indexOf(link)).toBeLessThan(html.indexOf('</body>'));
  expect(text).toContain(link);
  expect(sure(headers)['List-Unsubscribe']).toMatch(new RegExp(`^<https?://.*${link}>$`));

  expect((await page(link)).html).toContain('<button');
  expect((await stateOf(contact)).unsubscribedAt).toBe(null);
  // As the button of an inbox does it.
  expect((await page(link, { 'List-Unsubscribe': 'One-Click' })).status).toBe(200);
  expect((await stateOf(contact)).unsubscribedAt).toBeInstanceOf(Date);
  await page(link, { do: 'unsubscribe' });
  await page(link, { do: 'reason', reason: ' Too <many> ' });
  expect((await stateOf(contact)).unsubscribedReason).toBe('Too <many>');

  mails.length = 0;
  expect(await send(contact, email)).toMatchObject({ status: 'held', problem: 'unsubscribed' });
  expect(mails).toEqual([]);
  await page(link, { do: 'undo' });
  expect(await stateOf(contact)).toMatchObject({ unsubscribedAt: null, unsubscribedReason: null });
  expect(await send(contact, email)).toMatchObject({ status: 'sent' });
  expect((await page(`/unsubscribe/${'x'.repeat(32)}`, {})).status).toBe(404);

  const { rows } = await sql<{ kind: string; details: Json }>`
    select kind, details from contact_events
    where contact_id = ${contact} and kind like 'contact.%subscribed' order by at`.execute(db);
  expect(rows).toEqual([
    {
      kind: 'contact.unsubscribed',
      details: { why: 'Too <many>', email: expect.objectContaining({ id: email, version: 1 }) },
    },
    { kind: 'contact.subscribed', details: { email: expect.objectContaining({ id: email }) } },
  ]);
});

test('service emails reach who unsubscribed, and nothing reaches who is blocked', async () => {
  const contact = await person();
  const made = await admin('/auth/api/emails', { json: { name: 'Welcome', kind: 'service' } });
  const email = await publish('Order', (await made.json()).id);
  const set = async (way: string, reason?: string) =>
    (await admin(`/auth/api/contacts/${contact}/contactable`, { json: { way, reason } })).status;
  expect(await set('unsubscribed')).toBe(200);
  expect(await send(contact, email)).toMatchObject({ status: 'sent' });
  expect(sure(mails[0]).html).not.toContain('/unsubscribe/');
  expect(sure(mails[0]).headers).toBe(undefined);
  expect(await set('subscribed')).toBe(400);
  expect(await set('subscribed', 'Asked by phone')).toBe(200);

  expect(await set('blocked', 'Asked for it')).toBe(200);
  expect(await stateOf(contact)).toMatchObject({ blockedReason: 'Asked for it' });
  expect(await send(contact, email)).toMatchObject({ status: 'held', problem: 'blocked' });
  expect(await set('unblocked')).toBe(200);
  expect(await send(contact, email)).toMatchObject({ status: 'sent' });
  const refused = await writer(`/auth/api/contacts/${contact}/contactable`, {
    json: { way: 'blocked' },
  });
  expect(refused.status).toBe(403);
});

test('an address that the mail server refuses right away gets nothing any more', async () => {
  const [email, contact] = [await publish('One'), await person()];
  const answer = '550 5.1.1 Nobody here';
  failure = { problem: 'recipient', bounce: { reason: 'no-mailbox', permanent: true, answer } };
  expect(await send(contact, email)).toMatchObject({ status: 'failed', problem: 'recipient' });
  const { bouncedReason, unsubscribedCause } = await db
    .selectFrom('contacts')
    .select(['bouncedReason', 'unsubscribedCause'])
    .where('id', '=', contact)
    .executeTakeFirstOrThrow();
  expect([bouncedReason, unsubscribedCause]).toEqual(['no-mailbox', 'bounce']);
  failure = undefined;
  expect(await send(contact, email)).toMatchObject({ status: 'held', problem: 'bounced' });
  expect(mails).toHaveLength(0);
});
