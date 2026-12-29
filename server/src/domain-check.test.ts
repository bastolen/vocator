import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { runBackground } from './background-commands.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { startProvider } from './testing-provider.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const dns: Record<string, string[]> = {};
const open: { stop: () => void }[] = [];

async function start(env: Record<string, string>) {
  const vocator = await startVocator({
    ...{ db, dns },
    env: { MAIL_FROM: 'Atelier <news@mail.a.example>', ...env },
  });
  open.push(vocator);
  return { vocator, admin: await vocator.logInAsAdmin() };
}
const ses = {
  ...{ SES_REGION: 'eu-west-1', SES_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE' },
  SES_SECRET_ACCESS_KEY: 'a'.repeat(40),
};
const mailjet = { MAILJET_API_KEY: 'a1'.repeat(16), MAILJET_SECRET_KEY: 'b2'.repeat(16) };

let smtp: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  smtp = await start({ SMTP_URL: 'smtp://mail.a.example' });
});
beforeEach(async () => {
  for (const name of Object.keys(dns)) {
    delete dns[name];
  }
  await db.deleteFrom('domainChecks').execute();
});
afterAll(async () => {
  for (const vocator of open) {
    vocator.stop();
  }
  await drop();
});

/** Without the emails about signing in. */
const pathsOf = (got: { url: string }[]) =>
  got.map(({ url }) => new URL(url).pathname).filter((path) => /identities|dns/.test(path));

const place = '/auth/api/mail/domain';
const look = async (send: Send, sender = 'env') =>
  (await (await send(`${place}?sender=${sender}`)).json()).check;
const partsOf = ({ parts }: { parts: { part: string }[] }) =>
  Object.fromEntries(parts.map(({ part, ...rest }) => [part, rest])) as Record<string, Json>;

test('with SMTP, Vocator looks in the DNS and asks for the name of the DKIM record', async () => {
  const { admin, vocator } = smtp;
  const check = await look(admin);
  expect(check).toMatchObject({ domain: 'mail.a.example', dkimName: { name: '', inEnv: false } });
  expect(partsOf(check)).toMatchObject({
    spf: { state: 'wrong', why: 'missing' },
    dkim: { state: 'unknown', why: 'no-name' },
    dmarc: { state: 'wrong', why: 'missing' },
  });
  dns['mail.a.example'] = ['v=spf1 mx ~all'];
  dns['s1._domainkey.mail.a.example'] = [`v=DKIM1; p=${'A'.repeat(400)}`];
  // It keeps the result for a while.
  expect(partsOf(await look(admin)).spf.state).toBe('wrong');
  const change = (name: string, was: string) =>
    admin(`${place}/dkim`, { method: 'PUT', json: { sender: 'env', name, was } });
  expect((await change('not a name', '')).status).toBe(400);
  expect((await change('s1', '')).status).toBe(200);
  expect((await change('s2', '')).status).toBe(409);
  expect(partsOf(await look(admin))).toMatchObject({
    spf: { state: 'good' },
    dkim: { state: 'good', name: 's1._domainkey.mail.a.example' },
  });
  expect((await change('S1._domainkey.a.example.', 's1')).status).toBe(200);
  expect(partsOf(await look(admin)).dkim).toMatchObject({ name: 's1._domainkey.a.example' });

  const viewer = await vocator.logInWithRole({ 'mail.view': 'all' });
  expect((await viewer(`${place}?sender=env`)).status).toBe(200);
  const json = { sender: 'env', name: 's1', was: '' };
  expect((await viewer(`${place}/dkim`, { method: 'PUT', json })).status).toBe(403);
  const nobody = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect((await nobody(`${place}?sender=env`)).status).toBe(403);
});

