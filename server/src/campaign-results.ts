import type { Router } from 'express';
import { sql, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import type { CampaignContent } from './campaign-content.ts';
import type { EndReason } from './campaign-ends.ts';
import { closedRules, readRuns, type RunShown } from './campaign-history.ts';
import { allSteps } from './campaign-paths.ts';
import type { Context } from './campaign-runs.ts';
import { rulesOf } from './campaign-waits.ts';
import { noContact, titleOf } from './contacts.ts';
import { fail } from './errors.ts';
import type { PluginRules } from './rule-query.ts';
import { sure } from './sure.ts';

/** Nobody looks through more runs of one person than this. */
const mostRuns = 100;

const Id = z.object({ id: z.uuid() });
const OneContact = Id.extend({ contact: z.uuid() });
const Which = z.object({
  version: z.coerce.number().int().min(1).optional(),
  /** Only the runs that started in these last days. */
  days: z.enum(['7', '30', 'all']).default('all'),
});
const Filter = Which.extend({
  /** Only who is at this step now. */
  step: z.string().max(100).optional(),
  /** Only who is still in it. */
  now: z.stringbool().default(false),
  /** A longer list is always the whole list, so nobody is in it twice after a change. */
  limit: z.coerce.number().int().min(1).max(10_000).default(25),
});

/** What the runs did at one step. */
export interface StepResults {
  /** How many runs did it. */
  done: number;
  /** How many are there now, without those that stay because it does not work. */
  waiting: number;
  /** How many of those wait because they got enough marketing emails. */
  full: number;
  failed: number;
  /** How many took each path, by its id. */
  paths: Record<string, number>;
}

/** What people did with the email of a step. */
export interface StepEmail {
  sent: number;
  notSent: number;
  /** Test mode held them back. */
  test: number;
  /** In how many of them clicks count, and opens of people. */
  followsClicks: number;
  followsOpens: number;
  clicked: number;
  opened: number;
  unsubscribed: number;
}

/** How many runs left, why, and after which step. */
export interface Left {
  reason: EndReason;
  /** Nothing when they left before the first step. */
  step: string | null;
  runs: number;
}

export interface CampaignResults {
  /** Without those of suspected spam. */
  runs: number;
  people: number;
  runsNow: number;
  /** On the route of suspected spam. */
  spam: number;
  spamNow: number;
  /** They did every step, and stay in the campaign. */
  atEnd: number;
  steps: Record<string, StepResults>;
  emails: Record<string, StepEmail>;
  left: Left[];
}

/** Someone in a campaign, and where. */
export interface RunPerson {
  run: string;
  /** Nothing when this person may not see the contact. */
  contact: { id: string; name: string } | null;
  /** On the route of suspected spam, which has no contact. */
  entry: { id: string; form: string } | null;
  version: number;
  startedAt: Date;
  endedAt: Date | null;
  reason: EndReason | null;
  step: string | null;
  /** Where they are would give the value of a sensitive field away. */
  hidden?: true;
  /** Since when they are at that step. */
  since: Date;
  /** When they go on. A step that does not work has no such moment. */
  dueAt: Date | null;
  /** They wait until then because they got enough marketing emails. */
  fullUntil: Date | null;
  failed: boolean;
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  rules: PluginRules;
}

/** What came of a campaign, at `/auth/api/campaigns/<id>/results`. */
export function addResultRoutes(router: Router, { db, allow, rules }: Options) {
  router.get('/:id/results', allow('campaigns.view'), async ({ params, query }, response) => {
    const { id } = Id.parse(params);
    await check(db, id);
    response.json(await readResults(db, { ...Which.parse(query), id }));
  });

  router.get(
    '/:id/people',
    allow('campaigns.view'),
    allow('contacts.view'),
    async ({ params, query, user }, response) => {
      const { id } = Id.parse(params);
      await check(db, id);
      const { limit, ...filter } = Filter.parse(query);
      // One more than fits, to know whether there are others.
      const people = await listPeople(db, user, rules, { ...filter, id, limit: limit + 1 });
      response.json({ people: people.slice(0, limit), more: people.length > limit });
    },
  );

  /** The way that each run of one person took, the newest first. */
  router.get(
    '/:id/people/:contact',
    allow('campaigns.view'),
    allow('contacts.view'),
    async ({ params, user }, response) => {
      const { id, contact } = OneContact.parse(params);
      await check(db, id);
      const found = await db
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', contact)
        .where(user.reach('contacts.view', 'contacts.ownerId'))
        .executeTakeFirst();
      if (!found) {
        throw noContact();
      }
      const runs = await db
        .selectFrom('campaignRuns')
        .select(['id', 'startedAt', 'step', 'dueAt', 'fullUntil'])
        .where('campaignId', '=', id)
        .where('contactId', '=', contact)
        .orderBy('startedAt', 'desc')
        .orderBy('id', 'desc')
        .limit(mostRuns)
        .execute();
      const shown = await readRuns(
        db,
        user,
        runs.map(({ id }) => id),
        rules,
      );
      response.json(
        runs.flatMap((run): PersonRun[] => {
          const way = shown.get(run.id);
          if (!way) {
            return [];
          }
          const isHidden = way.steps.some(({ hidden }) => hidden);
          return [{ ...run, ...way, ...(isHidden && { step: null }) }];
        }),
      );
    },
  );
}

export type PersonRun = RunShown & {
  id: string;
  startedAt: Date;
  /** Where they are now, and until when. */
  step: string | null;
  dueAt: Date | null;
  fullUntil: Date | null;
};

interface Chosen {
  id: string;
  version?: number;
  days: '7' | '30' | 'all';
}

const isOf = ({ id, version, days }: Chosen) => sql<SqlBool>`(
  campaign_runs.campaign_id = ${id}
  ${
    version === undefined
      ? sql``
      : sql`and campaign_runs.version_id = (
    select id from campaign_versions where campaign_id = ${id} and number = ${version}
  )`
  }
  ${days === 'all' ? sql`` : sql`and campaign_runs.started_at > now() - ${Number(days)}::int * interval '1 day'`}
)`;

export async function readResults(db: Kysely<Database>, chosen: Chosen): Promise<CampaignResults> {
  const isChosen = isOf(chosen);
  const [counts, now, done, emails, left, gone, deleted] = await Promise.all([
    sql<Omit<CampaignResults, 'steps' | 'emails' | 'left'>>`
      select count(contact_id)::int as runs, count(distinct contact_id)::int as people,
        count(contact_id) filter (where ended_at is null)::int as runs_now,
        count(entry_id)::int as spam,
        count(entry_id) filter (where ended_at is null)::int as spam_now,
        count(*) filter (where ended_at is null and step is null)::int as at_end
      from campaign_runs where ${isChosen}`.execute(db),
    sql<{ step: string; waiting: number; full: number; failed: number }>`
      select step, count(*) filter (where not failed)::int as waiting,
        count(*) filter (where not failed and full_until is not null)::int as full,
        count(*) filter (where failed)::int as failed
      from campaign_runs where ${isChosen} and ended_at is null and step is not null
      group by step`.execute(db),
    sql<{ step: string; path: string | null; runs: number }>`
      select campaign_run_steps.step, path, count(*)::int as runs
      from campaign_run_steps join campaign_runs on campaign_runs.id = run_id
      where ${isChosen} group by campaign_run_steps.step, path`.execute(db),
    sql<StepEmail & { step: string }>`
      select campaign_run_steps.step,
        (count(*) filter (where went))::int as sent,
        (count(*) filter (where not went and sent_emails.problem is distinct from 'test-mode'))::int as not_sent,
        (count(*) filter (where sent_emails.problem = 'test-mode'))::int as test,
        (count(*) filter (where went and follows_clicks))::int as follows_clicks,
        (count(*) filter (where went and opens = 'person'))::int as follows_opens,
        (count(*) filter (where went and clicked))::int as clicked,
        (count(*) filter (where went and opened_at is not null))::int as opened,
        (count(*) filter (where unsubscribed_at is not null))::int as unsubscribed
      from campaign_run_steps
      join campaign_runs on campaign_runs.id = run_id
      join sent_emails on sent_emails.id = (details ->> 'sent')::uuid
      cross join lateral (
        select sent_emails.status in ('sent', 'unclear') as went,
          exists (
            select from email_clicks where sent_id = sent_emails.id and not automatic
          ) as clicked
      ) about
      where ${isChosen} and details ? 'sent' group by campaign_run_steps.step`.execute(db),
    sql<Left>`
      select reason, last.step, count(*)::int as runs
      from campaign_runs left join lateral (
        select step from campaign_run_steps where run_id = campaign_runs.id
        order by at desc limit 1
      ) last on true
      where ${isChosen} and contact_id is not null and ended_at is not null
      group by reason, last.step order by runs desc, reason, last.step`.execute(db),
    // Nobody knows when the runs of deleted contacts started, so they are only in the whole period.
    chosen.days === 'all'
      ? db
          .selectFrom('campaignVersions')
          .select(sql<number>`coalesce(sum(gone), 0)::int`.as('gone'))
          .where('campaignId', '=', chosen.id)
          .$if(chosen.version !== undefined, (all) =>
            all.where('number', '=', sure(chosen.version)),
          )
          .executeTakeFirstOrThrow()
      : { gone: 0 },
    chosen.days === 'all'
      ? db
          .selectFrom('campaignDeletedSteps')
          .innerJoin('campaignVersions', 'campaignVersions.id', 'versionId')
          .select(['step', sql<string | null>`nullif(path, '')`.as('path')])
          .select(sql<number>`sum(runs)::int`.as('runs'))
          .where('campaignId', '=', chosen.id)
          .$if(chosen.version !== undefined, (all) =>
            all.where('number', '=', sure(chosen.version)),
          )
          .groupBy(['step', 'path'])
          .execute()
      : [],
  ]);
  const steps: Record<string, StepResults> = {};
  const at = (step: string) =>
    (steps[step] ??= { done: 0, waiting: 0, full: 0, failed: 0, paths: {} });
  for (const { step, ...here } of now.rows) {
    Object.assign(at(step), here);
  }
  for (const { step, path, runs } of [...done.rows, ...deleted]) {
    const one = at(step);
    one.done += runs;
    if (path !== null) {
      one.paths[path] = (one.paths[path] ?? 0) + runs;
    }
  }
  const all = sure(counts.rows[0]);
  return {
    ...all,
    // Each of those counts as a person, just like in the list of versions.
    ...{ runs: all.runs + gone.gone, people: all.people + gone.gone },
    steps,
    emails: Object.fromEntries(emails.rows.map(({ step, ...email }) => [step, email])),
    left: left.rows,
  };
}

export async function listPeople(
  db: Kysely<Database>,
  user: Pick<User, 'may' | 'reach'>,
  rules: PluginRules,
  { step, now, limit, ...chosen }: Chosen & { step?: string; now: boolean; limit: number },
): Promise<RunPerson[]> {
  const rows = await db
    .selectFrom('campaignRuns')
    .innerJoin('campaignVersions', 'campaignVersions.id', 'versionId')
    .leftJoin('contacts', 'contacts.id', 'contactId')
    .select(['campaignRuns.id as run', 'number as version', 'startedAt', 'endedAt', 'reason'])
    .select([
      'campaignRuns.step',
      'dueAt',
      'fullUntil',
      'failed',
      'contacts.id as contactId',
      'entryId',
    ])
    .select(['firstName', 'lastName', 'email', 'externalId', 'versionId', 'context'])
    .select(sql<string | null>`context #>> '{entry,form,id}'`.as('form'))
    .select(
      sql<string[]>`array(select step from campaign_run_steps where run_id = campaign_runs.id)`.as(
        'done',
      ),
    )
    .select(
      sql<boolean>`contacts.id is not null and ${user.reach('contacts.view', 'contacts.ownerId')}`.as(
        'isOpen',
      ),
    )
    .select(
      sql<Date>`coalesce(
        (select max(at) from campaign_run_steps where run_id = campaign_runs.id), started_at
      )`.as('since'),
    )
    .where(isOf(chosen))
    .$if(step !== undefined, (all) =>
      all.where('campaignRuns.step', '=', sure(step)).where('endedAt', 'is', null),
    )
    .$if(now, (all) => all.where('endedAt', 'is', null))
    // At a step, whoever goes on first is first. Otherwise, that is the newest one.
    .$if(step !== undefined, (all) =>
      all.orderBy('failed').orderBy(sql`coalesce(full_until, due_at)`),
    )
    .orderBy('startedAt', 'desc')
    .orderBy('campaignRuns.id', 'desc')
    .limit(limit)
    .execute();
  const givesAway = await findGivingAway(db, user, rules, [
    ...new Set(rows.map(({ versionId }) => versionId)),
  ]);
  return rows.map(
    ({ contactId, isOpen, entryId, form, dueAt, versionId, context, done, ...row }) => {
      const { firstName, lastName, email, externalId, ...rest } = row;
      const isHidden = !row.endedAt && givesAway(versionId, done, context);
      return {
        ...rest,
        ...(isHidden && { hidden: true, step: null }),
        // Whoever asks for one step knows where all of these are.
        contact:
          isOpen && !(isHidden && step !== undefined)
            ? { id: sure(contactId), name: titleOf({ firstName, lastName, email, externalId }) }
            : null,
        entry: entryId && form ? { id: entryId, form } : null,
        dueAt: row.failed ? null : dueAt,
      };
    },
  );
}

/** Whether someone took a path that says something about them that this person may not know. */
async function findGivingAway(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
  versions: string[],
) {
  if (!versions.length) {
    return () => false;
  }
  const isClosed = await closedRules(db, user, plugins);
  const found = await db
    .selectFrom('campaignVersions')
    .select(['id', 'content'])
    .where('id', 'in', versions)
    .execute();
  const stepsIn = new Map(
    found.map(({ id, content }: { id: string; content: CampaignContent }) => [
      id,
      allSteps(content.steps).filter((step) => rulesOf(step).length),
    ]),
  );
  return (version: string, done: string[], context: Context) =>
    (stepsIn.get(version) ?? []).some(
      (step) => done.includes(step.id) && rulesOf(step).some((rules) => isClosed(rules, context)),
    );
}

export async function check(db: Kysely<Database>, id: string) {
  const found = await db
    .selectFrom('campaigns')
    .select('id')
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (!found) {
    throw fail(404, 'This campaign does not exist.', 'no-campaign');
  }
}
