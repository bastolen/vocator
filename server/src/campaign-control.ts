import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { recordBy, type By } from './by.ts';
import type { RunCounts } from './campaign-live.ts';
import { noPause } from './campaign-pauses.ts';
import { fail } from './errors.ts';

/** What a colleague and an app can do with a campaign that runs. Give each a transaction. */

export async function pause(transaction: Kysely<Database>, id: string, by: By) {
  const { name, liveVersion, pausedAt } = await findToChange(transaction, id);
  if (pausedAt) {
    return;
  }
  const [counts] = await countRuns(transaction, id);
  if (!liveVersion && !counts?.runsNow) {
    throw fail(409, 'Nothing happens in this campaign.', 'campaign-not-live');
  }
  await transaction
    .updateTable('campaigns')
    .set({ pausedAt: sql`now()`, pausedBy: by.userId ?? null })
    .where('id', '=', id)
    .execute();
  await recordBy(transaction, by, 'campaign.paused', { id, name });
}

export async function goOn(
  transaction: Kysely<Database>,
  id: string,
  { waitLonger, startKept }: { waitLonger: boolean; startKept: boolean },
  by: By,
) {
  const { name, pausedAt } = await findToChange(transaction, id);
  if (!pausedAt) {
    return;
  }
  const longer = (column: 'due_at' | 'failing_since') =>
    sql<Date>`${sql.ref(column)} + (now() - ${pausedAt}::timestamptz)`;
  await transaction
    .updateTable('campaignRuns')
    // Trying again for a day does not count the pause either.
    .set({ failingSince: longer('failing_since') })
    .$if(waitLonger, (query) =>
      query.set({
        dueAt: sql`case when due_at > ${pausedAt}::timestamptz then ${longer('due_at')} else due_at end`,
      }),
    )
    .where('campaignId', '=', id)
    .where('endedAt', 'is', null)
    .execute();
  if (!startKept) {
    await transaction
      .deleteFrom('campaignKeptStarts')
      .where('campaignId', '=', id)
      // Who joined a segment right before the pause would have started too.
      .where('at', '>', pausedAt)
      .execute();
  }
  await transaction
    .updateTable('campaigns')
    .set({ ...noPause, continuedAt: sql`now()` })
    .where('id', '=', id)
    .execute();
  await recordBy(transaction, by, 'campaign.continued', { id, name });
}

/** Ends the runs of one person, and what was kept of them during a pause. Gives how many runs. */
export async function endRunsOf(transaction: Kysely<Database>, id: string, contactId: string) {
  await findToChange(transaction, id);
  await transaction
    .deleteFrom('campaignKeptStarts')
    .where('campaignId', '=', id)
    .where('contactId', '=', contactId)
    .execute();
  const ended = await transaction
    .updateTable('campaignRuns')
    .set({ endedAt: sql`clock_timestamp()`, reason: 'app', dueAt: null })
    .where('campaignId', '=', id)
    .where('contactId', '=', contactId)
    .where('endedAt', 'is', null)
    .returning('id')
    .execute();
  return ended.length;
}

/** Nobody else changes it until the end of the transaction. */
export const findToChange = async (transaction: Kysely<Database>, id: string) => {
  const campaign = await transaction
    .selectFrom('campaigns')
    .select(['name', 'liveVersion', 'plannedVersion', 'pausedAt'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!campaign) {
    throw noCampaign();
  }
  return campaign;
};

const noCampaign = () => fail(404, 'This campaign does not exist.', 'no-campaign');

export type Counted = RunCounts & { version: string | null };

/** Counts the runs of a campaign together, or for each version. */
export async function countRuns(db: Kysely<Database>, id: string, by?: 'version') {
  const { rows } = await sql<Counted>`
    select ${by ? sql`version_id` : sql`null`} as version,
      count(contact_id)::int as runs, count(distinct contact_id)::int as people,
      count(*) filter (where ended_at is null)::int as runs_now,
      count(distinct contact_id) filter (where ended_at is null)::int as people_now,
      count(*) filter (where ended_at is null and failed)::int as failed,
      count(entry_id)::int as spam,
      count(entry_id) filter (where ended_at is null)::int as spam_now
    from campaign_runs where campaign_id = ${id} group by 1`.execute(db);
  return rows;
}
