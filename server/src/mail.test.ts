import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';

import { afterAll, expect, onTestFinished, test, vi } from 'vitest';

import { createMail, openMailSettings, type Failure } from './mail.ts';
import { createVault } from './secrets.ts';
import { createSettings, type Env } from './settings.ts';
import { sure } from './sure.ts';
import { startMailServer } from './testing-mail-server.ts';
import { createTestDatabase, testSecret } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

const mail = { to: 'ada@example.com', subject: 'Hello', html: '', text: 'secret', attachments: [] };
const openMail = (env: Env) =>
  createMail(openMailSettings(createSettings(db, createVault(testSecret), env), db), notInTest);
const notInTest = { list: async () => undefined };
const MAIL_FROM = 'vocator@example.com';

test('email only goes over an encrypted connection, except on this computer', async () => {
  const { got, port } = await startMailServer();
  // Also reaches this computer, but does not say so.
  const elsewhere = openMail({ SMTP_URL: `smtp://name:password@0.0.0.0:${port}`, MAIL_FROM });
  await expect(elsewhere.send(mail)).rejects.toThrow();
  expect(got.join()).not.toMatch(/secret|AUTH|MAIL FROM/);

  await openMail({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM }).send(mail);
  expect(got.join()).toContain('secret');
});

test('the address of the mail server cannot switch the encryption off', () => {
  const open = (SMTP_URL: string) => () => openMail({ SMTP_URL, MAIL_FROM });
  expect(open('smtps://mail.example.com?tls.rejectUnauthorized=false')).toThrow('question mark');
  // The rest of a password, so "name" would be the mail server.
  expect(open('smtp://name:12/34@mail.example.com')).toThrow('question mark');
  expect(open('smtp://name:12#34@mail.example.com')).toThrow('question mark');
  expect(open('http://mail.example.com')).toThrow('smtp://');
  // An error can end up in a log, so it does not repeat the password.
  expect(open('mail.example.com:password')).toThrow(/^SMTP_URL (?!.*password)/);
  expect(open('smtps://name:password@mail.example.com')).not.toThrow();
});

test('nothing in .env means no email, and a mail server there needs a sender', async () => {
  expect(await openMail({}).canSend()).toBe(false);
  // As Docker Compose passes them on.
  const empty = openMail({ SMTP_URL: '', MAIL_FROM: '' });
  expect(await empty.canSend()).toBe(false);
  await expect(empty.send(mail)).rejects.toThrow('no mail server');
  // A sender alone never stopped Vocator from starting.
  expect(await openMail({ MAIL_FROM }).canSend()).toBe(false);
  expect(() => openMail({ SMTP_URL: 'smtp://mail.example.com' })).toThrow('Set MAIL_FROM');
});

test('a sender is an address, or a name with one', async () => {
  const { got, port } = await startMailServer();
  const headerFor = async (MAIL_FROM: string) => {
    got.length = 0;
    await openMail({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM }).send(mail);
    return got.find((line) => line.startsWith('From:'));
  };
  expect(await headerFor('vocator@localhost')).toBe('From: vocator@localhost');
  expect(await headerFor('Vocator <v@example.com>')).toBe('From: Vocator <v@example.com>');
  expect(await headerFor('"Noord, \\"A\\"" <v@example.com>')).toBe(
    'From: "Noord, \\"A\\"" <v@example.com>',
  );
  for (const wrong of ['Vocator', 'a@b.com, c@d.com', 'Vo\ncator <v@example.com>', '<v@x> y']) {
    expect(() => openMail({ MAIL_FROM: wrong }), wrong).toThrow('MAIL_FROM has to be');
  }
});

const amazon = {
  SES_REGION: 'eu-central-1',
  SES_ACCESS_KEY_ID: 'AKIDEXAMPLE000000',
  SES_SECRET_ACCESS_KEY: 'a-secret-that-is-made-up',
};

test('.env has one service, with everything that belongs to it', () => {
  expect(() => openMail({ ...amazon, MAIL_FROM })).not.toThrow();
  expect(() => openMail(amazon)).toThrow('Set MAIL_FROM');
  const { SES_SECRET_ACCESS_KEY: _, ...without } = amazon;
  expect(() => openMail({ ...without, MAIL_FROM })).toThrow('Set SES_SECRET_ACCESS_KEY too');
  const both = { ...amazon, MAIL_FROM, SMTP_URL: 'smtps://name:password@mail.example.com' };
  expect(() => openMail(both)).toThrow('Set SMTP_URL or SES_REGION, not both');
  const three = { MAIL_FROM, MAILJET_API_KEY: 'a'.repeat(32), MAILJET_SECRET_KEY: 'b'.repeat(32) };
  expect(() => openMail(three)).not.toThrow();
  expect(() => openMail({ ...three, ...amazon })).toThrow('Set SES_REGION or MAILJET_API_KEY');
  // Without repeating what is there.
  const typo = { ...amazon, MAIL_FROM, SES_SECRET_ACCESS_KEY: 'made up' };
  expect(() => openMail(typo)).toThrow(/^SES_SECRET_ACCESS_KEY is not right\.$/);
});

