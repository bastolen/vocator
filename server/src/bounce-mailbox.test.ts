import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { runBackground } from './background-commands.ts';
import { sure } from './sure.ts';
import { bounceMessage, startImapServer } from './testing-imap-server.ts';
import { startMailServer } from './testing-mail-server.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const login = { user: 'bounces@example.com', password: 'p@ss ?#/%25 é' };
let vocator: Awaited<ReturnType<typeof startVocator>>;
let imap: Awaited<ReturnType<typeof startImapServer>>;
let admin: Send;
let service: string;
const log = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];

beforeAll(async () => {
  for (const spy of log) {
    spy.mockImplementation(() => {});
  }
  vocator = await startVocator({ db, clickPatience: 10 });
  admin = await vocator.logInAsAdmin();
});
beforeEach(async () => {
  imap = await startImapServer(login);
  await db.deleteFrom('mailSenders').execute();
  await db.deleteFrom('mailServices').execute();
  await db.deleteFrom('bounceMailboxes').execute();
  await db.deleteFrom('settings').where('name', 'like', 'mail.%').execute();
  await db.deleteFrom('activity').execute();
  await db.deleteFrom('emailLimits' as never).execute();
  service = (await setUpServer()).id;
  return () => void imap.stop();
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

const ask = async (path: string, json?: unknown, method = 'POST', send = admin) => {
  const response = await send(`/auth/api/mail${path}`, { method, json });
  return { status: response.status, ...(await response.json()) };
};
async function setUpServer() {
  const { port } = await startMailServer();
  return ask('/services', {
    ...{ kind: 'smtp', sender: { name: 'News', address: 'news@example.com' } },
    typed: { url: `smtp://127.0.0.1:${port}` },
  });
}
const box = (change = {}) => ({
  ...{ host: '127.0.0.1', port: imap.port, security: 'starttls', ...login, ...change },
});
const save = (typed: unknown = box(), version = 0, address = 'bounces@example.com') =>
  ask(`/services/${service}/mailbox`, { address, typed, version }, 'PUT');
const read = async () => (await (await admin('/auth/api/mail')).json()).services[0].mailbox;

async function run() {
  const lines: string[] = [];
  const write = (line: string) => void lines.push(line);
  const good = await runBackground('bounce:read', {
    ...{ db, signal: new AbortController().signal, activityDays: 31 },
    ...{ log: { log: write, error: write } as never, openApp: async () => vocator.app as never },
  });
  return { good, lines };
}

let people = 0;
async function got() {
  const id = crypto.randomUUID();
  const email = `ada${++people}@example.com`;
  const { id: contactId } = await db
    .insertInto('contacts')
    .values({ firstName: 'Ada', email, fields: '{}' } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('sentEmails')
    .values({
      ...{ contactId, name: 'News', address: email, status: 'sent', endedAt: new Date() },
      ...{ code: crypto.randomUUID().replaceAll('-', ''), source: '{"type":"user"}' },
      serviceId: `${service}:${id}`,
    } as never)
    .execute();
  const cause = async () =>
    (
      await db
        .selectFrom('contacts')
        .select('unsubscribedCause')
        .where('id', '=', contactId)
        .executeTakeFirstOrThrow()
    ).unsubscribedCause;
  return { id, cause };
}

test('only saves a mailbox that it can read, and never shows the password', async () => {
  expect(await save(box({ password: 'wrong' }))).toMatchObject({ code: 'mailbox-login' });
  expect(await save(box({ port: 1 }))).toMatchObject({ code: 'mailbox-unreachable' });
  expect(await save(box({ user: '' }))).toMatchObject({ code: 'mailbox-user' });
  expect(await save(box(), 0, 'nobody')).toMatchObject({ code: 'bad-bounce-address' });
  expect((await read()).saved).toBeUndefined();

  expect(await save()).toEqual({ status: 200 });
  const now = await read();
  expect(now).toMatchObject({
    ...{ version: 1, inEnv: false, broken: false, checkedAt: null, problem: null },
    saved: { address: 'bounces@example.com', user: login.user, hasPassword: true },
  });
  const rows = await db.selectFrom('settings').selectAll().execute();
  const entries = await db.selectFrom('activity').selectAll().execute();
  expect(entries.at(-1)).toMatchObject({
    ...{ kind: 'mail.mailbox.changed', details: { address: 'bounces@example.com' } },
  });
  const everything = JSON.stringify([now, rows, entries, log.map(({ mock }) => mock.calls)]);
  for (const text of [login.password, encodeURIComponent(login.password)]) {
    expect(everything).not.toContain(text);
  }
  expect(await save()).toMatchObject({ code: 'changed-meanwhile' });
  // Another server never gets the saved password.
  const elsewhere = box({ host: 'localhost', password: '' });
  expect(await save(elsewhere, 1)).toMatchObject({ code: 'password-needed' });
  const viewer = await vocator.logInWithRole({ 'mail.view': 'all' });
  const path = `/services/${service}/mailbox`;
  expect((await ask(path, undefined, 'DELETE', viewer)).status).toBe(403);
});

test('reads what came back once, and changes nothing in the mailbox', async () => {
  await save();
  const [ada, tom, eva] = [await got(), await got(), await got()];
  imap.add('Subject: Hello\nContent-Type: text/plain\n\nA question of a person');
  imap.add(bounceMessage({ id: ada.id }));
  imap.add(bounceMessage({ id: tom.id, status: '4.2.2', said: '452 4.2.2 full' }));
  imap.add(bounceMessage({ id: crypto.randomUUID() }));
  expect(await run()).toEqual({
    ...{ good: true, lines: ['Emails that came back to bounces@example.com: 2.'] },
  });
  expect(await Promise.all([ada, tom, eva].map(({ cause }) => cause()))).toEqual([
    ...['bounce', null, null],
  ]);
  expect(await read()).toMatchObject({ problem: null, heardAt: expect.any(String) });
  // It did not even ask for the email of a person, and only opened the mailbox to read.
  const bodies = imap.got.filter((line) => line.includes('BODY.PEEK[]'));
  expect(bodies.map((line) => sure(line.match(/^UID FETCH (\d+)/))[1])).toEqual(['2', '3', '4']);
  expect(imap.got.join('\n')).not.toMatch(/SELECT|STORE|EXPUNGE|MOVE|COPY|BODY\[/);

  imap.got.length = 0;
  expect((await run()).lines).toEqual(['Emails that came back to bounces@example.com: 0.']);
  expect(imap.got.join('\n')).not.toContain('FETCH');
  imap.add(bounceMessage({ id: eva.id }));
  await run();
  expect(await eva.cause()).toBe('bounce');
});

test('goes on where it was after the connection was lost', async () => {
  await save();
  const ada = await got();
  imap.add(bounceMessage({ id: ada.id }));
  imap.box.hangsUp = true;
  expect((await run()).good).toBe(false);
  expect(await read()).toMatchObject({ problem: 'unreachable' });
  expect(await ada.cause()).toBeNull();
  imap.box.hangsUp = false;
  expect((await run()).good).toBe(true);
  expect(await ada.cause()).toBe('bounce');
});

test('starts again when the mail server numbers its emails again', async () => {
  await save();
  imap.add('Subject: One\n\nHello');
  imap.add('Subject: Two\n\nHello');
  await run();
  const ada = await got();
  imap.box.emails = [];
  imap.box.validity = 2;
  imap.add(bounceMessage({ id: ada.id }));
  await run();
  expect(await ada.cause()).toBe('bounce');
});

test('says when it cannot read the mailbox, and forgets it when someone removes it', async () => {
  expect((await run()).lines).toEqual([expect.stringContaining('no mailbox')]);
  await save();
  imap.stop();
  expect((await run()).good).toBe(false);
  expect(await read()).toMatchObject({ problem: 'unreachable', checkedAt: expect.any(String) });
  expect(await ask(`/services/${service}/mailbox`, undefined, 'DELETE')).toEqual({ status: 200 });
  expect(await read()).toMatchObject({ version: 0, checkedAt: null, problem: null });
  expect(await db.selectFrom('bounceMailboxes').selectAll().execute()).toEqual([]);
});
