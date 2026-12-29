import { sql, type Kysely, type RawBuilder } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { CampaignContent } from './campaign-content.ts';
import {
  campaignSubjects,
  readSubjects,
  toCondition,
  UnknownRule,
  type PluginRules,
} from './rule-query.ts';
import type { RuleGroup } from './rules.ts';

interface Options {
  rules: PluginRules;
  timeZone: () => Promise<string>;
}

export type Exits = ReturnType<typeof createExits>;

/** Ends the runs of who no longer belongs in a campaign, by the rules in its settings. */
export function createExits({ rules, timeZone }: Options) {
  /** What is true for a contact who leaves, and the place of the rule when one of them is enough. */
  async function conditionsFor(
    db: Kysely<Database>,
    exits: RuleGroup,
    now: Date,
    run?: RawBuilder<unknown>,
  ) {
    const subjects = [...(await readSubjects(db, rules)), ...(await campaignSubjects(db))];
    const zone = await timeZone();
    const conditionOf = (group: RuleGroup) =>
      toCondition(group, subjects, rules, zone, now, { run });
    const cases = exits.rules.map(
      (rule, index) =>
        sql`when ${conditionOf({ match: 'any', rules: [rule] })} then ${sql.lit(index)}`,
    );
    const which = exits.match === 'any' ? sql`case ${sql.join(cases, sql` `)} end` : sql`null`;
    return { leaves: conditionOf(exits), which };
  }

  /** Looks at everyone in this version, or at one run. Gives how many ended. */
  async function endEarly(
    db: Kysely<Database>,
    versionId: string,
    { exits }: Pick<CampaignContent, 'exits'>,
    runId?: string,
  ) {
    if (!exits?.rules.length) {
      return 0;
    }
    const run = sql.ref('run.id') as unknown as RawBuilder<unknown>;
    const { leaves, which } = await conditionsFor(db, exits, new Date(), run);
    const { numAffectedRows } = await sql`
      update campaign_runs run
      set ended_at = clock_timestamp(), reason = 'exit', due_at = null, exit_rule = ${which}
      from contacts
      where contacts.id = run.contact_id and run.version_id = ${versionId}
        and run.ended_at is null and ${leaves}
        ${runId ? sql`and run.id = ${runId}` : sql``}`.execute(db);
    return Number(numAffectedRows ?? 0);
  }

  /** The same for every campaign. Gives the campaigns with a rule that nothing knows now. */
  async function endAllEarly(db: Kysely<Database>, signal: AbortSignal) {
    const versions = await db
      .selectFrom('campaignVersions')
      .innerJoin('campaigns', 'campaigns.id', 'campaignId')
      .select(['campaignVersions.id', 'name', 'content'])
      .where(sql<boolean>`content ? 'exits'`)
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
    let ended = 0;
    for (const { id, name, content } of versions) {
      if (signal.aborted) {
        break;
      }
      try {
        ended += await endEarly(db, id, content);
      } catch (error) {
        if (!(error instanceof UnknownRule)) {
          throw error;
        }
        unknown.push({ name, rule: error.on });
      }
    }
    return { ended, unknown };
  }

  /** Whether a contact would leave at this moment, for a test. */
  async function findExit(
    db: Kysely<Database>,
    contactId: string,
    { exits }: Pick<CampaignContent, 'exits'>,
    now: Date,
  ) {
    if (!exits?.rules.length) {
      return;
    }
    const { leaves, which } = await conditionsFor(db, exits, now);
    const { rows } = await sql<{ rule: number | null }>`
      select ${which} as rule from contacts where contacts.id = ${contactId} and ${leaves}`.execute(
      db,
    );
    return rows[0];
  }

  return { endEarly, endAllEarly, findExit };
}
