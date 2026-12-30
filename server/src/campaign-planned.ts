import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import {
  formOf,
  type CampaignContent,
  type CampaignStep,
  type UntilSettings,
} from './campaign-content.ts';
import type { EventName } from './campaign-event-fields.ts';
import { closedRules, namesFrom, withoutSteps, type ShownStep } from './campaign-history.ts';
import { allSteps, waysOf } from './campaign-paths.ts';
import type { Context } from './campaign-runs.ts';
import { fieldsOfTime, momentOf } from './campaign-time.ts';
import { limitOf, rulesOf } from './campaign-waits.ts';
import type { PluginRules } from './rule-query.ts';

/** Nobody is in more campaigns at the same time than this. */
const mostRuns = 100;

/**
 * How the next step is doing. `waiting` goes on earlier when something happens, `full` is for someone who
 * got enough marketing emails, and `retry` is for a step that did not work and is tried again.
 */
export const plannedStates = [
  ...(['planned', 'waiting', 'full', 'retry'] as const),
  ...(['paused', 'failed', 'hidden'] as const),
] as const;
export type PlannedState = (typeof plannedStates)[number];

/** The next step of a contact in a campaign. */
export interface PlannedStep {
  type: 'campaign';
  run: string;
  campaign: { id: string; name: string };
  version: number;
  state: PlannedState;
  /** Nothing happens until someone continues the campaign, whatever the state is. */
  paused: boolean;
  /** Since when the step does not work, for `retry` and `failed`. */
  failingSince?: Date;
  /** When Vocator expects it. For `waiting`, that is the latest moment. */
  at: Date | null;
  /** The moment would give the value of a sensitive field away. */
  timeHidden?: true;
  /** Nothing when it would give the value of a sensitive field away. */
  step: ShownStep | null;
  /** The step with the email that this one waits for. */
  about?: ShownStep;
  form?: string;
  /** What another system could send with the start. */
  names?: EventName[];
}

interface Tools {
  rules: PluginRules;
  timeZone: () => Promise<string>;
  /** When it is the turn of someone who comes at a step then. */
  momentFor: (
    db: Kysely<Database>,
    step: CampaignStep,
    contactId: string | null,
    context: Context,
    from: Date,
  ) => Promise<Date>;
}

export type ReadPlannedSteps = ReturnType<typeof createPlanned>;

export function createPlanned({ rules, timeZone, momentFor }: Tools) {
  /** The step that comes after every wait, and when someone gets there. */
  async function findNext(
    db: Kysely<Database>,
    { steps }: CampaignContent,
    { step: at, dueAt, since, contactId, context }: Place,
  ) {
    const ways = waysOf(steps);
    let way = ways.get(at);
    let from = since;
    let due = dueAt ?? new Date();
    const fields = way ? fieldsOfTime(way.step) : [];
    while (way?.step.type === 'wait') {
      way = way.next === undefined ? undefined : ways.get(way.next);
      fields.push(...(way ? fieldsOfTime(way.step) : []));
      // Whoever could go on already does that now.
      from = new Date(Math.max(due.getTime(), Date.now()));
      due = way ? await momentFor(db, way.step, contactId, context, from) : from;
    }
    if (way?.step.type === 'until') {
      const limit = limitOf(way.step.settings as unknown as UntilSettings);
      const latest = momentOf(limit, { from, timeZone: await timeZone() });
      // Someone can have made the wait longer after a pause.
      due = latest > due ? latest : due;
    }
    return way && { step: way.step, due, fields };
  }

  /** What is going to happen with a contact in campaigns. */
  return async function readPlanned(
    db: Kysely<Database>,
    user: Pick<User, 'may'>,
    contactId: string,
  ): Promise<PlannedStep[]> {
    const runs = await db
      .selectFrom('campaignRuns')
      .innerJoin('campaigns', 'campaigns.id', 'campaignRuns.campaignId')
      .innerJoin('campaignVersions', 'campaignVersions.id', 'versionId')
      .select(['campaignRuns.id as run', 'campaigns.id', 'name', 'number', 'content'])
      .select(['context', 'step', 'dueAt', 'fullUntil', 'failingSince', 'failed', 'pausedAt'])
      .select(
        sql<
          string[]
        >`array(select step from campaign_run_steps where run_id = campaign_runs.id)`.as('done'),
      )
      .select(
        sql<Date>`coalesce(
          (select max(at) from campaign_run_steps where run_id = campaign_runs.id), started_at
        )`.as('since'),
      )
      .where('contactId', '=', contactId)
      .where('endedAt', 'is', null)
      // At the end of a path, nothing comes any more.
      .where('step', 'is not', null)
      .orderBy('dueAt')
      .orderBy('campaignRuns.id')
      .limit(mostRuns)
      .$narrowType<{ step: string }>()
      .execute();
    if (!runs.length) {
      return [];
    }
    const isClosed = await closedRules(db, user, rules);
    const planned: PlannedStep[] = [];
    for (const { run, id, name, number, content, done, ...now } of runs) {
      const next = await findNext(db, content, { ...now, contactId });
      if (!next) {
        continue;
      }
      const { step, due, fields } = next;
      const { context } = now;
      const common = {
        ...{ type: 'campaign' as const, run, campaign: { id, name }, version: number },
        paused: !!now.pausedAt,
      };
      // Whoever still waits for something does not have it yet, which also says something about them.
      const passed = step.type === 'until' ? [...done, step.id] : done;
      const isHidden = allSteps(content.steps).some(
        (step) =>
          passed.includes(step.id) && rulesOf(step).some((rules) => isClosed(rules, context)),
      );
      if (isHidden) {
        planned.push({ ...common, state: 'hidden', at: null, step: null });
        continue;
      }
      const state = stateOf(step, now);
      const about = allSteps(content.steps).find(({ id }) => id === step.settings.step);
      const timeHidden = fields.some((on) =>
        isClosed({ match: 'all', rules: [{ on, is: 'filled' }] }, context),
      );
      const hasNoTime = timeHidden || state === 'paused' || state === 'failed';
      planned.push({
        ...{ ...common, state, step: withoutSteps(step), form: formOf(content.start) },
        ...(about && { about: withoutSteps(about) }),
        ...namesFrom(context),
        at: hasNoTime ? null : state === 'full' ? now.fullUntil : due,
        ...(timeHidden && { timeHidden }),
        ...((state === 'retry' || state === 'failed') &&
          now.failingSince && { failingSince: now.failingSince }),
      });
    }
    return planned;
  };
}

interface Place {
  step: string;
  dueAt: Date | null;
  /** Since when they are at that step. */
  since: Date;
  contactId: string;
  context: Context;
}

function stateOf(
  { type }: CampaignStep,
  {
    failed,
    pausedAt,
    fullUntil,
    failingSince,
  }: Record<'pausedAt' | 'fullUntil' | 'failingSince', Date | null> & { failed: boolean },
): PlannedState {
  if (failed) {
    return 'failed';
  }
  if (pausedAt) {
    return 'paused';
  }
  if (fullUntil) {
    return 'full';
  }
  if (failingSince) {
    return 'retry';
  }
  return type === 'until' ? 'waiting' : 'planned';
}
