import type { DnsRecord, DomainPart } from '@vocator/plugin-kit/server';

import type { FindTxt } from './dns.ts';
import { sure } from './sure.ts';

/** Inboxes stop with a mistake after so many. */
const mostLookups = 10;

const isSpf = (text: string) => /^v=spf1( |$)/i.test(text);

/** Finds which servers may send for a domain. */
export async function checkSpf(domain: string, findTxt: FindTxt): Promise<DomainPart> {
  const all = (await findTxt(domain)).filter(isSpf);
  const [found] = all;
  if (!found) {
    return { state: 'wrong', why: 'missing' };
  }
  if (all.length > 1) {
    return { state: 'wrong', why: 'several', found: all.join('\n') };
  }
  // Without a sign, it is the same as with a plus.
  if (/\s\+?all(\s|$)/i.test(found)) {
    return { state: 'wrong', why: 'everyone', found };
  }
  // It says that this domain never sends email.
  if (/^v=spf1(\s+[~?-]all)?\s*$/i.test(found)) {
    return { state: 'wrong', why: 'missing', found };
  }
  if ((await countLookups(found, findTxt)) > mostLookups) {
    return { state: 'wrong', why: 'too-many', found };
  }
  return { state: 'good', found };
}

/** How many times an inbox has to ask the DNS for this record, also for what is in it. */
async function countLookups(record: string, findTxt: FindTxt): Promise<number> {
  let count = 0;
  const open = [record];
  while (open.length && count <= mostLookups) {
    for (const term of sure(open.pop()).split(/\s+/).slice(1)) {
      const [, other] = term.match(/^(?:[+?~-]?include:|redirect=)(.+)$/i) ?? [];
      if (other || /^[+?~-]?(a|mx|ptr|exists)([:/]|$)/i.test(term)) {
        count++;
      }
      if (count > mostLookups) {
        break;
      }
      // One with a % depends on who sends.
      if (!other || other.includes('%')) {
        continue;
      }
      const next = (await findTxt(other)).find(isSpf);
      if (next) {
        open.push(next);
      }
    }
  }
  return count;
}

/** The record that lets a mail service send too, next to who may already. */
export function addToSpf(found: string | undefined, wanted: string) {
  if (!found) {
    return wanted;
  }
  const words = found.trim().split(/\s+/);
  const has = new Set(words.map((word) => word.toLowerCase()));
  const more = wanted
    .split(/\s+/)
    .filter((word) => /^[+?~-]?(include|a|mx|ip4|ip6|exists):/i.test(word))
    .filter((word) => !has.has(word.toLowerCase()));
  // What is behind these does not count any more.
  const end = words.findIndex((word) => /^([+?~-]?all|redirect=.*)$/i.test(word));
  return words.toSpliced(end < 0 ? words.length : end, 0, ...more).join(' ');
}

/** Reads a text such as "v=DKIM1; k=rsa; p=…". */
const readTags = (text: string) =>
  new Map(
    text.split(';').flatMap((part) => {
      const at = part.indexOf('=');
      if (at < 0) {
        return [];
      }
      return [[part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()] as const];
    }),
  );

/** A shorter key does not count for Gmail. */
const leastKeyBits = 1024;

/** Finds the key that inboxes check the signature of an email with. */
export async function checkDkim(name: string, findTxt: FindTxt): Promise<DomainPart> {
  const found = (await findTxt(name)).find((text) => readTags(text).has('p'));
  if (!found) {
    return { state: 'wrong', why: 'missing', name };
  }
  const tags = readTags(found);
  const key = Buffer.from(sure(tags.get('p')).replace(/\s/g, ''), 'base64');
  if (!key.length) {
    return { state: 'wrong', why: 'empty', name, found };
  }
  // The key has a few more bytes than its number.
  const isRsa = (tags.get('k') ?? 'rsa').toLowerCase() === 'rsa';
  if (isRsa && key.length * 8 < leastKeyBits) {
    return { state: 'wrong', why: 'short', name, found };
  }
  return { state: 'good', name, found };
}

const isDmarc = (text: string) => /^v\s*=\s*DMARC1\s*(;|$)/.test(text);

/** Finds what inboxes do with an email that is not from this domain. */
export async function checkDmarc(domain: string, findTxt: FindTxt): Promise<DomainPart> {
  const at = async (place: string) => (await findTxt(`_dmarc.${place}`)).filter(isDmarc);
  const own = await at(domain);
  const name = `_dmarc.${domain}`;
  if (own.length > 1) {
    return { state: 'wrong', why: 'several', name, found: own.join('\n') };
  }
  if (own[0]) {
    const [found] = own;
    const value = found
      .replace(/;\s*t\s*=\s*y\s*(?=;|$)/i, '')
      .replace(/;\s*p\s*=[^;]*/i, '; p=reject');
    const better = /;\s*p=reject/.test(value) ? { ...strongest(name), value } : strongest(name);
    return judge(found, name, false, better);
  }
  const above = await findAbove(domain, at);
  // One for only this domain leaves the rest of the company alone.
  if (above) {
    return judge(above.found, `_dmarc.${above.domain}`, true, strongest(name));
  }
  return { state: 'wrong', why: 'missing', records: [strongest(name)] };
}

/** The record of the domain that this one belongs to. For a.b.example.com, that can be example.com. */
async function findAbove(domain: string, at: (domain: string) => Promise<string[]>) {
  const labels = domain.split('.');
  let last: { domain: string; found: string } | undefined;
  // The standard stops at eight, so a long name does not cost many questions.
  for (let size = Math.min(labels.length - 1, 7); size > 0; size--) {
    const parent = labels.slice(-size).join('.');
    const [found, ...more] = await at(parent);
    if (!found || more.length) {
      continue;
    }
    const psd = readTags(found).get('psd')?.toLowerCase();
    // This one is of everyone below it, such as co.uk.
    if (psd === 'y') {
      break;
    }
    last = { domain: parent, found };
    if (psd === 'n') {
      break;
    }
  }
  return last;
}

const strongest = (name: string): DnsRecord => ({ type: 'TXT', name, value: 'v=DMARC1; p=reject' });

/** `better` is what to put there when it can be stronger. */
function judge(found: string, name: string, isAbove: boolean, better: DnsRecord): DomainPart {
  const tags = readTags(found);
  const policy = ((isAbove && tags.get('sp')) || tags.get('p') || '').toLowerCase();
  const about = { name, found };
  if (!['none', 'quarantine', 'reject'].includes(policy)) {
    return { ...about, state: 'wrong', why: 'invalid', records: [better] };
  }
  const records = [better];
  if (tags.get('t')?.toLowerCase() === 'y') {
    return { ...about, state: 'advice', why: 'testing', records };
  }
  if (policy === 'reject') {
    return { ...about, state: 'good' };
  }
  return { ...about, state: 'advice', why: policy as 'none' | 'quarantine', records };
}
