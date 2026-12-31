import { sql, type Kysely, type RawBuilder } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import {
  elsePath,
  happenedPath,
  type CampaignContent,
  type CampaignStep,
  type Did,
  type ResponseSettings,
  type Same,
  type UntilSettings,
} from './campaign-content.ts';
import { allSteps } from './campaign-paths.ts';
import type { StepResult } from './campaign-runs.ts';
import { momentOf } from './campaign-time.ts';
import { anyAddress } from './link-fixes.ts';
import {
  campaignSubjects,
  readSubjects,
  toCondition,
  UnknownRule,
  type PluginRules,
} from './rule-query.ts';
import type { RuleGroup } from './rules.ts';
import { sure } from './sure.ts';
import { didInRun, visitedInRun } from './visit-events.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** What happened in a plugin during a run that waits for it, or that will. */
    campaignRunEvents: {
      runId: string;
      start: string;
      once: string;
      values: string;
      at: Date;
    };
  }
}

type Condition = RawBuilder<boolean>;

interface Options {
  rules: PluginRules;
  timeZone: () => Promise<string>;
}

/** So long after a click it is clear that no program did it, see email-clicks.ts. */
const margin = sql`interval '10 seconds'`;

/**
 * What the steps "Split on an email" and "Wait until" look at. Every condition is about `run` and
 * about its row in `contacts`, so the same one works for one run and for everyone who waits.
 */

function didIt({ did, link }: Did): Condition {
  const clicked = (which = sql``) => sql<boolean>`exists (
    select from email_clicks where sent_id = sent.id and not automatic
      and at < clock_timestamp() - ${margin} ${which})`;
  switch (did) {
    case 'clicked':
      return clicked();
    case 'link':
      return clicked(
        sql`and ${anyAddress({ click: 'email_clicks', sent: 'sent' }, (address) => sql`${address} = ${link ?? ''}`)}`,
      );
    case 'opened':
      // Not every mail program shows the picture, but whoever clicks has it open.
      return sql`(opened_at is not null or ${clicked()})`;
    case 'bounced':
      // Refused right away, or it came back later.
      return sql`(sent.bounced_at is not null or (status = 'failed' and problem = 'recipient'))`;
  }
}

/** About the email that a step of this run sent. Without that email, nobody did anything with it. */
const withEmail = (step: string | undefined, condition: Condition): Condition => sql`exists (
  select from campaign_run_steps done
  join sent_emails sent on sent.id = (done.details ->> 'sent')::uuid
  where done.run_id = run.id and done.step = ${step ?? ''} and ${condition})`;

/** The same answer as at the start of the run or in a field of the contact, such as the same course. */
function isSame(same: Same[] = [], values: RawBuilder<unknown>): Condition {
  const text = (value: RawBuilder<unknown>) => sql`lower(${value} #>> '{}')`;
  const all = same.map(({ value, as }) => {
    const [source, name = ''] = as.split(/:(.*)/s);
    const own =
      source === 'contact'
        ? (standard[name] ?? sql`contacts.fields -> ${name}`)
        : source === 'entry'
          ? sql`run.context -> 'entry' -> 'answers' -> ${name}`
          : // Of a plugin or of another system.
            sql`run.context -> 'given' -> 'values' -> ${name}`;
    return sql`${text(sql`(${values} -> ${value})`)} = ${text(sql`(${own})`)}`;
  });
  return all.length ? sql`(${sql.join(all, sql` and `)})` : sql`true`;
}
const standard: Record<string, RawBuilder<unknown>> = {
  first_name: sql`to_jsonb(contacts.first_name)`,
  last_name: sql`to_jsonb(contacts.last_name)`,
  email: sql`to_jsonb(contacts.email)`,
  phone: sql`to_jsonb(contacts.phone)`,
  external_id: sql`to_jsonb(contacts.external_id)`,
};

