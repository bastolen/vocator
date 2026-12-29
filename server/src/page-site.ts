import { createHmac, timingSafeEqual } from 'node:crypto';

import type { Request } from 'express';
import { z } from 'zod';

import { fail } from './errors.ts';
import { mostTagCode, readPagesAddress, tagCodeProblem } from './page-place.ts';
import { readSecrets } from './secrets.ts';
import type { Settings } from './settings.ts';
import { sure } from './sure.ts';

/** Where Vocator says that it is the one behind an address. */
export const checkPath = '/.well-known/vocator';

/** For so long a copy of Vocator does not look whether another one changed something. */
const keepFor = 2000;

interface Site {
  /** Where visitors find the landing pages, without a slash at the end. */
  address: string;
  /** Whether that is another address than the one of the screens, where nobody can sign in. */
  isApart: boolean;
  /** The code of a tag manager. Only with an address of their own. */
  tagCode?: string;
}

const addressProblems = {
  'not-address': 'has to be an address without a path, such as https://pages.example.com',
  'same-address': 'needs another domain than PUBLIC_URL',
  'needs-https': 'has to start with https://',
};
const codeProblems = {
  'no-script': 'needs a <script>',
  'body-code':
    'can only have what goes in the head of a page, so leave out the part with <noscript>',
  'too-long': `can have at most ${mostTagCode} characters`,
};

/**
 * Where the landing pages are, and the tag manager on them. A script in a page can do everything that
 * its address may do, so a tag manager only works at an address where nobody can sign in.
 */
export function openPageSite(settings: Settings, { publicUrl, secret }: Options) {
  const own = publicUrl.replace(/\/+$/, '');
  /** An empty text is for no address of their own. */
  const Address = z.string().transform((text, context) => {
    const read = text.trim() ? readPagesAddress(text, publicUrl) : { address: '' };
    if (read.problem === undefined) {
      return read.address;
    }
    context.addIssue({ code: 'custom', message: addressProblems[read.problem] });
    return z.NEVER;
  });
  const Code = z.string().transform((text, context) => {
    const code = text.trim();
    const problem = code ? tagCodeProblem(code) : undefined;
    if (problem) {
      context.addIssue({ code: 'custom', message: codeProblems[problem] });
    }
    return code;
  });
  const groups = {
    address: settings({
      name: 'pages.address',
      settings: { value: { env: 'PAGES_URL', rule: Address } },
    }),
    tagCode: settings({
      name: 'pages.tag-manager',
      settings: { value: { env: 'PAGES_TAG_MANAGER', rule: Code } },
    }),
  };

  async function read(): Promise<Site> {
    const [address, code] = await Promise.all([groups.address.read(), groups.tagCode.read()]);
    known = address?.value
      ? { address: address.value, isApart: true, tagCode: code?.value || undefined }
      : { address: own, isApart: false };
    return known;
  }

  /** What it was the last time. */
  let known: Site | undefined;
  let latest: { at: number; found: Promise<Site> } | undefined;
  /** Every request needs it, so it stays in memory for a moment. */
  function current() {
    if (!latest || performance.now() - latest.at > keepFor) {
      const mine = { at: performance.now(), found: read() };
      latest = mine;
      mine.found.catch(() => {
        if (latest === mine) {
          latest = undefined;
        }
      });
    }
    return latest.found;
  }

  const key = createHmac('sha256', sure(readSecrets(secret)[0]).value)
    .update('vocator pages address')
    .digest();
  const proofFor = (host: string) =>
    createHmac('sha256', key).update(host.toLowerCase()).digest('base64url');

  return {
    groups,
    current,
    /** The address in what someone typed, or a mistake for them. */
    readAddress: (typed: string) => Address.parse(typed),
    forget: () => void (latest = undefined),
    /** Whether an origin is the one of the screens or of the landing pages. */
    async isOwn(origin: string | undefined) {
      return (
        origin !== undefined &&
        (origin === new URL(publicUrl).origin || origin === (await current()).address)
      );
    },
    /**
     * Whether a request came to the address that is only for landing pages. Without the database, it goes
     * by what it was, so the files that need no database still load.
     */
    async isHere(request: Request) {
      const site = await current().catch(() => known);
      return Boolean(site?.isApart) && hostOf(request) === new URL(sure(site).address).host;
    },
    prove: (request: Request) => proofFor(hostOf(request)),
    /**
     * Throws when this Vocator is not behind the address yet, because then nobody could open a landing
     * page any more. Also when `request`, from someone who uses the screens, came to that address: they
     * would be gone from there.
     */
    async check(address: string, request: Request) {
      const { host } = new URL(address);
      if (host === hostOf(request)) {
        throw fail(409, `You use Vocator at ${address} yourself.`, 'pages-in-use');
      }
      const answer = await fetch(address + checkPath, {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
        .then(async (response) => (response.ok ? (await response.text()).slice(0, 100) : ''))
        .catch(() => '');
      const [given, right] = [answer, proofFor(host)].map((text) => Buffer.from(text));
      if (sure(given).length !== sure(right).length || !timingSafeEqual(sure(given), sure(right))) {
        throw fail(409, `Vocator does not answer at ${address} yet.`, 'pages-not-here');
      }
    },
  };
}
export type PageSite = ReturnType<typeof openPageSite>;

interface Options {
  publicUrl: string;
  secret: string;
}

const hostOf = (request: Request) => (request.host ?? '').toLowerCase();
