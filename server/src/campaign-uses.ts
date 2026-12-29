import { sql, type Kysely } from 'kysely';

import type { CampaignUse, Database } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';

/** Versions that are live or will be, or that still have contacts in them. */
const isUsed = sql<boolean>`(
  exists (select from campaigns where campaign_versions.id in (live_version, planned_version)) or exists (
    select from campaign_runs where version_id = campaign_versions.id and ended_at is null
  )
)`;

/** Refuses to delete something while a campaign that runs needs it. Use it in the transaction. */
export async function refuseWhileLive(db: Kysely<Database>, use: CampaignUse) {
  const version = await db
    .selectFrom('campaignVersions')
    .select('id')
    .where(sql<boolean>`uses @> ${JSON.stringify([use])}::jsonb`)
    .where(isUsed)
    // A campaign can also look at itself.
    .$if(use.type === 'campaign', (query) => query.where('campaignId', '!=', use.id))
    .limit(1)
    .executeTakeFirst();
  if (version) {
    throw fail(409, 'A campaign that is live uses this.', 'campaign-live');
  }
}
