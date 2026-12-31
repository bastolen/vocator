import { sql, type Kysely } from 'kysely';

import { emails } from '@vocator/emails';
import type { Database } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { endRuns } from './campaign-ends.ts';
import { holdSegment, startPresent } from './campaign-segments.ts';
import type { Mail } from './mail.ts';
import { findPeople } from './notice-people.ts';
import { sure } from './sure.ts';

/** At which step a campaign paused by itself. */
export interface FailedStep {
  version: number;
  step: string;
  /** For how many runs it did not work in the last hour. */
  failed: number;
}
/** With `testMode`, it paused because test mode ended. */
export type PauseReason = FailedStep | { testMode: true };

/** A step has to fail for this many runs, and for more than half of them, before a campaign pauses. */
export const manyFailed = 20;
const within = sql`interval '1 hour'`;

interface At {
  id: string;
  campaignId: string;
  versionId: string;
  step: string;
}

/** Pauses a campaign when a step fails for many runs. What failed before someone continued does not count. */
export async function pauseWhenManyFail(db: Kysely<Database>, { campaignId, versionId, step }: At) {
  await db.transaction().execute(async (transaction) => {
    const campaign = await transaction
      .selectFrom('campaigns')
      .select(['name', 'pausedAt'])
      .select(sql<Date>`greatest(now() - ${within}, continued_at)`.as('since'))
      .where('id', '=', campaignId)
      .forUpdate()
      .executeTakeFirst();
    if (!campaign || campaign.pausedAt) {
      return;
    }
    const { name, since } = campaign;
    const { failed } = await transaction
      .selectFrom('campaignRuns')
      .select(sql<number>`count(*)::int`.as('failed'))
      .where('versionId', '=', versionId)
      .where('step', '=', step)
      .where('failedAt', '>', since)
      .where('endedAt', 'is', null)
      .executeTakeFirstOrThrow();
    if (failed < manyFailed) {
      return;
    }
    const { done } = await transaction
      .selectFrom('campaignRunSteps')
      .innerJoin('campaignRuns', 'campaignRuns.id', 'runId')
      .select(sql<number>`count(*)::int`.as('done'))
      .where('versionId', '=', versionId)
      .where('campaignRunSteps.step', '=', step)
      .where('at', '>', since)
      .where(sql<boolean>`not details ? 'skipped'`)
      .executeTakeFirstOrThrow();
    if (failed <= done) {
      return;
    }
    const { number } = await transaction
      .selectFrom('campaignVersions')
      .select('number')
      .where('id', '=', versionId)
      .executeTakeFirstOrThrow();
    const reason: FailedStep = { version: number, step, failed };
    await transaction
      .updateTable('campaigns')
      .set({ pausedAt: sql`now()`, pausedBy: null, pauseUntold: true })
      .set({ pauseReason: JSON.stringify(reason) })
      .where('id', '=', campaignId)
      .execute();
    const subject = { id: campaignId, name };
    await record(transaction, { kind: 'campaign.paused-itself', subject, details: { failed } });
  });
}

interface Tools {
  mail: Mail;
  publicUrl: string;
}

/** Emails whoever put it live that a campaign paused by itself. Says whether every email went out. */
export async function tellAboutPauses(db: Kysely<Database>, { mail, publicUrl }: Tools) {
  const paused = await db
    .selectFrom('campaigns')
    .innerJoin('campaignVersions', (join) =>
      join
        .onRef('campaignId', '=', 'campaigns.id')
        .on(sql<boolean>`number = (pause_reason ->> 'version')::int`),
    )
    .select(['campaigns.id', 'name', 'liveBy', 'language'])
    .select(sql<number>`(pause_reason ->> 'failed')::int`.as('failed'))
    .where('pauseUntold', '=', true)
    .where('pausedAt', 'is not', null)
    .execute();
  if (!paused.length) {
    return true;
  }
  if (!(await mail.canSend())) {
    return false;
  }
  let isTold = true;
  for (const { id, name: campaign, liveBy, language, failed } of paused) {
    try {
      const link = `${publicUrl}/auth/campaigns/${id}`;
      for (const { name, email } of await findPeople(db, liveBy)) {
        const message = await emails(language).campaignPaused({ name, campaign, failed, link });
        await mail.send({ to: email, ...message });
      }
      await db.updateTable('campaigns').set({ pauseUntold: false }).where('id', '=', id).execute();
    } catch (error) {
      isTold = false;
      console.error(`Could not send an email about the campaign ${campaign}.`, error);
    }
  }
  return isTold;
}

/** Puts live what was planned for now, and stops the campaigns that end now. */
export async function changeWhatIsDue(db: Kysely<Database>) {
  const due = await db
    .selectFrom('campaigns')
    .innerJoin('campaignVersions', 'campaignVersions.id', 'plannedVersion')
    .select(['campaigns.id', 'content'])
    .where('plannedFor', '<=', sql<Date>`now()`)
    .execute();
  for (const { id, content } of due) {
    await db.transaction().execute(async (transaction) => {
      await holdSegment(transaction, content.start);
      const campaign = await transaction
        .selectFrom('campaigns')
        .innerJoin('campaignVersions', 'campaignVersions.id', 'plannedVersion')
        .select(['campaigns.id', 'name', 'plannedVersion', 'plannedEndOlder', 'number', 'content'])
        .where('campaigns.id', '=', id)
        // Someone can have chosen another moment meanwhile.
        .where('plannedFor', '<=', sql<Date>`now()`)
        .forUpdate('campaigns')
        .executeTakeFirst();
      if (!campaign) {
        return;
      }
      const { name, plannedVersion, plannedEndOlder, number } = campaign;
      await transaction
        .updateTable('campaigns')
        .set({ liveVersion: plannedVersion, stoppedAt: null, ...noPlan })
        .where('id', '=', id)
        .execute();
      await startPresent(transaction, id, campaign.content.start);
      if (plannedEndOlder) {
        await endRuns(transaction, id, 'new-version', sure(plannedVersion));
      }
      const subject = { id, name };
      await record(transaction, {
        ...{ kind: 'campaign.live-planned', subject, details: { version: number } },
      });
    });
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
      .where('pausedAt', 'is', null);
  for (const { id } of await findOver(db).execute()) {
    await db.transaction().execute(async (transaction) => {
      const campaign = await findOver(transaction)
        .where('campaigns.id', '=', id)
        .forUpdate('campaigns')
        .executeTakeFirst();
      if (!campaign) {
        return;
      }
      await transaction
        .updateTable('campaigns')
        .set({ liveVersion: null, stoppedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      await record(transaction, { kind: 'campaign.ended', subject: { id, name: campaign.name } });
    });
  }
}

export const noPlan = { plannedVersion: null, plannedFor: null, plannedEndOlder: false };
export const noPause = { pausedAt: null, pausedBy: null, pauseReason: null, pauseUntold: false };