export function createWaits({ rules, timeZone }: Options) {
  /** Whether what someone chose has happened for a run, as a condition of the query about `run`. */
  async function happened(db: Kysely<Database>, settings: UntilSettings): Promise<Condition> {
    switch (settings.for) {
      case 'email':
        return withEmail(settings.step, didIt(settings));
      case 'form':
        // From the start of the run, because someone can send it while an earlier step waits.
        return sql`exists (
          select from form_entries entry
          where entry.contact_id = run.contact_id and entry.form_id = ${settings.form ?? null}
            and entry.spam is null and entry.created_at >= run.started_at
            and entry.id::text is distinct from run.context #>> '{entry,id}'
            and ${isSame(settings.same, sql`entry.answers`)})`;
      case 'segment':
        return sql`exists (
          select from segment_members
          where segment_id = ${settings.segment ?? null} and contact_id = run.contact_id)`;
      case 'page':
        // From the start of the run, as with a form.
        return visitedInRun(settings.is, settings.page);
      case 'event':
        return didInRun(settings.event, settings.is, settings.text);
      case 'contact': {
        const subjects = [...(await readSubjects(db, rules)), ...(await campaignSubjects(db))];
        const run = sql.ref('run.id') as unknown as RawBuilder<unknown>;
        const condition = toCondition(
          settings.rules,
          subjects,
          rules,
          await timeZone(),
          new Date(),
          {
            run,
          },
        );
        return sql`${condition}`;
      }
      case 'plugin':
        return sql`exists (
          select from campaign_run_events event
          where event.run_id = run.id and event.start = ${settings.start}
            and ${isSame(settings.same, sql`event.values`)})`;
    }
  }

  async function check(db: Kysely<Database>, runId: string, condition: Condition) {
    const { rows } = await sql<{ yes: boolean }>`
      select coalesce(${condition}, false) as yes
      from campaign_runs run join contacts on contacts.id = run.contact_id
      where run.id = ${runId}`.execute(db);
    return rows[0]?.yes ?? false;
  }

  return {
    /** The first path that fits what this person did with the email. */
    async takeResponse(
      db: Kysely<Database>,
      runId: string,
      { step, paths }: ResponseSettings,
    ): Promise<StepResult> {
      for (const path of paths) {
        if (await check(db, runId, withEmail(step, didIt(path)))) {
          return { path: path.id };
        }
      }
      // In a few seconds, it is clear whether a person clicked just now.
      const isFresh = await check(
        db,
        runId,
        withEmail(
          step,
          sql`exists (
          select from email_clicks where sent_id = sent.id and not automatic
            and at >= clock_timestamp() - ${margin})`,
        ),
      );
      return isFresh ? { later: new Date(Date.now() + 10_000) } : { path: elsePath };
    },

    /** Goes on when it happened, or when the time is over. */
    async waitUntil(
      db: Kysely<Database>,
      runId: string,
      settings: UntilSettings,
    ): Promise<StepResult> {
      if (await check(db, runId, await happened(db, settings))) {
        return { path: happenedPath };
      }
      // Without the email, there is nothing to wait for.
      if (settings.for === 'email') {
        // In test mode, it goes on as if the email was sent.
        const went = sql<boolean>`(status not in ('failed', 'held') or problem = 'test-mode')`;
        if (!(await check(db, runId, withEmail(settings.step, went)))) {
          return { path: elsePath };
        }
      }
      const { rows } = await sql<{ at: Date }>`
        select greatest(started_at, (select max(at) from campaign_run_steps where run_id = run.id)) as at
        from campaign_runs run where id = ${runId}`.execute(db);
      const until = momentOf(limitOf(settings), {
        ...{ from: sure(rows[0]).at, timeZone: await timeZone() },
      });
      return until > new Date() ? { later: until } : { path: elsePath };
    },

    /** Makes it the turn of everyone for whom it happened. Gives the campaigns with an unknown rule. */
    async wake(db: Kysely<Database>, signal: AbortSignal) {
      const versions = await db
        .selectFrom('campaignVersions')
        .innerJoin('campaigns', 'campaigns.id', 'campaignId')
        .select(['campaignVersions.id', 'name', 'content'])
        .where('pausedAt', 'is', null)
        .where(sql<boolean>`jsonb_path_exists(content, 'strict $.** ? (@.type == "until")')`)
        .where((row) =>
          row.exists(
            row
              .selectFrom('campaignRuns')
              .select('campaignRuns.id')
              .whereRef('versionId', '=', 'campaignVersions.id')
              .where('endedAt', 'is', null),
          ),
        )
        .execute();
      const unknown: { name: string; rule: string }[] = [];
      for (const { id, name, content } of versions) {
        for (const { id: step, settings } of waitsIn(content)) {
          if (signal.aborted) {
            return unknown;
          }
          try {
            const condition = await happened(db, settings as unknown as UntilSettings);
            await sql`
              update campaign_runs run set due_at = clock_timestamp()
              from contacts
              where contacts.id = run.contact_id and run.version_id = ${id} and run.step = ${step}
                and run.ended_at is null and not run.failed and run.due_at > clock_timestamp()
                and ${condition}`.execute(db);
          } catch (error) {
            if (!(error instanceof UnknownRule)) {
              throw error;
            }
            unknown.push({ name, rule: error.on });
          }
        }
      }
      return unknown;
    },
  };
}
export type Waits = ReturnType<typeof createWaits>;

const waitsIn = ({ steps }: CampaignContent) =>
  allSteps(steps).filter(({ type }) => type === 'until');

/** How long someone waits, as the time of a step. */
export const limitOf = ({ amount, unit }: Pick<UntilSettings, 'amount' | 'unit'>) =>
  ({ type: 'after', amount, unit }) as const;

/** Remembers what happened in a plugin for the runs of this person that have a step for it. */
export const keepEvent = (
  db: Kysely<Database>,
  {
    start,
    contactId,
    once,
    values,
  }: { start: string; contactId: string; once: string; values: Record<string, unknown> },
) =>
  sql`
    insert into campaign_run_events (run_id, start, once, values)
    select run.id, ${start}, ${once}, ${JSON.stringify(values)}::jsonb
    from campaign_runs run join campaign_versions on campaign_versions.id = run.version_id
    where run.contact_id = ${contactId} and run.ended_at is null and jsonb_path_exists(
      content, 'strict $.** ? (@.for == "plugin" && @.start == $start)',
      jsonb_build_object('start', ${start}::text)
    )
    on conflict do nothing`.execute(db);

/** What decides the path of a step says something about the contact, so this says about what. */
export function rulesOf({ type, settings }: Pick<CampaignStep, 'type' | 'settings'>): RuleGroup[] {
  if (type === 'split') {
    return (settings as unknown as { paths: { rules: RuleGroup }[] }).paths.map(
      ({ rules }) => rules,
    );
  }
  if (type !== 'until') {
    return [];
  }
  const until = settings as unknown as UntilSettings;
  if (until.for === 'contact') {
    return [until.rules];
  }
  if (until.for === 'segment' && until.segment) {
    return [{ match: 'all', rules: [{ on: 'segment', is: 'any', value: [until.segment] }] }];
  }
  const same = 'same' in until ? (until.same ?? []) : [];
  return same.map(({ as }) => ({ match: 'all', rules: [{ on: as, is: 'filled' }] }));
}
