import { sql, type Kysely } from 'kysely';

import type { Bounce, BouncedEmail, Database, MailReport } from '@vocator/plugin-kit/server';

import { addEvent, type ContactChanges } from './contact-events.ts';
import type { ScoreRules } from './score-rules.ts';
import { sure } from './sure.ts';
import { setContactable } from './unsubscribing.ts';

/** After so many temporary bounces in a row, over at least so many days, an address is wrong. */
const mostTemporary = 5;
const leastDays = 14;
/** Longer answers have nothing more to say. */
const longestAnswer = 1000;

/** How many emails of a broadcast have to be gone before Vocator looks at the reports. */
export const firstEmails = 500;
/** From this part of them on, a broadcast pauses. Mail services block senders who go over it. */
export const mostSpam = 0.003;
export const mostBounces = 0.05;

type Told = (bounce: BouncedEmail) => Promise<unknown>;
type Paused = (broadcastId: string) => Promise<unknown>;

export type Bounces = ReturnType<typeof createBounces>;

/** What happens after an email did not arrive, or after someone marked it as spam. */
export function createBounces(db: Kysely<Database>, scores?: ScoreRules) {
  const listeners: Told[] = [];
  const pauseListeners: Paused[] = [];

  /** Saves a report. The same one can come in more than once, and then changes nothing. */
  async function save(report: MailReport, serviceId: string) {
    if (report.kind === 'arrived') {
      return;
    }
    if (report.kind === 'unsubscribed') {
      return void (await db
        .transaction()
        .execute((transaction) => markUnsubscribed(transaction, serviceId, scores, report.at)));
    }
    const told = await db.transaction().execute(async (transaction) => {
      const row = await transaction
        .selectFrom('sentEmails')
        .select('id')
        .where('serviceId', '=', serviceId)
        .where(report.kind === 'spam' ? 'spamAt' : 'bouncedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!row) {
        return;
      }
      return report.kind === 'bounced'
        ? markBounced(transaction, row.id, report, report.at)
        : markSpam(transaction, row.id, scores, report.at);
    });
    if (told) {
      await tell(told);
    }
  }

  /** For a mail server that refuses an address right away. */
  async function refused(sentId: string, bounce: Bounce) {
    await tell(
      await db.transaction().execute((transaction) => markBounced(transaction, sentId, bounce)),
    );
  }

  async function tell(told: BouncedEmail) {
    if (told.broadcastId) {
      await pauseWhenBad(told.broadcastId);
    }
    for (const listener of listeners) {
      await listener(told).catch((error) =>
        console.error('Something after a bounce failed.', error),
      );
    }
  }

  /** Emails that arrive are the most reports by far, so they go all at once. */
  const arrived = (reports: { serviceId: string; at?: Date }[]) =>
    sql`
      update sent_emails set arrived_at = least(coalesce(report.at, now()), now())
      from jsonb_to_recordset(${JSON.stringify(reports)}::jsonb)
        as report("serviceId" text, at timestamptz)
      where service_id = report."serviceId" and arrived_at is null`.execute(db);

  async function pauseWhenBad(id: string) {
    const { sent, bounced, spam } = await countReports(db, id);
    if (sent < firstEmails) {
      return;
    }
    const problem =
      spam / sent >= mostSpam ? 'spam' : bounced / sent >= mostBounces ? 'bounces' : undefined;
    if (!problem) {
      return;
    }
    const paused = await db
      .updateTable('broadcasts')
      .set({ status: 'paused', problem })
      .where('id', '=', id)
      .where('status', '=', 'sending')
      .where('ignoresReports', '=', false)
      .returning('id')
      .executeTakeFirst();
    if (!paused) {
      return;
    }
    for (const listener of pauseListeners) {
      await listener(id).catch((error) =>
        console.error('Could not tell about a broadcast.', error),
      );
    }
  }

  return {
    ...{ save, refused, arrived },
    whenBounced: (listener: Told) => void listeners.push(listener),
    whenPaused: (listener: Paused) => void pauseListeners.push(listener),
  };
}

export interface ReportCount {
  sent: number;
  bounced: number;
  spam: number;
}

/** What came back of a broadcast. What the mail service held back says nothing about the list. */
export async function countReports(
  db: Kysely<Database>,
  broadcastId: string,
): Promise<ReportCount> {
  const { rows } = await sql<ReportCount>`
    select
      (count(*) filter (
        where status in ('sent', 'unclear') or bounced_at is not null
      ))::int as sent,
      (count(*) filter (
        where bounced_at is not null and bounce ->> 'reason' <> 'suppressed'
      ))::int as bounced,
      (count(*) filter (where spam_at is not null))::int as spam
    from sent_emails where broadcast_id = ${broadcastId}`.execute(db);
  return sure(rows[0]);
}

const columns = [
  ...(['contactId', 'emailId', 'name', 'version', 'broadcastId', 'address'] as const),
] as const;

