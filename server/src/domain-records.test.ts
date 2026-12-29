import { generateKeyPairSync } from 'node:crypto';

import { expect, test } from 'vitest';

import { addToSpf, checkDkim, checkDmarc, checkSpf } from './domain-records.ts';

const dns = (records: Record<string, string[]>) => {
  const asked: string[] = [];
  const find = async (name: string) => {
    asked.push(name);
    return records[name] ?? [];
  };
  return Object.assign(find, { asked });
};
const spf = (...found: string[]) => checkSpf('a.example', dns({ 'a.example': found }));

test('there has to be one SPF record that does not allow everyone', async () => {
  const good = 'v=spf1 include:mail.example ~all';
  expect(await spf('google-site=1', good)).toEqual({ state: 'good', found: good });
  expect(await spf('v=spf10 all')).toEqual({ state: 'wrong', why: 'missing' });
  expect(await spf('v=spf1 -all')).toMatchObject({ state: 'wrong', why: 'missing' });
  expect(await spf(good, 'v=spf1 -all')).toMatchObject({ state: 'wrong', why: 'several' });
  expect(await spf('v=spf1 a +all')).toMatchObject({ why: 'everyone' });
  expect(await spf('v=spf1 a all')).toMatchObject({ why: 'everyone' });
  expect(await spf('v=spf1 a ?all')).toMatchObject({ state: 'good' });
});

test('an SPF record with more than ten lookups is wrong, also when they are in others', async () => {
  const some = (count: number) => Array.from({ length: count }, (_, n) => `a:s${n}.example`);
  const records = (count: number) => ({
    'a.example': ['v=spf1 ip4:192.0.2.1 include:b.example mx ~all'],
    'b.example': [`v=spf1 ${some(count).join(' ')} ~all`],
  });
  expect(await checkSpf('a.example', dns(records(8)))).toMatchObject({ state: 'good' });
  expect(await checkSpf('a.example', dns(records(9)))).toMatchObject({ why: 'too-many' });
  // One that is in itself has no end.
  const round = dns({ 'a.example': ['v=spf1 include:a.example ~all'] });
  expect(await checkSpf('a.example', round)).toMatchObject({ why: 'too-many' });
  expect(round.asked.length).toBeLessThan(15);
});

test('a mail service goes in the SPF record that is there', () => {
  const wanted = 'v=spf1 include:spf.mail.example ?all';
  expect(addToSpf(undefined, wanted)).toBe(wanted);
  expect(addToSpf('v=spf1 mx -all', wanted)).toBe('v=spf1 mx include:spf.mail.example -all');
  expect(addToSpf('v=spf1 redirect=b.example', wanted)).toBe(
    'v=spf1 include:spf.mail.example redirect=b.example',
  );
  expect(addToSpf('v=spf1 include:SPF.mail.example ~all', wanted)).toBe(
    'v=spf1 include:SPF.mail.example ~all',
  );
});

test('a DKIM record has a key that is long enough', async () => {
  const name = 'mail._domainkey.a.example';
  const key = (modulusLength: number) =>
    generateKeyPairSync('rsa', { modulusLength })
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64');
  const look = (...found: string[]) => checkDkim(name, dns({ [name]: found }));
  expect(await look(`v=DKIM1; k=rsa; p=${key(1024)}`)).toMatchObject({ state: 'good', name });
  expect(await look(`p=${key(2048)}`)).toMatchObject({ state: 'good' });
  expect(await look(`v=DKIM1; p=${key(768)}`)).toMatchObject({ state: 'wrong', why: 'short' });
  expect(await look(`v=DKIM1; k=ed25519; p=${'A'.repeat(43)}=`)).toMatchObject({ state: 'good' });
  expect(await look('v=DKIM1; p=')).toMatchObject({ why: 'empty' });
  expect(await look()).toEqual({ state: 'wrong', why: 'missing', name });
});

test('DMARC is right with any policy, and Vocator says how it can be stronger', async () => {
  const look = (...found: string[]) => checkDmarc('a.example', dns({ '_dmarc.a.example': found }));
  const name = '_dmarc.a.example';
  const strongest = { type: 'TXT', name, value: 'v=DMARC1; p=reject' };
  expect(await look()).toEqual({ state: 'wrong', why: 'missing', records: [strongest] });
  expect(await look('v=DMARC1; p=reject')).toMatchObject({ state: 'good' });
  expect(await look('v=DMARC1;p=none; rua=mailto:a@a.example')).toMatchObject({
    ...{ state: 'advice', why: 'none' },
    records: [{ ...strongest, value: 'v=DMARC1; p=reject; rua=mailto:a@a.example' }],
  });
  expect(await look('v=DMARC1; p=quarantine')).toMatchObject({ why: 'quarantine' });
  expect(await look('v=DMARC1; p=reject; t=y')).toMatchObject({
    ...{ state: 'advice', why: 'testing', records: [strongest] },
  });
  expect(await look('v=DMARC1; sp=none')).toMatchObject({ why: 'invalid', records: [strongest] });
  expect(await look('v=DMARC1; p=none', 'v=DMARC1; p=reject')).toMatchObject({ why: 'several' });
});

test('a domain without DMARC follows the one above it', async () => {
  const look = (records: Record<string, string[]>) => checkDmarc('news.a.co.example', dns(records));
  const above = { '_dmarc.a.co.example': ['v=DMARC1; p=reject; sp=none'] };
  expect(await look(above)).toMatchObject({
    ...{ state: 'advice', why: 'none', name: '_dmarc.a.co.example' },
    // The rest of the company stays as it is.
    records: [{ name: '_dmarc.news.a.co.example', value: 'v=DMARC1; p=reject' }],
  });
  // This one is of everyone below it.
  expect(await look({ '_dmarc.co.example': ['v=DMARC1; p=reject; psd=y'] })).toMatchObject({
    ...{ state: 'wrong', why: 'missing' },
  });
  const long = dns({});
  await checkDmarc(`${'a.'.repeat(40)}example`, long);
  expect(long.asked).toHaveLength(8);
});
