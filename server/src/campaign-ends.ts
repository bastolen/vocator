import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';

/** Ends the runs of a campaign that are not done, or only those of other versions than this one. */
export const endRuns = (
  db: Kysely<Database>,
  campaignId: string,
  reason: EndReason,
  except?: string,
) =>
  db
    .updateTable('campaignRuns')
    .set({ endedAt: sql`clock_timestamp()`, reason, dueAt: null })
    .where('campaignId', '=', campaignId)
    .where('endedAt', 'is', null)
    .$if(except !== undefined, (query) => query.where('versionId', '!=', sure(except)))
    .execute();

/**
 * Why a run ended: at the end of a path, at a step, or because someone stopped it. `failed` is for one
 * that someone ended because a step did not work.
 */
export type EndReason =
  | 'end'
  | 'leave'
  | 'exit'
  | 'not-spam'
  | 'left-segment'
  | 'stopped'
  | 'new-version'
  | 'failed'
  /** An app ended it through the API. */
  | 'app'
  /** Someone took this person out of the campaign. */
  | 'taken-out';
