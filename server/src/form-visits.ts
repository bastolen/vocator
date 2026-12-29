import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, FormVisit, SpamCheck } from '@vocator/plugin-kit/server';

import { createSigner } from './secrets.ts';

/**
 * Looks for spam without asking visitors for anything. What a check finds is only a guess, so such an
 * entry is kept apart for someone to look at. The same goes for the checks of plugins.
 */

/** Someone opened the form. The browser sends this back with the answers. */
const Visit = z.object({
  form: z.string(),
  /** The time in milliseconds. */
  at: z.number(),
  id: z.string(),
  page: z.string().optional(),
  utm: z.record(z.string(), z.string()),
  /** In the preview of a landing page. Nothing that someone sends there is saved. */
  preview: z.literal(true).optional(),
});
type OpenVisit = z.infer<typeof Visit>;
/** Nobody knows when someone opened a form that is not from Vocator, so then there is no time. */
export type Visit = Omit<OpenVisit, 'at'> & { at?: number };

/** After a day, someone gets the form again with their answers still in it. */
const longest = 24 * 60 * 60 * 1000;

export function createVisits(secret: string) {
  const signer = createSigner(secret, 'form');
  return {
    open(form: string, referer?: string, preview?: true) {
      const visit: OpenVisit = {
        ...{ form, at: Date.now(), id: randomBytes(12).toString('base64url') },
        ...{ ...pageOf(referer), preview },
      };
      return { token: signer.sign(visit), puzzle: visit.id };
    },
    /** Nothing when it is too old, changed, or of another form. */
    read(form: string, token = ''): OpenVisit | undefined {
      const { data } = Visit.safeParse(signer.read(token));
      const isGood = data?.form === form && Date.now() - data.at < longest;
      return isGood ? data : undefined;
    },
    /**
     * For a form that someone wrote, which has no token. Someone who sends the same twice in a few
     * minutes pressed the button twice, so that is one visit.
     */
    ofOwnHtml(form: string, sent: object, { address = '', referer }: From): Visit {
      const moment = Math.floor(Date.now() / (10 * 60 * 1000));
      const id = createHash('sha256').update(JSON.stringify([form, address, moment, sent]));
      return { form, id: id.digest('base64url'), ...pageOf(referer) };
    },
  };
}
interface From {
  address?: string;
  referer?: string;
}
export type Visits = ReturnType<typeof createVisits>;

export const campaign = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
] as const;

/**
 * The page with the form, and the campaign in its address. Everything else behind the question mark
 * can be about a person, so that is not kept.
 */
export function pageOf(referer = ''): Pick<Visit, 'page' | 'utm'> {
  if (!/^https?:/i.test(referer) || !URL.canParse(referer)) {
    return { utm: {} };
  }
  const { origin, pathname, searchParams } = new URL(referer);
  const utm = campaign.flatMap((name) => {
    const value = searchParams.get(name)?.trim().slice(0, 200);
    return value ? [[name, value]] : [];
  });
  return { page: (origin + pathname).slice(0, 2000), utm: Object.fromEntries(utm) };
}

/** What Vocator itself finds. The checks of plugins look like `filter:words`. */
export type SpamReason = 'trap' | 'fast' | 'many' | 'puzzle';

/** How strict the checks are. Without JavaScript there is no puzzle, so the others are stricter. */
const limits = {
  script: { seconds: 2, perHour: 20 },
  plain: { seconds: 4, perHour: 5 },
};
/** So many in an hour are not people, so Vocator does not even keep them. */
const mostPerHour = 200;

/** Of IPv6, everyone has a whole network of addresses. This is the part that stays the same. */
export function networkOf(address?: string) {
  if (!address || isIP(address) !== 6) {
    return address ?? null;
  }
  const [start = '', end] = address.split('::');
  const parts = start.split(':').filter(Boolean);
  const after = end?.split(':').filter(Boolean) ?? [];
  const zeros = Array<string>(8 - parts.length - after.length).fill('0');
  return `${[...parts, ...zeros, ...after].slice(0, 4).join(':')}::/64`;
}

export const isSolved = (puzzle: string, proof: string) =>
  createHash('sha256').update(`${puzzle}.${proof}`).digest().readUInt16BE() === 0;

export interface Clues {
  visit: Visit;
  /** What was in the field that people do not see. */
  trap?: string;
  /** The answer to the puzzle. Empty without JavaScript. */
  proof?: string;
  address?: string;
}

/** Looks at what is known already, so it is quick. `refuse` is for far too many. */
export async function findSpam(db: Kysely<Database>, { visit, trap, proof, address }: Clues) {
  const { seconds, perHour } = proof ? limits.script : limits.plain;
  const reasons: SpamReason[] = [];
  if (trap?.trim()) {
    reasons.push('trap');
  }
  if ((secondsSince(visit) ?? seconds) < seconds) {
    reasons.push('fast');
  }
  if (proof && !isSolved(visit.id, proof)) {
    reasons.push('puzzle');
  }
  const { count } = await db
    .selectFrom('formEntries')
    .select((row) => row.fn.countAll<string>().as('count'))
    .where('network', '=', networkOf(address))
    .where('createdAt', '>', sql<Date>`now() - interval '1 hour'`)
    .executeTakeFirstOrThrow();
  if (Number(count) >= perHour) {
    reasons.push('many');
  }
  return { reasons, refuse: Number(count) >= mostPerHour };
}

export const secondsSince = ({ at }: Visit) =>
  at === undefined ? undefined : (Date.now() - at) / 1000;

/** The spam checks that plugins add, such as one that asks another service. */
export function createSpamChecks(patience = 5000) {
  const checks = new Map<string, SpamCheck>();
  return {
    add: (id: string, check: SpamCheck) => void checks.set(id, check),
    /** The ones that say it is spam. One that fails or takes too long says nothing. */
    async find(visit: FormVisit) {
      const answers = [...checks].map(async ([id, check]) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('It took too long.')), patience);
        });
        try {
          return (await Promise.race([check(visit), late])) === true ? [id] : [];
        } catch (error) {
          console.error(`The spam check ${id} failed.`, error);
          return [];
        } finally {
          clearTimeout(timer);
        }
      });
      return (await Promise.all(answers)).flat();
    },
  };
}
export type SpamChecks = ReturnType<typeof createSpamChecks>;