test('a dismissed warning stays away for everyone until the result changes', async () => {
  const { admin, vocator } = smtp;
  const { dmarc } = partsOf(await look(admin));
  const dismiss = (send: Send, seen: string, dismissed = true) =>
    send(`${place}/dismissed`, {
      method: 'PUT',
      json: { sender: 'env', part: 'dmarc', seen, dismissed },
    });
  const viewer = await vocator.logInWithRole({ 'mail.view': 'all' });
  expect((await dismiss(viewer, dmarc.seen)).status).toBe(403);
  expect((await dismiss(admin, 'something else')).status).toBe(409);
  expect((await dismiss(admin, dmarc.seen)).status).toBe(200);
  expect(partsOf(await look(viewer)).dmarc).toMatchObject({ state: 'wrong', dismissed: true });
  expect(partsOf(await look(viewer)).spf).toMatchObject({ dismissed: false });

  const again = async () => {
    await db
      .updateTable('domainChecks')
      .set({ checkedAt: new Date(0) })
      .execute();
    return partsOf(await look(admin)).dmarc;
  };
  expect(await again()).toMatchObject({ dismissed: true });
  dns['_dmarc.mail.a.example'] = ['v=DMARC1; p=none'];
  expect(await again()).toMatchObject({ state: 'advice', dismissed: false });
  delete dns['_dmarc.mail.a.example'];
  expect(await again()).toMatchObject({ dismissed: true });
  expect((await dismiss(admin, dmarc.seen, false)).status).toBe(200);
  expect(partsOf(await look(admin)).dmarc).toMatchObject({ dismissed: false });
});

test('the command finds what is wrong, and the dashboard shows it', async () => {
  const { admin } = smtp;
  const lines: string[] = [];
  const log = { log: (line: string) => void lines.push(line), error: console.error };
  const { createApp } = await import('./app.ts');
  const openApp = () =>
    createApp({
      ...{ db, publicUrl: 'http://localhost', secret: 'x'.repeat(32), activityDays: 31 },
      ...{ pluginsDir: '/nowhere', webDir: '/nowhere', findTxt: async (name) => dns[name] ?? [] },
      env: { SMTP_URL: 'smtp://mail.a.example', MAIL_FROM: 'news@mail.a.example' },
    });
  const { signal } = new AbortController();
  const run = () => runBackground('domain:check', { db, openApp, signal, log, activityDays: 31 });
  expect(await run()).toBe(true);
  expect(lines.at(-1)).toContain('spf');
  const part = '/auth/api/dashboard/parts/attention/count';
  const { data } = await (await admin(part, { json: { force: true } })).json();
  expect(data.rows).toContainEqual(
    expect.objectContaining({
      text: 'Emails from {domain} can end up in spam',
      detail: 'Not right yet: SPF and DMARC.',
    }),
  );
  const rows = await db.selectFrom('domainChecks').select(['domain', 'service']).execute();
  expect(rows).toEqual([{ domain: 'mail.a.example', service: 'env' }]);
});

test('two senders of one domain share a check, and another domain has its own', async () => {
  const { admin } = smtp;
  const add = async (address: string) => {
    const [row] = await db
      .insertInto('mailSenders')
      .values({ name: '', address, service: null })
      .returning('id')
      .execute();
    return sure(row).id;
  };
  const [twin, other] = [await add('shop@mail.a.example'), await add('shop@b.example')];
  await look(admin);
  expect(await look(admin, twin)).toMatchObject({ domain: 'mail.a.example' });
  expect(await look(admin, other)).toMatchObject({ domain: 'b.example' });
  expect(await look(admin, 'nobody')).toBeNull();
  const rows = await db.selectFrom('domainChecks').select('domain').orderBy('domain').execute();
  expect(rows).toEqual([{ domain: 'b.example' }, { domain: 'mail.a.example' }]);

  dns['b.example'] = ['v=spf1 mx ~all'];
  dns['_dmarc.b.example'] = ['v=DMARC1; p=reject'];
  dns['s1._domainkey.b.example'] = [`v=DKIM1; p=${'A'.repeat(400)}`];
  const json = { sender: other, name: 's1', was: '' };
  expect((await admin(`${place}/dkim`, { method: 'PUT', json })).status).toBe(200);
  await look(admin, other);
  const { senders } = await (await admin('/auth/api/mail')).json();
  const states = senders.map(({ domain }: { domain: string }) => domain);
  expect(states).toEqual(['wrong', 'wrong', 'good']);
  const part = await admin('/auth/api/dashboard/parts/attention/count', { json: { force: true } });
  const { data } = await part.json();
  const found = data.rows.filter(({ text }: { text: string }) => text.includes('{domain}'));
  expect(found).toMatchObject([
    { to: '/settings/email/senders/env', values: { domain: 'mail.a.example' } },
  ]);
  await db.deleteFrom('mailSenders').execute();
});

