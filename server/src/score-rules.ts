import { Router } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import type { CampaignContent } from './campaign-content.ts';
import { allSteps } from './campaign-paths.ts';
import { currentId } from './contacts.ts';
import { emailSubjects, markUnknown } from './email-events.ts';
import type { EmailFollowing } from './email-following.ts';
import type { FormContent } from './form-content.ts';
import { isOpen, withoutChoices } from './rule-access.ts';
import type { Part, Subject } from './rules.ts';
import { pointsIn, type Often } from './score-changes.ts';
import { changeWithLine, type Changed, type Line } from './score-points.ts';
import { noScore } from './scores.ts';
import { sure } from './sure.ts';
import { tidyPage, visitSubjects, withoutSlash } from './visit-events.ts';

/**
 * Rules that give points by themselves, such as 5 points for a click. They count from the moment that
 * someone makes them. The points go through `changePoints`, as everything that changes a score.
 */

export type Wheres = Record<string, Part>;

declare module '@vocator/plugin-kit/server' {
  interface Database {
    scoreRules: {
      id: Generated<string>;
      scoreId: string;
      kind: string;
      details: Wheres;
      points: number;
      often: Often;
      createdAt: Generated<Date>;
    };
    /** The last day that a rule counted for someone. Not for a rule that counts every time. */
    scoreRuleContacts: { ruleId: string; contactId: string; day: string };
  }
}

const plain = { title: '', titles: {}, options: [], sensitive: false, kind: 'event' as const };
const ownKinds = ['email:opened', 'email:clicked', 'visit:page', 'visit:event'];

/** Something that happened, and what the details of a rule are compared with. */
export interface Happened {
  kind: string;
  /** By the key of the detail. One of them has to fit. */
  values?: Record<string, string[]>;
  /** When it was, if that was not just now. Rules from after it do not count. */
  at?: Date;
}

export type ScoreRules = ReturnType<typeof createScoreRules>;

interface Options {
  timeZone: () => Promise<string>;
  following: EmailFollowing['current'];
}

export function createScoreRules({ timeZone, following }: Options) {
  const plugins = new Map<string, Subject>();

  /** Everything that a rule can be about now, those of Vocator and those of plugins. */
  const readKinds = async (db: Kysely<Database>): Promise<Subject[]> => [
    ...[...(await emailSubjects(db)), ...visitSubjects].filter(({ on }) => ownKinds.includes(on)),
    { ...plain, on: 'form:sent' },
    { ...plain, on: 'unsubscribed' },
    ...plugins.values(),
  ];

  return {
    /** Plugins start later, and add their kinds then. */
    add: (on: string, kind: Pick<Subject, 'title' | 'titles' | 'plugin'>) =>
      void plugins.set(on, { ...plain, ...kind, on }),
    readKinds,
    /** Whether Vocator finds out who opened an email, unless that email says otherwise. */
    knowsOpens: async () => (await following()).opens === 'person',

    /** What someone can choose, with the emails for which Vocator does not know who opened them. */
    async kindsFor(db: Kysely<Database>, user: User) {
      const kinds = await markUnknown(db, await readKinds(db), following);
      return kinds.map((kind) => (isOpen(kind, user) ? kind : withoutChoices(kind)));
    },

    /**
     * Gives the points of every rule that fits what happened, on the line in the timeline about it. Give
     * it the transaction of what happened, so both are there or none of them.
     */
    async give(
      db: Kysely<Database>,
      contactId: string,
      happened: Happened[],
      line: Line,
    ): Promise<Changed[]> {
      if (!happened.length) {
        return [];
      }
      const rules = await db
        .selectFrom('scoreRules')
        .select(['id', 'kind', 'details', 'createdAt'])
        .where(
          'kind',
          'in',
          happened.map(({ kind }) => kind),
        )
        .execute();
      const fitting = rules.filter((rule) =>
        happened.some(
          ({ kind, values, at }) =>
            kind === rule.kind && fits(rule.details, values) && !(at && at < rule.createdAt),
        ),
      );
      if (!fitting.length) {
        return [];
      }
      const zone = await timeZone();
      const changes = await count(
        db,
        contactId,
        fitting.map(({ id }) => id),
        zone,
      );
      return changeWithLine(db, contactId, changes, line, zone);
    },
  };
}

/** Whether what happened is what a rule chose. Capitals make no difference, as in a segment. */
function fits(details: Wheres, values: Happened['values'] = {}) {
  return Object.entries(details).every(([key, { is, value }]) => {
    const tidy = (text: string) => (key === 'page' ? tidyPage(text) : text).toLowerCase();
    const real = (values[key] ?? []).map((one) => one.toLowerCase());
    if (is === 'any') {
      const wanted = (value as string[]).map((one) => withoutSlash(tidy(one)));
      return real.some((one) => wanted.includes(withoutSlash(one)));
    }
    const part = tidy(String(value));
    return real.some((one) => (is === 'starts' ? one.startsWith(part) : one.includes(part)));
  });
}