test('knows whether it can try an email again', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const attempt = async (answers: Record<string, string>) => {
    const { port } = await startMailServer({ answers });
    return openMail({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM }).attempt(mail);
  };
  expect(await attempt({})).toEqual({ serviceId: expect.stringMatching(/^env:[\da-f-]{36}$/) });
  // The server says that it did not take it.
  expect(await attempt({ '.': '451 later' })).toMatchObject({ forNow: true, maybeSent: false });
  expect(await attempt({ '.': '550 never' })).toMatchObject({ forNow: false, maybeSent: false });
  expect(await attempt({ RCPT: '550 no' })).toEqual({
    ...{ problem: 'address', forNow: false, maybeSent: false },
  });
  // Only what is clearly about the mailbox says that the address is wrong.
  const bounceOf = async (RCPT: string) => ((await attempt({ RCPT })) as Failure).bounce;
  expect(await bounceOf('550 5.1.1 Nobody here')).toEqual({
    ...{ reason: 'no-mailbox', permanent: true, answer: '550 5.1.1 Nobody here' },
  });
  // So a campaign goes on for everyone else.
  expect(await attempt({ RCPT: '550 5.1.1 Nobody here' })).toMatchObject({ problem: 'recipient' });
  expect(await bounceOf('550 User unknown')).toMatchObject({ reason: 'no-mailbox' });
  expect(await bounceOf('550 5.1.2 No such domain')).toMatchObject({ reason: 'no-domain' });
  expect(await bounceOf('552 5.2.2 Full')).toMatchObject({ reason: 'full', permanent: false });
  for (const other of [
    '554 5.7.1 Relay access denied',
    '550 5.7.1 User unknown to us',
    '450 5.1.1',
  ]) {
    expect(await bounceOf(other), other).toBeUndefined();
  }
  const nobody = openMail({ SMTP_URL: 'smtp://127.0.0.1:1', MAIL_FROM });
  expect(await nobody.attempt(mail)).toEqual({
    ...{ problem: 'unreachable', forNow: true, maybeSent: false },
  });
  expect(await openMail({}).attempt(mail)).toMatchObject({ problem: 'no-service', forNow: true });
});

test('an email that the server got without an answer can have been sent', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.write('220 mail\r\n');
    let got = '';
    socket.on('data', (data) => {
      got += data;
      const [, message] = got.split(/^DATA\r\n/m);
      if (message === undefined) {
        return void socket.write('250 ok\r\n');
      }
      // The email can come in parts, and has no answer before its end.
      if (!message) {
        socket.write('354 go\r\n');
      } else if (message.endsWith('\r\n.\r\n')) {
        socket.destroy();
      }
    });
  }).listen(0, '127.0.0.1');
  onTestFinished(() => void server.close());
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const failure = await openMail({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM }).attempt(mail);
  expect(failure).toMatchObject({ maybeSent: true });
});

test('an email comes back to the mailbox for bounces, with an id to find it by', async () => {
  const { got, port } = await startMailServer();
  const mailbox = {
    MAIL_BOUNCE_ADDRESS: 'bounces@example.com',
    MAIL_BOUNCE_MAILBOX: 'imaps://bounces:secret@imap.example.com',
  };
  const env = { SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM, ...mailbox };
  const { serviceId } = (await openMail(env).attempt(mail)) as { serviceId: string };
  const sent = got.join('\n');
  expect(sent).toContain('MAIL FROM:<bounces@example.com>');
  expect(sent).toContain('From: vocator@example.com');
  const [, id] = sure(sent.match(/X-Vocator-ID: (\S+)/i));
  expect(sent).toContain(`Message-ID: <${id}@example.com>`);
  expect(serviceId).toBe(`env:${id}`);

  expect(() => openMail({ ...mailbox, ...amazon, MAIL_FROM })).toThrow('only work together');
  const half = { ...env, MAIL_BOUNCE_ADDRESS: '' };
  expect(() => openMail(half)).toThrow('Set MAIL_BOUNCE_ADDRESS too');
  const wrong = { ...env, MAIL_BOUNCE_MAILBOX: 'pop3://bounces:secret@example.com' };
  expect(() => openMail(wrong)).toThrow('imap:// or imaps://');
});

test('an email comes from its own sender, or else from the default for its kind', async () => {
  const { got, port } = await startMailServer();
  const env = { SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM };
  const settings = openMailSettings(createSettings(db, createVault(testSecret), env), db);
  const mails = createMail(settings, notInTest);
  const add = async (address: string) => {
    const [row] = await db
      .insertInto('mailSenders')
      .values({ name: '', address, service: null })
      .returning('id')
      .execute();
    return sure(row).id;
  };
  const [news, shop] = [await add('news@example.com'), await add('shop@example.com')];
  const fromOf = async (choice: object) => {
    got.length = 0;
    await mails.attempt({ ...mail, ...choice });
    return got.find((line) => line.startsWith('From:'));
  };
  expect(await fromOf({ kind: 'marketing' })).toBe(`From: ${MAIL_FROM}`);
  await db
    .transaction()
    .execute((transaction) =>
      settings.defaults.save(transaction, { marketing: news, service: 'env' }, 0),
    );
  expect(await fromOf({ kind: 'marketing' })).toBe('From: news@example.com');
  expect(await fromOf({ kind: 'service' })).toBe(`From: ${MAIL_FROM}`);
  expect(await fromOf({})).toBe(`From: ${MAIL_FROM}`);
  expect(await fromOf({ kind: 'service', sender: shop })).toBe('From: shop@example.com');
  await db.deleteFrom('mailSenders').where('id', '=', shop).execute();
  expect(await fromOf({ kind: 'marketing', sender: shop })).toBe('From: news@example.com');
});
