import { sql, type Kysely } from 'kysely';

import type { CampaignUse, Database } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';

/** Versions that are live or will be, or that still have contacts in them. */
const isUsed = sql<boolean>`(
  exists (select from campaigns where campaign_versions.id in (live_version, planned_version)) or exists (
    select from campaign_runs where version_id = campaign_versions.id and ended_at is null
  )
)`;

/** The campaigns that run and need this. */
export const liveWith = (db: Kysely<Database>, use: CampaignUse) =>
  db
    .selectFrom('campaigns')
    .innerJoin('campaignVersions', 'campaignId', 'campaigns.id')
    .select(['campaigns.id', 'name'])
    .distinctOn([sql`lower(name)`, 'campaigns.id'])
    .where(sql<boolean>`uses @> ${JSON.stringify([use])}::jsonb`)
    .where(isUsed)
    // A campaign can also look at itself.
    .$if(use.type === 'campaign', (query) => query.where('campaigns.id', '!=', use.id))
    .orderBy(sql`lower(name)`)
    .orderBy('campaigns.id')
    .execute();

/** Refuses to delete something while a campaign that runs needs it. Use it in the transaction. */
export async function refuseWhileLive(db: Kysely<Database>, use: CampaignUse) {
  if ((await liveWith(db, use)).length) {
    throw fail(409, 'A campaign that is live uses this.', 'campaign-live');
  }
}
