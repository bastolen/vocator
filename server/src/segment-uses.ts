import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { allRules, type RuleGroup } from './rules.ts';
import { emailKinds } from './unsubscribing.ts';

/** The segments that a rule is about. */
export const segmentsIn = (rules: RuleGroup) =>
  allRules(rules).flatMap(({ on, value }) => (on === 'segment' ? (value as string[]) : []));

/** The other segments with a rule about this one. */
export const usersOf = async (db: Kysely<Database>, id: string) =>
  (
    await db
      .selectFrom('segments')
      .select(['id', 'name', 'rules'])
      .where('deletedAt', 'is', null)
      .orderBy('name')
      .execute()
  )
    .filter(({ rules }) => segmentsIn(rules).includes(id))
    .map(({ id, name }) => ({ id, name }));

/**
 * Rules point to other things, such as segments and emails, so only one change of rules goes at a time.
 * Two changes could otherwise make a circle together, or point to something that someone deletes.
 */
export const lockRules = (db: Kysely<Database>) =>
  sql`select pg_advisory_xact_lock(hashtext('segments.rules'))`.execute(db);

/** The emails that a rule is about. A kind of email is not one of them. */
export const emailsIn = (rules: RuleGroup) =>
  allRules(rules).flatMap(({ on, where }) =>
    (on.startsWith('email:') ? ((where?.email?.value as string[] | undefined) ?? []) : []).filter(
      (id) => !emailKinds.some((kind) => kind === id),
    ),
  );

/** The segments with a rule about this email. */
export const segmentsWithEmail = async (db: Kysely<Database>, id: string) =>
  (
    await db
      .selectFrom('segments')
      .select(['id', 'name', 'rules'])
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['name']))
      .execute()
  )
    .filter(({ rules }) => emailsIn(rules).includes(id))
    .map(({ id, name }) => ({ id, name }));

/** The segments with a rule about a contact field. With `option`, only about that option of it. */
export async function segmentsWithField(db: Kysely<Database>, name: string, option?: string) {
  const segments = await db
    .selectFrom('segments')
    .select(['id', 'name', 'rules'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  return segments
    .filter(({ rules }) =>
      allRules(rules).some(
        ({ on, value }) =>
          on === `contact:${name}` &&
          (option === undefined || (Array.isArray(value) && value.some((one) => one === option))),
      ),
    )
    .map(({ id, name }) => ({ id, name }));
}

/** The level IDs that rules are about. */
export const levelsIn = (rules: RuleGroup) =>
  allRules(rules).flatMap(({ on, value }) =>
    on.startsWith('level:') && Array.isArray(value) ? (value as string[]) : [],
  );

/** The names of the scores that rules are about, by their points or by their level. */
export const scoresIn = (rules: RuleGroup) =>
  allRules(rules).flatMap(({ on }) => /^(?:score|level):(.*)$/.exec(on)?.[1] ?? []);

/**
 * The segments with a rule about this score. With `levels`, only those about one of these levels of it.
 */
export async function segmentsWithScore(db: Kysely<Database>, name: string, levels?: string[]) {
  const segments = await db
    .selectFrom('segments')
    .select(['id', 'name', 'rules'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  return segments
    .filter(({ rules }) =>
      levels
        ? levelsIn(rules).some((level) => levels.includes(level))
        : scoresIn(rules).includes(name),
    )
    .map(({ id, name }) => ({ id, name }));
}

/**
 * Changes the numbers of a segment for one person who joins or leaves it between two updates. One that
 * is being updated now counts for itself.
 */
export const recount = (
  db: Kysely<Database>,
  contactId: string,
  change: 1 | -1,
  segmentId: string,
) =>
  sql`
    with contact as (
      select (email is not null)::int as email, (phone is not null)::int as phone
      from contacts where id = ${contactId}
    ), found as materialized (
      select id from segments where id = ${segmentId} for update skip locked
    ), changed as (
      update segments set
        people = greatest(people + ${change}::int, 0),
        with_email = greatest(with_email + ${change}::int * contact.email, 0),
        with_phone = greatest(with_phone + ${change}::int * contact.phone, 0)
      from contact, found where segments.id = found.id
      returning segments.id, segments.people
    )
    insert into segment_counts (segment_id, people, joined, "left")
    select id, people, ${change === 1 ? 1 : 0}::int, ${change === 1 ? 0 : 1}::int from changed`.execute(
    db,
  );

/** The same for contacts that someone deletes, in every segment that they are in. Call it before that. */
export const recountGone = (db: Kysely<Database>, contactIds: string[]) =>
  sql`
    with gone as (
      select segment_id, count(*) as people, count(email) as with_email, count(phone) as with_phone
      from segment_members join contacts on contacts.id = contact_id
      where contact_id = any(${contactIds}::uuid[])
      group by segment_id
    ), found as materialized (
      select id from segments where id in (select segment_id from gone)
      order by id for update skip locked
    ), changed as (
      update segments set
        people = greatest(segments.people - gone.people, 0),
        with_email = greatest(segments.with_email - gone.with_email, 0),
        with_phone = greatest(segments.with_phone - gone.with_phone, 0)
      from gone, found where segments.id = found.id and gone.segment_id = found.id
      returning segments.id, segments.people, gone.people as "left"
    )
    insert into segment_counts (segment_id, people, joined, "left")
    select id, people, 0, "left" from changed`.execute(db);

/** What the timeline of a contact keeps about joining or leaving a segment. */
export interface SegmentMove {
  segmentId: string;
  /** The name at that time, which stays when someone deletes the segment. */
  segment: string;
  cause: Cause;
  /** The rules gave the value of a sensitive field away then. */
  sensitive?: true;
}

/**
 * What made someone join or leave: an update that looked at the rules, a colleague, a colleague who
 * merged two contacts, an import, or a form that this person sent. Who that was is in the event. Something else that adds people gets a cause of its own here, and words in `timeline-words.ts`.
 */
export type Cause = 'rules' | 'user' | 'merge' | 'import' | 'form' | 'campaign';

export const movedDetails = (
  { id, name }: { id: string; name: string },
  sensitive: Set<string>,
  cause: Cause,
): SegmentMove => ({
  ...{ segmentId: id, segment: name, cause },
  ...(sensitive.has(id) && { sensitive: true }),
});

/** For a sensitive segment that goes away. Nobody can look up what its rules were after that. */
export async function hideMoves(db: Kysely<Database>, id: string) {
  await sql`
    update contact_events set details = details || '{"sensitive": true}'
    where kind in ('segment.joined', 'segment.left') and details ->> 'segmentId' = ${id}`.execute(
    db,
  );
  await sql`
    update contact_events set details = details - 'joined'
    where kind = 'campaign.started' and details #>> '{joined,id}' = ${id}`.execute(db);
}
