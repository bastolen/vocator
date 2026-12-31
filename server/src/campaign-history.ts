import type { Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import {
  formOf,
  type EventType,
  type CampaignContent,
  type CampaignStep,
} from './campaign-content.ts';
import type { EndReason } from './campaign-ends.ts';
import type { EventName } from './campaign-event-fields.ts';
import { allSteps } from './campaign-paths.ts';
import type { Context, StepDetails } from './campaign-runs.ts';
import { rulesOf } from './campaign-waits.ts';
import { maySeeSensitive, readFields } from './contact-fields.ts';
import { findClosed } from './rule-access.ts';
import { readSubjects, type PluginRules } from './rule-query.ts';
import { allRules, comparedWith, type RuleGroup } from './rules.ts';
import { scoresIn, segmentsIn } from './segment-uses.ts';

/** What someone sees of a step. */
export type ShownStep = Pick<CampaignStep, 'id' | 'type' | 'name' | 'kind' | 'settings' | 'paths'>;

/** A step that was done, for the timeline of a contact. */
export interface StepDone extends Pick<
  StepDetails,
  'status' | 'problem' | 'skipped' | 'started' | 'told'
> {
  at: Date;
  /** Nothing when the step is gone. */
  step?: ShownStep;
  path?: string;
  /** The path would give away the value of a sensitive field. */
  hidden?: true;
}

export interface RunShown {
  campaign: string;
  version: number;
  form?: string;
  /** What another system could send with the start. */
  names?: EventName[];
  endedAt: Date | null;
  reason: EndReason | null;
  /** The rules that ended it early. */
  exit?: RuleGroup;
  /** Those rules would give the value of a sensitive field away. */
  exitHidden?: true;
  /** It stays at a step that does not work. */
  failed: boolean;
  /** It is at the end of a path, and stays there. */
  isAtEnd: boolean;
  steps: StepDone[];
}

/** What the runs of a contact did, for who may see campaigns. Waiting is not in it. */
export async function readRuns(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  ids: string[],
  rules: PluginRules,
) {
  const shown = new Map<string, RunShown>();
  if (!ids.length || !user.may('campaigns.view')) {
    return shown;
  }
  const runs = await db
    .selectFrom('campaignRuns')
    .innerJoin('campaignVersions', 'campaignVersions.id', 'versionId')
    .select(['campaignRuns.id', 'campaignRuns.campaignId', 'number', 'content', 'context'])
    .select(['endedAt', 'reason', 'exitRule', 'failed', 'step'])
    .where('campaignRuns.id', 'in', ids)
    .execute();
  if (!runs.length) {
    return shown;
  }
  const done = Map.groupBy(
    await db
      .selectFrom('campaignRunSteps')
      .selectAll()
      .where('runId', 'in', ids)
      .orderBy('at')
      .execute(),
    ({ runId }) => runId,
  );
  const isClosed = await closedRules(db, user, rules);
  for (const { id, campaignId, number, content, context, step: now, ...run } of runs) {
    const steps = new Map(allSteps(content.steps).map((step) => [step.id, step]));
    shown.set(id, {
      ...{ campaign: campaignId, version: number, form: formOf(content.start) },
      ...namesFrom(context),
      ...{ endedAt: run.endedAt, reason: run.reason, failed: run.failed },
      ...(run.reason === 'exit' &&
        exitOf(content, run.exitRule, (rules) => isClosed(rules, context))),
      isAtEnd: !run.endedAt && !now,
      steps: (done.get(id) ?? []).flatMap(({ step: id, at, path, details }): StepDone[] => {
        const step = steps.get(id);
        if (step?.type === 'wait') {
          return [];
        }
        const { status, problem, skipped, started, told } = details;
        const hidden = Boolean(step && rulesOf(step).some((rules) => isClosed(rules, context)));
        return [
          {
            ...{ at, status, problem, skipped, started, told },
            ...(step && { step: withoutSteps(hidden ? { ...step, settings: {} } : step) }),
            ...(hidden ? { hidden } : path !== null && { path }),
          },
        ];
      }),
    });
  }
  return shown;
}

/** The names of what another system sent with the start. */
export const namesFrom = ({ given }: Context): { names?: EventName[] } =>
  given?.start === 'event'
    ? {
        names: Object.entries(given.types).map(([name, type]) => ({
          ...{ name, type: type as EventType },
        })),
      }
    : {};

/** With one rule that was enough, only that one. */
export function exitOf(
  { exits }: CampaignContent,
  index: number | null,
  isClosed: (rules: RuleGroup) => boolean,
): Pick<RunShown, 'exit' | 'exitHidden'> {
  if (!exits) {
    return {};
  }
  const rule = index === null ? undefined : exits.rules[index];
  const exit: RuleGroup = rule ? { match: 'all', rules: [rule] } : exits;
  return isClosed(exit) ? { exitHidden: true } : { exit };
}

/** The names of the paths are needed, and what comes after them is not. */
export const withoutSteps = ({
  id,
  type,
  name,
  kind,
  settings,
  paths,
}: CampaignStep): ShownStep => ({
  ...{ id, type, name, kind, settings },
  paths: paths?.map(({ id }) => ({ id, steps: [] })),
});

/** Whether who takes a path says something about a contact that this person may not know. */
export async function closedRules(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
) {
  const seesScores = user.may('scores.view');
  /** Which path someone took can say what their score is. */
  const isAboutScore = (rules: RuleGroup) => !seesScores && scoresIn(rules).length > 0;
  if (maySeeSensitive(user)) {
    return isAboutScore;
  }
  const segments = await findClosed(db, user, plugins);
  const subjects = await readSubjects(db, plugins);
  const hidden = new Set(subjects.filter(({ sensitive }) => sensitive).map(({ on }) => on));
  const known = await readFields(db);
  // A field that was deleted can have been sensitive.
  const open = new Set(known.filter(({ sensitive }) => !sensitive).map(({ name }) => name));
  const standard = ['email', 'first_name', 'last_name', 'phone', 'external_id'];
  const isHidden = (field: string) => !standard.includes(field) && !open.has(field);
  const isAbout = (on: string, { entry }: Context) => {
    if (on.startsWith('contact:')) {
      return isHidden(on.slice('contact:'.length));
    }
    if (!on.startsWith('entry:')) {
      return hidden.has(on);
    }
    const field = entry?.fields[on.slice('entry:'.length)];
    return field !== undefined && isHidden(field);
  };
  return (rules: RuleGroup, context: Context) =>
    isAboutScore(rules) ||
    segmentsIn(rules).some((id) => segments.has(id)) ||
    allRules(rules).some((rule) =>
      [rule.on, comparedWith(rule)].some((on) => on !== undefined && isAbout(on, context)),
    );
}
