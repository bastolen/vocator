import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { startJoined } from './campaign-segments.ts';
import { notAllowed } from './permissions.ts';
import { findClosed, noSegment, sensitiveSegments } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { movedDetails } from './segment-uses.ts';
import { sure } from './sure.ts';

/**
 * The segment that everyone in an import goes to, if this person may add people to it. With `lock`,
 * an update of the segment waits, because it would otherwise not see who is just being added.
 */
export async function segmentToFill(
  db: Kysely<Database>,
  user: User,
  plugins: PluginRules,
  id: string | undefined,
  lock = false,
) {
  if (!user.may('segments.edit')) {
    throw notAllowed();
  }
  const segment =
    id &&
    (await db
      .selectFrom('segments')
      .select(['id', 'name'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .$if(lock, (query) => query.forUpdate())
      .executeTakeFirst());
  if (!segment) {
    throw noSegment();
  }
  if ((await findClosed(db, user, plugins)).has(id)) {
    throw notAllowed();
  }
  return segment;
}

interface From {
  segment: { id: string; name: string };
  plugins: PluginRules;
  userId: string;
  import: { id: string; name: string };
  since: Date;
}

/**
 * Adds people from an import to a segment, as if someone did it by hand, so the rules do not take them
 * out again. Who was taken out by hand stays out. Gives how many people joined.
 */
export async function addToSegment(
  db: Kysely<Database>,
  contactIds: string[],
  { segment, plugins, userId, import: from, since }: From,
) {
  if (!contactIds.length) {
    return 0;
  }
  const sensitive = await sensitiveSegments(db, plugins);
  const details = JSON.stringify({ ...movedDetails(segment, sensitive, 'import'), import: from });
  const { rows } = await sql<{
    joined: number;
    withEmail: number;
    withPhone: number;
    contactIds: string[] | null;
  }>`
    with people as (
      select id, email, phone from contacts
      where id = any(${contactIds}::uuid[]) and known and not exists (
        select from segment_choices
        where segment_id = ${segment.id} and contact_id = contacts.id and not included
      )
    ), chosen as (
      insert into segment_choices (segment_id, contact_id, included, chosen_by)
      select ${segment.id}, id, true, ${userId}::uuid from people
      on conflict do nothing
    ), added as (
      insert into segment_members (segment_id, contact_id)
      select ${segment.id}, id from people
      on conflict do nothing
      returning contact_id
    ), moved as (
      insert into contact_events (contact_id, at, kind, user_id, user_name, details)
      select contact_id, clock_timestamp(), 'segment.joined', ${userId}::uuid,
        (select name from users where id = ${userId}), ${details}::jsonb
      from added
    )
    select count(*)::int as joined, count(email)::int as with_email, count(phone)::int as with_phone,
      array_agg(contact_id) as contact_ids
    from added join people on people.id = contact_id`.execute(db);
  const { joined, withEmail, withPhone, contactIds: added } = sure(rows[0]);
  if (!added) {
    return 0;
  }
  await sql`
    with changed as (
      update segments set people = people + ${joined}::int,
        with_email = with_email + ${withEmail}::int, with_phone = with_phone + ${withPhone}::int
      where id = ${segment.id} returning people
    ), same as (
      -- One line for the whole import, because a large one has thousands of parts.
      update segment_counts set people = changed.people, joined = joined + ${joined}::int,
        at = clock_timestamp()
      from changed
      where segment_id = ${segment.id} and at >= ${since} and "left" = 0
        and at = (select max(at) from segment_counts where segment_id = ${segment.id})
      returning at
    )
    insert into segment_counts (segment_id, people, joined, "left")
    select ${segment.id}, people, ${joined}::int, 0 from changed
    where not exists (select from same)`.execute(db);
  await startJoined(db, segment.id, { contactIds: added });
  return joined;
}
