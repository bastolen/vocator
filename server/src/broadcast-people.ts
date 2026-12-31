import { sql, type Kysely, type SqlBool } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { findApp } from './app-rights.ts';
import type { AppName } from './contact-events.ts';
import { reachedLimit, type ReachedAt } from './email-limit.ts';
import { findUser } from './permissions.ts';
import type { EmailSource } from './sending.ts';
import { sure } from './sure.ts';
import { isTestAddressIn } from './test-mode.ts';
import type { EmailKind } from './unsubscribing.ts';

/** Who sends it, because not everyone may reach every contact. */
type Reader = Pick<User, 'reach'>;

/** Who a broadcast is for. */
export interface Audience {
  emailId: string;
  kind: EmailKind;
  /** The segments, and those that are left out. */
  segments: string[];
  without: string[];
  /** Whether people who already got this email get it once more. */
  again: boolean;
  /** Who got this many marketing emails gets no more for now. */
  limit?: ReachedAt;
  /**
   * Who can get email in test mode, only to count them. Sending adds the others too, so that their
   * timeline says what happened.
   */
  testAddresses?: string[];
}

/** Why someone in the segments does not get it. The first one that fits counts. */
export const skipReasons = [
  ...([
    'without',
    'hidden',
    'no-address',
    'blocked',
    'bounced',
    'unsubscribed',
    'got',
    'limit',
    'test-mode',
  ] as const),
] as const;
export type SkipReason = (typeof skipReasons)[number];

export interface AudienceCount {
  /** How many people get it. */
  people: number;
  skipped: Partial<Record<SkipReason, number>>;
  /** Counting took too long, so these are estimates. */
  isEstimate: boolean;
}

/** How long an exact count may take, in milliseconds. */
const patience = 1000;
/** About how many contacts an estimate looks at. */
const sampleSize = 20_000;

/** The reason that someone does not get it, or null when they do. It goes with `contacts`. */
export const reasonFor = (
  { emailId, kind, without, again, limit, testAddresses }: Audience,
  user: Reader,
) => sql<SkipReason | null>`
  case
    when exists (
      select from segment_members left_out
      where left_out.contact_id = contacts.id and left_out.segment_id = any(${without}::uuid[])
    ) then 'without'
    when (${user.reach('contacts.view', 'contacts.ownerId')}) is not true then 'hidden'
    when contacts.email is null then 'no-address'
    when contacts.blocked_at is not null then 'blocked'
    when contacts.bounced_at is not null then 'bounced'
    when ${kind === 'marketing'} and contacts.unsubscribed_at is not null then 'unsubscribed'
    when ${!again} and exists (
      select from sent_emails got
      where got.contact_id = contacts.id and got.email_id = ${emailId}
        and got.status in ('waiting', 'sending', 'sent', 'unclear')
    ) then 'got'
    when ${kind === 'marketing' && limit ? reachedLimit(sql`contacts.id`, limit) : sql`false`} then 'limit'
    when ${testAddresses ? sql`not ${isTestAddressIn(sql`contacts.email`, testAddresses)}` : sql`false`} then 'test-mode'
  end`;

/** Whether a contact is in one of the segments. Someone in more of them counts once. */
const isIn = ({ segments }: Audience) => sql<SqlBool>`exists (
  select from segment_members member
  where member.contact_id = contacts.id and member.segment_id = any(${segments}::uuid[])
)`;

/** Without a word from the page for so long, nobody is sending from it any more. */
const mostSilence = 60;

/** Pauses what was being sent from a page that is closed now. */
export const pauseClosed = (db: Kysely<Database>) =>
  db
    .updateTable('broadcasts')
    .set({ status: 'paused', problem: 'closed' })
    .where('way', '=', 'browser')
    .where('status', 'in', ['planned', 'sending'])
    .where('seenAt', '<', sql<Date>`now() - ${mostSilence} * interval '1 second'`)
    .execute();

/** The user or the app that sends a broadcast, or nothing when they may not do that any more. */
export async function senderOf(
  db: Kysely<Database>,
  { userId, app }: { userId: string | null; app: AppName | null },
) {
  // Their role can be another one by now, and so can what the app may do.
  const user = app
    ? await findApp(db, app.id, userId)
    : userId
      ? await findUser(db, userId)
      : undefined;
  const needed = ['emails.broadcast', 'segments.view', 'contacts.view'];
  return user && needed.every((permission) => user.may(permission)) ? user : undefined;
}

interface Row {
  reason: SkipReason | null;
  count: string;
}

/** Counts who gets it and who does not. Only numbers, never who that is. */
export async function countAudience(
  db: Kysely<Database>,
  audience: Audience,
  user: Reader,
): Promise<AudienceCount> {
  try {
    const rows = await db.transaction().execute(async (transaction) => {
      const most = String(patience);
      await sql`select set_config('statement_timeout', ${most}, true)`.execute(transaction);
      return (
        await sql<Row>`
          select ${reasonFor(audience, user)} as reason, count(*) from contacts
          where ${isIn(audience)} group by 1`.execute(transaction)
      ).rows;
    });
    return toCount(rows, 1);
  } catch (error) {
    // PostgreSQL stopped, because it took too long.
    if ((error as { code?: string }).code !== '57014') {
      throw error;
    }
    return estimate(db, audience, user);
  }
}

/** Looks at a part of all contacts, always the same one, and assumes that the rest is alike. */
export async function estimate(db: Kysely<Database>, audience: Audience, user: Reader) {
  const { rows: sizes } = await sql<{ size: number }>`
    select greatest(reltuples, 1)::float8 as size from pg_class
    where oid = 'contacts'::regclass`.execute(db);
  const part = Math.min(1, sampleSize / sure(sizes[0]).size);
  const { rows } = await sql<Row>`
    select ${reasonFor(audience, user)} as reason, count(*)
    from contacts tablesample system (${part * 100}) repeatable (1)
    where ${isIn(audience)} group by 1`.execute(db);
  return { ...toCount(rows, 1 / part), isEstimate: true };
}

function toCount(rows: Row[], times: number): AudienceCount {
  const count: AudienceCount = { people: 0, skipped: {}, isEstimate: false };
  for (const { reason, count: found } of rows) {
    const number = times === 1 ? Number(found) : roundOff(Number(found) * times);
    if (reason) {
      count.skipped[reason] = number;
    } else {
      count.people = number;
    }
  }
  return count;
}

/** An estimate with more digits than two would only look exact. */
const roundOff = (number: number) => Number(number.toPrecision(2));

/** Lets everyone who gets it wait for their email. Gives how many that are, and how many had enough. */
export async function addPeople(
  db: Kysely<Database>,
  audience: Audience,
  user: Reader,
  {
    id,
    name,
    userId,
    app,
  }: { id: string; name: string; userId: string | null; app: AppName | null },
) {
  const source: EmailSource = { type: 'broadcast', id, userId, ...(app && { app }) };
  // The code is as long as the others, and just as impossible to guess.
  const { rows } = await sql<{ total: number; limited: number }>`
    with found as materialized (
      select contacts.id, ${reasonFor(audience, user)} as reason
      from contacts where ${isIn(audience)}
    ), added as (
      insert into sent_emails (contact_id, email_id, name, code, source, broadcast_id)
      select found.id, ${audience.emailId}, ${name},
        left(translate(encode(sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())),
          'base64'), '+/=', '-_'), 32),
        ${JSON.stringify(source)}::jsonb, ${id}
      from found where reason is null
      returning 1
    )
    select (select count(*) from added)::int as total,
      (select count(*) from found where reason = 'limit')::int as limited`.execute(db);
  return sure(rows[0]);
}
