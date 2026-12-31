import { sql, type Kysely } from 'kysely';

import type { BounceReason, Database } from '@vocator/plugin-kit/server';

import { addEvent, type ContactChanges } from './contact-events.ts';
import type { ScoreRules } from './score-rules.ts';

/** Marketing needs a way to unsubscribe. A service email is about something that someone did. */
export const emailKinds = ['marketing', 'service'] as const;
export type EmailKind = (typeof emailKinds)[number];

/** Who or what did it, and why. */
export interface Because {
  reason?: string;
  /** Since when, for someone who did it in another system. Without it, it is now. */
  since?: Date;
  userId?: string;
  /** Vocator does it by itself. A choice of someone always counts for more. */
  cause?: 'bounce' | 'spam';
  /** Why nothing arrived. */
  bounce?: BounceReason;
  /** Rules of scores count it, because this person wants no email any more. */
  scores?: ScoreRules;
  details?: Pick<
    ContactChanges,
    'app' | 'plugin' | 'import' | 'form' | 'email' | 'reason' | 'campaign'
  >;
}

type Way = 'unsubscribed' | 'subscribed' | 'blocked' | 'unblocked';

/** What each of these changes, and who it is for. Someone who has it already stays as they are. */
const ways = {
  unsubscribed: { column: 'unsubscribed', on: true },
  subscribed: { column: 'unsubscribed', on: false },
  blocked: { column: 'blocked', on: true },
  unblocked: { column: 'blocked', on: false },
} as const satisfies Record<Way, { column: 'unsubscribed' | 'blocked'; on: boolean }>;

/**
 * Unsubscribes someone, blocks them, or takes that back, and writes it in the timeline. Everything
 * that does so goes through here. Give it a transaction. Says whether it changed anything.
 */
export async function setContactable(
  db: Kysely<Database>,
  contactId: string,
  way: Way,
  { reason, since, userId, cause, bounce, scores, details }: Because = {},
) {
  const { column, on } = ways[way];
  const why = reason?.trim() || null;
  const changed = await db
    .updateTable('contacts')
    .set({
      [`${column}At`]: on ? (since ?? sql`now()`) : null,
      [`${column}Reason`]: on ? why : null,
      ...(way === 'unsubscribed' && { unsubscribedCause: cause ?? null }),
      // Someone says that it works again, so it gets another chance.
      ...(way === 'subscribed' && {
        ...{ unsubscribedCause: null },
        ...{ bouncedAddress: null, bouncedAt: null, bouncedReason: null },
      }),
      changedAt: sql`now()`,
    })
    .where('id', '=', contactId)
    .where((row) =>
      row.or([
        row(`${column}At`, on ? 'is' : 'is not', null),
        // An address that did not work ends with a new one, but what someone wants does not.
        ...(way === 'unsubscribed' && cause !== 'bounce'
          ? [row('unsubscribedCause', '=', 'bounce')]
          : []),
      ]),
    )
    .returning('id')
    .executeTakeFirst();
  if (!changed) {
    return false;
  }
  const line = await addEvent(db, {
    ...{ contactId, userId, kind: `contact.${way}` },
    details: {
      ...details,
      ...(why && { why }),
      ...(cause && { cause }),
      ...(bounce && { bounce: { reason: bounce } }),
    },
  });
  if (way === 'unsubscribed') {
    await scores?.give(db, contactId, [{ kind: 'unsubscribed' }], line);
  }
  return true;
}

/** Why this person does not get this kind of email, if so. */
export const refusalFor = (
  {
    unsubscribedAt,
    blockedAt,
    bouncedAt,
  }: Record<'unsubscribedAt' | 'blockedAt' | 'bouncedAt', Date | null>,
  kind: EmailKind,
) =>
  blockedAt
    ? ('blocked' as const)
    : bouncedAt
      ? ('bounced' as const)
      : kind === 'marketing' && unsubscribedAt
        ? ('unsubscribed' as const)
        : undefined;
