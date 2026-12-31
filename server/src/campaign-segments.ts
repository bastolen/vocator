import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { CampaignStart } from './campaign-content.ts';
import { sure } from './sure.ts';

/**
 * Someone who joins a segment only gets a line in `campaign_kept_starts` here, so an update of a large
 * segment never waits for a campaign. The command `campaign:run` starts the runs. The same person who
 * joined at the same moment always has the same `once`, so nobody starts twice for that.
 */
const once = sql`concat_ws(':', 'segment', member.segment_id, member.contact_id, extract(epoch from member.joined_at))`;

/** What comes with the run: the segment as it was called then, and when this person joined. */
const context = sql`jsonb_build_object('segment', jsonb_build_object(
  'id', segments.id, 'name', segments.name,
  'joined', to_char(member.joined_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
))`;

/**
 * Tells the campaigns that start with this segment who joined it: these contacts, or everyone who
 * joined at this moment. Give it the transaction in which they join, and call it after that.
 */
export const startJoined = (
  db: Kysely<Database>,
  segmentId: string,
  who: { contactIds: string[] } | { at: Date },
) =>
  sql`
    insert into campaign_kept_starts (campaign_id, contact_id, context, once)
    select campaigns.id, member.contact_id, ${context}, ${once}
    from segment_members member
    join segments on segments.id = member.segment_id and segments.deleted_at is null
    cross join campaigns
    -- The command can be a little later than the moment that someone planned.
    join campaign_versions version on version.id =
      case when planned_for <= now() then planned_version else live_version end
    where member.segment_id = ${segmentId}
      and version.content #>> '{start,segment}' = ${segmentId}
      and (version.ends_at is null or version.ends_at > now())
      and ${
        'at' in who
          ? sql`member.joined_at = ${who.at}`
          : sql`member.contact_id = any(${who.contactIds}::uuid[])`
      }
    on conflict do nothing`.execute(db);

/** Ends the runs of who is not in this segment any more, for the campaigns that want that. */
export async function endLeft(db: Kysely<Database>, segmentId: string) {
  const isOver = (table: string) => sql`
    ${sql.ref(`${table}.context`)} #>> '{segment,id}' = ${segmentId} and not exists (
      select from segment_members member
      where member.segment_id = ${segmentId} and member.contact_id = ${sql.ref(`${table}.contact_id`)}
    )`;
  const ends = sql`content #> '{start,endOnLeave}' = 'true'`;
  await sql`
    update campaign_runs run set ended_at = clock_timestamp(), reason = 'left-segment', due_at = null
    from campaign_versions version
    where version.id = run.version_id and ${ends} and run.ended_at is null
      and ${isOver('run')}`.execute(db);
  // They joined and left again before the command came by.
  await sql`
    delete from campaign_kept_starts kept
    using campaigns join campaign_versions version on version.id = live_version
    where campaigns.id = kept.campaign_id and ${ends} and ${isOver('kept')}`.execute(db);
}

/** Whoever is in the segment and would start: not again for the same joining, or not again at all. */
const present = (campaignId: string, start: CampaignStart & { type: 'segment' }) => sql`
  from segment_members member join segments on segments.id = member.segment_id and segments.deleted_at is null
  where member.segment_id = ${start.segment} and not exists (
    select from campaign_runs run where run.campaign_id = ${campaignId}
      and ${start.once ? sql`run.contact_id = member.contact_id` : sql`run.once = ${once}`}
  )`;

const startsNow = (start: CampaignStart) =>
  start.type === 'segment' && start.segment && !start.skipPresent ? start : undefined;

/** How many people start as soon as this goes live. */
export async function countPresent(db: Kysely<Database>, campaignId: string, start: CampaignStart) {
  const now = startsNow(start);
  if (!now) {
    return 0;
  }
  const { rows } = await sql<{ count: number }>`
    select count(*)::int as count ${present(campaignId, now)}`.execute(db);
  return sure(rows[0]).count;
}

/**
 * Nobody joins or leaves the segment until the end of the transaction, so nobody is forgotten. Call it
 * before anything else is locked, because an update of the segment also locks that first.
 */
export async function holdSegment(db: Kysely<Database>, start: CampaignStart) {
  const now = startsNow(start);
  if (now) {
    await sql`select from segments where id = ${now.segment} for share`.execute(db);
  }
}

/** Starts everyone who is in the segment already, in the transaction that puts the campaign live. */
export async function startPresent(db: Kysely<Database>, campaignId: string, start: CampaignStart) {
  const now = startsNow(start);
  if (!now) {
    return;
  }
  await sql`
    insert into campaign_kept_starts (campaign_id, contact_id, context, once)
    select ${campaignId}::uuid, member.contact_id, ${context}, ${once} ${present(campaignId, now)}
    on conflict do nothing`.execute(db);
}