async function markBounced(
  db: Kysely<Database>,
  id: string,
  { reason, permanent, answer }: Bounce,
  at?: Date,
): Promise<BouncedEmail> {
  const bounce: Bounce = {
    ...{ reason, permanent },
    ...(answer?.trim() && { answer: answer.trim().slice(0, longestAnswer) }),
  };
  const { address, ...sent } = await db
    .updateTable('sentEmails')
    .set({ bouncedAt: past(at), bounce: JSON.stringify(bounce) })
    .where('id', '=', id)
    .returning(columns)
    .executeTakeFirstOrThrow();
  const details = aboutEmail(id, sent);
  await addEvent(db, {
    ...{ contactId: sent.contactId, kind: 'email.bounced', at },
    details: { ...details, bounce },
  });
  if (address && (permanent || (await keepsBouncing(db, sent.contactId, address)))) {
    await stopAddress(db, sent.contactId, address, bounce, details);
  }
  return { id, ...told(sent), bounce };
}

async function markSpam(
  db: Kysely<Database>,
  id: string,
  scores?: ScoreRules,
  at?: Date,
): Promise<BouncedEmail> {
  const { address: _, ...sent } = await db
    .updateTable('sentEmails')
    .set({ spamAt: past(at) })
    .where('id', '=', id)
    .returning(columns)
    .executeTakeFirstOrThrow();
  const details = aboutEmail(id, sent);
  await addEvent(db, { contactId: sent.contactId, kind: 'email.spam', at, details });
  await setContactable(db, sent.contactId, 'unsubscribed', {
    ...{ cause: 'spam', scores },
    details: { email: details.email },
  });
  return { id, ...told(sent) };
}

/** Someone unsubscribed at the mail service, which is the same as doing it at Vocator. */
async function markUnsubscribed(
  db: Kysely<Database>,
  serviceId: string,
  scores?: ScoreRules,
  at?: Date,
) {
  const sent = await db
    .updateTable('sentEmails')
    .set({ unsubscribedAt: past(at) })
    .where('serviceId', '=', serviceId)
    .where('unsubscribedAt', 'is', null)
    .returning(['id', ...columns])
    .executeTakeFirst();
  if (sent) {
    const { email } = aboutEmail(sent.id, sent);
    await setContactable(db, sent.contactId, 'unsubscribed', { scores, details: { email } });
  }
}

/** Whether the last emails all came back for a while. One that arrived starts the count again. */
async function keepsBouncing(db: Kysely<Database>, contactId: string, address: string) {
  const { rows } = await sql<{ isLong: boolean }>`
    select count(*) = ${mostTemporary} and bool_and(bounced_at is not null)
      and max(ended_at) - min(ended_at) >= ${leastDays} * interval '1 day' as "isLong"
    from (
      select bounced_at, ended_at from sent_emails
      where contact_id = ${contactId} and lower(address) = lower(${address})
        and (status in ('sent', 'unclear') or bounced_at is not null)
      order by ended_at desc limit ${mostTemporary}
    ) last`.execute(db);
  return sure(rows[0]).isLong;
}

/** Nothing arrives there, so nothing goes there any more. Only when it is still their address. */
async function stopAddress(
  db: Kysely<Database>,
  contactId: string,
  address: string,
  { reason }: Bounce,
  { email }: ContactChanges,
) {
  const stopped = await db
    .updateTable('contacts')
    .set({ bouncedAddress: address, bouncedAt: sql`now()`, bouncedReason: reason })
    .where('id', '=', contactId)
    .where(sql<boolean>`lower(email) = lower(${address})`)
    .where('bouncedAddress', 'is', null)
    .returning('id')
    .executeTakeFirst();
  if (!stopped) {
    return;
  }
  await setContactable(db, contactId, 'unsubscribed', {
    ...{ cause: 'bounce', bounce: reason },
    details: { email },
  });
}

/**
 * Someone with a new address gets email again, unless they unsubscribed themselves. Call this after
 * everything that can change the address of a contact, in the same transaction.
 */
export async function startAddress(db: Kysely<Database>, contactId: string) {
  const old = await db
    .selectFrom('contacts')
    .select('unsubscribedCause')
    .where('id', '=', contactId)
    .where('bouncedAddress', 'is not', null)
    .where(sql<boolean>`lower(email) is distinct from lower(bounced_address)`)
    .executeTakeFirst();
  if (!old) {
    return;
  }
  await db
    .updateTable('contacts')
    .set({ bouncedAddress: null, bouncedAt: null, bouncedReason: null })
    .where('id', '=', contactId)
    .execute();
  if (old.unsubscribedCause === 'bounce') {
    await setContactable(db, contactId, 'subscribed', { details: { reason: 'new-address' } });
  }
}

type Sent = Omit<BouncedEmail, 'id' | 'broadcastId' | 'bounce'> & { broadcastId: string | null };

const told = ({ broadcastId, ...sent }: Sent) => ({ ...sent, ...(broadcastId && { broadcastId }) });

const aboutEmail = (id: string, { emailId, name, version, broadcastId }: Sent): ContactChanges => ({
  email: {
    ...{ name, sent: id },
    ...(emailId && { id: emailId }),
    ...(version !== null && { version }),
  },
  ...(broadcastId && { broadcast: { id: broadcastId } }),
});

const past = (at?: Date) => sql<Date>`least(${at ?? null}::timestamptz, clock_timestamp())`;
