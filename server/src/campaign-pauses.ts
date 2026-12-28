import type { Database } from '@vocator/plugin-kit/server'
import { sql, type Kysely } from 'kysely'
import { record } from './activity.ts'
import { endRuns } from './campaign-runs.ts'

/** At which step a campaign paused by itself. */
export interface PauseReason {
  version: number
  step: string
  /** For how many runs it did not work in the last hour. */
  failed: number
}

/** Puts live what was planned for now, and stops the campaigns that end now. */
export async function changeWhatIsDue(db: Kysely<Database>) {
  const due = await db
    .selectFrom('campaigns')
    .select('id')
    .where('plannedFor', '<=', sql<Date>`now()`)
    .execute()
  for (const { id } of due) {
    await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .innerJoin('campaignVersions', 'campaignVersions.id', 'plannedVersion')
        .select(['campaigns.id', 'name', 'plannedVersion', 'plannedEndOlder', 'number'])
        .where('campaigns.id', '=', id)
        // Someone can have chosen another moment meanwhile.
        .where('plannedFor', '<=', sql<Date>`now()`)
        .forUpdate('campaigns')
        .executeTakeFirst()
      if (!campaign) return
      const { name, plannedVersion, plannedEndOlder, number } = campaign
      await transaction
        .updateTable('campaigns')
        .set({ liveVersion: plannedVersion, stoppedAt: null, ...noPlan })
        .where('id', '=', id)
        .execute()
      if (plannedEndOlder) await endRuns(transaction, id, 'new-version', plannedVersion!)
      const subject = { id, name }
      await record(transaction, {
        ...{ kind: 'campaign.live-planned', subject, details: { version: number } },
      })
    })
  }
}

/** Stops the campaigns whose end date is over. What was kept during a pause still starts before that. */
export async function endWhatIsOver(db: Kysely<Database>) {
  const findOver = (db: Kysely<Database>) =>
    db
      .selectFrom('campaigns')
      .innerJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
      .select(['campaigns.id', 'name'])
      .where('endsAt', '<=', sql<Date>`now()`)
      .where('pausedAt', 'is', null)
  for (const { id } of await findOver(db).execute()) {
    await db.transaction().execute(async (transaction) => {
      const campaign = await findOver(transaction)
        .where('campaigns.id', '=', id)
        .forUpdate('campaigns')
        .executeTakeFirst()
      if (!campaign) return
      await transaction
        .updateTable('campaigns')
        .set({ liveVersion: null, stoppedAt: sql`now()` })
        .where('id', '=', id)
        .execute()
      await record(transaction, { kind: 'campaign.ended', subject: { id, name: campaign.name } })
    })
  }
}

export const noPlan = { plannedVersion: null, plannedFor: null, plannedEndOlder: false }
export const noPause = { pausedAt: null, pausedBy: null, pauseReason: null, pauseUntold: false }