/**
 * Which of these rules count now, with their points. The database decides in one step whether a rule
 * counted already, so two clicks at the same moment count once.
 */
async function count(db: Kysely<Database>, id: string, rules: string[], timeZone: string) {
  const { rows } = await sql<{ scoreId: string; add: number }>`
    with contact as (
      select id from contacts
      where id = ${await currentId(db, id)} and known and left_out_of_scores_at is null
      for no key update
    ), rule as (
      -- Nobody can delete them until this is saved.
      select score_rules.id, score_id, points, often
      from scores join score_rules on score_id = scores.id
      where score_rules.id = any(${rules}::uuid[]) and exists (select from contact)
      order by scores.id, score_rules.id
      for key share of scores, score_rules
    ), counted as (
      insert into score_rule_contacts (rule_id, contact_id, day)
      select rule.id, contact.id, (clock_timestamp() at time zone ${timeZone})::date
      from rule, contact where often <> 'every'
      on conflict (rule_id, contact_id) do update set day = excluded.day
        where score_rule_contacts.day < excluded.day
          and (select often from rule where rule.id = excluded.rule_id) = 'day'
      returning rule_id
    )
    select score_id, points as add from rule, contact
    where often = 'every' or rule.id in (select rule_id from counted)`.execute(db);
  return rows;
}

/** A form or a campaign that changes a score itself. */
export interface AlsoChanged {
  type: 'form' | 'campaign';
  id: string;
  name: string;
  /** Of every action or step, in their order. */
  points: number[];
}

/** The forms that are published and the campaigns that are live, with what they do to a score. */
async function readOthers(db: Kysely<Database>, scoreId: string): Promise<AlsoChanged[]> {
  // The database only looks for the id, so a content without it stays there.
  const hasScore = (content: string) =>
    sql<boolean>`strpos(${sql.ref(content)}::text, ${scoreId}) > 0`;
  const forms = await db
    .selectFrom('forms')
    .select(['id', 'name', 'published'])
    .where('published', 'is not', null)
    .where('deletedAt', 'is', null)
    .where(hasScore('published'))
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const campaigns = await db
    .selectFrom('campaigns')
    .innerJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
    .select(['campaigns.id', 'name', 'content'])
    .where('campaigns.deletedAt', 'is', null)
    .where(hasScore('content'))
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  return [
    ...forms.map(({ id, name, published }) => ({
      ...{ type: 'form' as const, id, name, points: ofForm(sure(published), scoreId) },
    })),
    ...campaigns.map(({ id, name, content }) => ({
      ...{ type: 'campaign' as const, id, name, points: ofCampaign(content, scoreId) },
    })),
  ].filter(({ points }) => points.length);
}

const ofForm = ({ actions = [] }: FormContent, scoreId: string) =>
  actions.flatMap((action) => (action.type === 'score' ? pointsIn(action.changes, scoreId) : []));
const ofCampaign = ({ steps }: CampaignContent, scoreId: string) =>
  allSteps(steps).flatMap(({ type, settings }) =>
    type === 'score' ? pointsIn(settings.changes, scoreId) : [],
  );

const Id = z.object({ id: z.uuid() });

/** The routes for what gives points, at `/auth/api/scores`. Saving goes with the rest of the score. */
export function scoreRulesRouter({
  db,
  allow,
  rules,
}: {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  rules: ScoreRules;
}) {
  const router = Router();

  /** The points of every form together, for the page of a form. */
  router.get('/form-rules', allow('scores.view'), async (_, response) => {
    const found = await db
      .selectFrom('scoreRules')
      .innerJoin('scores', 'scores.id', 'scoreId')
      .select(['scoreRules.id', 'scoreId', 'title', 'points', 'often'])
      .where('kind', '=', 'form:sent')
      .orderBy('scoreId')
      .orderBy('scoreRules.id')
      .execute();
    response.json({ rules: found });
  });

  router.get('/:id/rules', allow('scores.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    const score = await db
      .selectFrom('scores')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!score) {
      throw noScore();
    }
    const kinds = await rules.kindsFor(db, user);
    const own = await db
      .selectFrom('scoreRules')
      .select(['id', 'kind', 'details', 'points', 'often'])
      .where('scoreId', '=', id)
      .orderBy('id')
      .execute();
    const others = await readOthers(db, id);
    const seen = others.filter(({ type }) => user.may(`${type}s.view`));
    response.json({
      kinds,
      rules: own.map((rule) =>
        // What it chose has a name that this person may not see.
        kinds.some(({ on, closed }) => on === rule.kind && closed)
          ? { ...rule, details: {} }
          : rule,
      ),
      others: seen,
      hidden: others.length - seen.length,
      knowsOpens: await rules.knowsOpens(),
    });
  });

  return router;
}