test('Amazon SES tells which records are missing, also for the domain above', async () => {
  const { got } = await startProvider(({ url }) => {
    if (!url.endsWith('/identities/a.example')) {
      return { status: 404 };
    }
    const dkim = {
      ...{ SigningEnabled: true, Status: 'FAILED', Tokens: ['t1', 't2'] },
      SigningAttributesOrigin: 'AWS_SES',
    };
    const from = { MailFromDomain: 'bounce.a.example', MailFromDomainStatus: 'FAILED' };
    return { body: { DkimAttributes: dkim, MailFromAttributes: from } };
  });
  const { admin } = await start(ses);
  dns['bounce.a.example'] = ['v=spf1 mx -all'];
  const { spf, dkim, dmarc } = partsOf(await look(admin));
  expect(dkim).toMatchObject({
    ...{ state: 'wrong', why: 'missing' },
    records: [
      { type: 'CNAME', name: 't1._domainkey.a.example', value: 't1.dkim.amazonses.com' },
      { type: 'CNAME', name: 't2._domainkey.a.example' },
    ],
  });
  expect(spf.records).toEqual([
    { type: 'MX', name: 'bounce.a.example', value: '10 feedback-smtp.eu-west-1.amazonses.com' },
    { type: 'TXT', name: 'bounce.a.example', value: 'v=spf1 mx include:amazonses.com -all' },
  ]);
  expect(dmarc.why).toBe('missing');
  expect(pathsOf(got)).toEqual([
    '/v2/email/identities/mail.a.example',
    '/v2/email/identities/a.example',
  ]);
  expect(sure(got[0]).headers.authorization).toContain('eu-west-1/ses/aws4_request');
});

test('says it when Amazon knows only the address, or the key may not look', async () => {
  let status = 404;
  await startProvider(({ url }) => {
    if (url.endsWith('/news%40mail.a.example') && status === 404) {
      return { body: {} };
    }
    return { status, headers: { 'x-amzn-errortype': 'AccessDeniedException' } };
  });
  const { admin } = await start(ses);
  expect(partsOf(await look(admin))).toMatchObject({
    dkim: { state: 'wrong', why: 'only-address' },
    spf: { state: 'good', why: 'own-domain' },
  });
  status = 403;
  await db.deleteFrom('domainChecks').execute();
  expect(partsOf(await look(admin))).toMatchObject({
    dkim: { state: 'unknown', why: 'access' },
    spf: { state: 'unknown', why: 'access' },
  });
});

test('Mailjet looks again, and its server goes in the SPF record that is there', async () => {
  let known = true;
  const { got } = await startProvider(() =>
    known
      ? {
          body: {
            Data: [
              {
                ...{
                  DKIMRecordName: 'mailjet._domainkey.mail.a.example.',
                  DKIMRecordValue: 'k=rsa',
                },
                ...{ DKIMStatus: 'OK', SPFStatus: 'Error' },
                SPFRecordValue: 'v=spf1 include:spf.mailjet.com ?all',
              },
            ],
          },
        }
      : { status: 404 },
  );
  const { admin } = await start(mailjet);
  dns['mail.a.example'] = ['v=spf1 mx ~all'];
  const check = await look(admin);
  expect(check.dkimName).toBeNull();
  const value = 'v=spf1 mx include:spf.mailjet.com ~all';
  expect(partsOf(check)).toMatchObject({
    spf: { state: 'wrong', records: [{ name: 'mail.a.example', value }] },
    dkim: { state: 'good' },
  });
  expect(pathsOf(got)).toEqual([
    '/v3/REST/dns/mail.a.example/check',
    '/v3/REST/dns/mail.a.example',
  ]);
  known = false;
  await db.deleteFrom('domainChecks').execute();
  expect(partsOf(await look(admin)).dkim).toMatchObject({ state: 'wrong', why: 'not-there' });
});
