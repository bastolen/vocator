import { execFileSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeEach, expect, test, vi } from 'vitest';

import { ses } from './ses.ts';
import { sure } from './sure.ts';

const folder = mkdtempSync(join(tmpdir(), 'vocator-sns-'));
const [keyFile, certificateFile] = [join(folder, 'key.pem'), join(folder, 'certificate.pem')];
execFileSync(
  'openssl',
  [
    ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=sns.test'],
    ...['-keyout', keyFile, '-out', certificateFile],
  ],
  { stdio: 'ignore' },
);
const key = readFileSync(keyFile, 'utf8');
const certificate = readFileSync(certificateFile, 'utf8');
afterAll(() => rmSync(folder, { recursive: true }));

const region = 'eu-central-1';
const host = `https://sns.${region}.amazonaws.com`;
const asked: string[] = [];

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal('fetch', async (address: URL) => {
    asked.push(String(address));
    return new Response(String(address).endsWith('.pem') ? certificate : '<ok/>');
  });
});

/** A message as Amazon sends it, with a signature that is right for what is in it. */
function signed(change: Record<string, string> = {}, version = '1') {
  const message: Record<string, string> = {
    ...{ Type: 'Notification', MessageId: '1', TopicArn: `arn:aws:sns:${region}:123:mail` },
    ...{ Message: '{}', Timestamp: new Date().toISOString(), SignatureVersion: version },
    ...{ SigningCertURL: `${host}/SimpleNotificationService-1.pem`, ...change },
  };
  const names = [
    ...['Message', 'MessageId', 'SubscribeURL', 'Subject', 'Timestamp', 'Token', 'TopicArn'],
    'Type',
  ];
  const text = names
    .filter((name) => message[name] !== undefined)
    .map((name) => `${name}\n${message[name]}\n`)
    .join('');
  const way = version === '1' ? 'RSA-SHA1' : 'RSA-SHA256';
  return { ...message, Signature: createSign(way).update(text).sign(key, 'base64') };
}

const values = { region, keyId: '', secret: '' };
const read = (message: object) =>
  sure(ses.reports).read(values, { headers: {}, body: JSON.stringify(message) });
const about = (report: object) =>
  read(signed({ Message: JSON.stringify({ mail: { messageId: 'one' }, ...report }) }));

test.each(['1', '2'])('reads a report with signature version %s', async (version) => {
  const Message = JSON.stringify({
    ...{ notificationType: 'Delivery', mail: { messageId: 'one' } },
    delivery: { timestamp: '2027-01-02T03:04:05.000Z' },
  });
  expect(await read(signed({ Message, Subject: 'Amazon' }, version))).toEqual([
    { id: 'one', kind: 'arrived', at: new Date('2027-01-02T03:04:05.000Z') },
  ]);
});

test('refuses what Amazon did not send', async () => {
  const message = signed();
  await expect(read({ ...message, Message: '{"a":1}' })).rejects.toThrow('signature');
  const old = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
  await expect(read(signed({ Timestamp: old }))).rejects.toThrow('too old');
  const TopicArn = 'arn:aws:sns:us-east-1:123:mail';
  await expect(read(signed({ TopicArn }))).rejects.toThrow('another region');
  asked.length = 0;
  for (const SigningCertURL of [
    'https://example.com/a.pem',
    'https://sns.eu-central-1.amazonaws.com.example.com/a.pem',
    'http://sns.eu-central-1.amazonaws.com/a.pem',
    'https://sns.eu-central-1.amazonaws.com:8443/a.pem',
    'https://someone@sns.eu-central-1.amazonaws.com/a.pem',
  ]) {
    await expect(read(signed({ SigningCertURL })), SigningCertURL).rejects.toThrow('not of Amazon');
  }
  expect(asked).toEqual([]);
});

test('says yes when Amazon asks whether the address is right', async () => {
  const more = { Type: 'SubscriptionConfirmation', Token: 'token' };
  const SubscribeURL = `${host}/?Action=ConfirmSubscription&Token=token`;
  expect(await read(signed({ ...more, SubscribeURL }))).toEqual([]);
  expect(asked).toContain(SubscribeURL);
  asked.length = 0;
  const other = signed({ ...more, SubscribeURL: 'http://127.0.0.1/' });
  await expect(read(other)).rejects.toThrow('not of Amazon');
  expect(asked).not.toContain('http://127.0.0.1/');
});

const bounce = (bounceType: string, bounceSubType: string) => ({
  notificationType: 'Bounce',
  bounce: { bounceType, bounceSubType, bouncedRecipients: [{ diagnosticCode: 'smtp; 550' }] },
});

test.each([
  [bounce('Permanent', 'NoEmail'), 'no-mailbox', true],
  [bounce('Permanent', 'General'), 'refused', true],
  [bounce('Permanent', 'OnAccountSuppressionList'), 'suppressed', true],
  [bounce('Transient', 'MailboxFull'), 'full', false],
  [bounce('Transient', 'ContentRejected'), 'content', false],
  [bounce('Undetermined', 'Undetermined'), 'unknown', false],
])('says why %j', async (report, reason, permanent) => {
  expect(await about(report)).toEqual([
    { id: 'one', at: undefined, kind: 'bounced', reason, permanent, answer: 'smtp; 550' },
  ]);
});

test('knows what is no bounce and no spam', async () => {
  expect(await about(bounce('Transient', 'AutoReply'))).toEqual([]);
  const complaint = (complaint: object) => about({ eventType: 'Complaint', complaint });
  expect(await complaint({ complaintFeedbackType: 'abuse' })).toMatchObject([{ kind: 'spam' }]);
  expect(await complaint({})).toMatchObject([{ kind: 'spam' }]);
  expect(await complaint({ complaintFeedbackType: 'not-spam' })).toEqual([]);
  expect(await complaint({ complaintSubType: 'OnAccountSuppressionList' })).toMatchObject([
    { kind: 'bounced', reason: 'suppressed' },
  ]);
  expect(await about({ eventType: 'Click' })).toEqual([]);
});

test('reads who opened an email, but not when Amazon thinks that it was a program', async () => {
  const open = {
    timestamp: '2027-01-02T03:04:05.000Z',
    userAgent: 'Safari',
    ipAddress: '192.0.2.1',
  };
  const report = (more = {}, tags = {}) =>
    about({ eventType: 'Open', open: { ...open, ...more }, mail: { messageId: 'one', tags } });
  const at = new Date(open.timestamp);
  const opened = { id: 'one', kind: 'opened', at, userAgent: 'Safari' };
  expect(await report()).toEqual([{ ...opened, code: undefined }]);
  expect(await report({ isBotEvent: 'Unlikely' }, { 'vocator-open': ['code'] })).toEqual([
    { ...opened, code: 'code' },
  ]);
  expect(await report({ isBotEvent: 'Likely' })).toEqual([]);
});

test('asks for another try when the certificate of Amazon cannot be read now', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
  const SigningCertURL = `${host}/SimpleNotificationService-other.pem`;
  await expect(read(signed({ SigningCertURL }))).rejects.toMatchObject({ problem: 'offline' });
});
