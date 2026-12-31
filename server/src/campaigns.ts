import { Router, type Request } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { CampaignUse, Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { putInBin, type BinKind } from './bin.ts';
import { brokenSegments, findBroken } from './broken-segments.ts';
import { byPerson } from './by.ts';
import {
  CampaignContent,
  CampaignStartSchema,
  formOf,
  kindOfStart,
  type CampaignField,
  type CampaignProblem,
  type CampaignStart,
} from './campaign-content.ts';
import { endRuns } from './campaign-ends.ts';
import { eventSubjects, type EventName } from './campaign-event-fields.ts';
import { eventFields, lastEvent, learn, learnedNames, valuesIn } from './campaign-events.ts';
import {
  addLiveRoutes,
  readState,
  removePlan,
  statusOf,
  type CampaignState,
} from './campaign-live.ts';
import { allSteps, shapeOf, type Shape } from './campaign-paths.ts';
import { noPause, type PauseReason } from './campaign-pauses.ts';
import { givenSubjects, type PluginStart, type PluginStarts } from './campaign-plugin-starts.ts';
import { readFollowed, type FollowedEmail } from './campaign-responses.ts';
import type { CampaignRuns } from './campaign-runs.ts';
import { addSecretRoutes, forgetUnused } from './campaign-secrets.ts';
import { spamProblems } from './campaign-spam.ts';
import { usesOf, type CampaignSteps } from './campaign-steps.ts';
import { addTestRoutes } from './campaign-tests.ts';
import { refuseWhileLive } from './campaign-uses.ts';
import { copyCategories } from './category-links.ts';
import { readFields } from './contact-fields.ts';
import { possibleOwners } from './contacts.ts';
import { Words } from './email-content.ts';
import type { EmailFollowing } from './email-following.ts';
import { fail } from './errors.ts';
import { entrySubjects, type EntrySubject } from './form-conditions.ts';
import { answerType, questionsIn, type FormContent } from './form-content.ts';
import { typesOf } from './form-entries.ts';
import type { PluginQuestions } from './form-questions.ts';
import { countries } from './fuzzy.ts';
import type { Mail } from './mail.ts';
import { missesFile, sitesOf } from './media-files.ts';
import { isWritten } from './media-switch.ts';
import type { MergeSource } from './merge-sources.ts';
import { notAllowed } from './permissions.ts';
import type { Maker } from './plugin-blocks.ts';
import { aboutRules } from './rule-access.ts';
import { campaignSubjects, readSubjects, type PluginRules } from './rule-query.ts';
import type { Subject } from './rules.ts';
import type { Vault } from './secrets.ts';
import { sure } from './sure.ts';
import type { CurrentLine } from './unsubscribe-line.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    campaigns: {
      id: Generated<string>;
      name: string;
      draft: CampaignContent;
      revision: string;
      /** What new runs get. Without it, nobody starts. */
      liveVersion: string | null;
      /** The revision of the draft that it was. */
      liveRevision: string | null;
      pausedAt: Date | null;
      pausedBy: string | null;
      pauseReason: ColumnType<PauseReason | null, string | null | undefined, string | null>;
      pauseUntold: Generated<boolean>;
      continuedAt: Date | null;
      plannedVersion: string | null;
      plannedFor: Date | null;
      plannedEndOlder: Generated<boolean>;
      stoppedAt: Date | null;
      /** Since when it is in the bin. Then it is stopped and nobody is in it. */
      deletedAt: ColumnType<Date | null, never, Date | null>;
      createdBy: string | null;
      createdAt: Generated<Date>;
      changedBy: string | null;
      changedAt: Generated<Date>;
    };
  }
}

const Id = z.object({ id: z.uuid() });
const Named = z.object({ name: Words(200).pipe(z.string().trim().min(1)) });
const PastedEvent = z.object({ data: z.record(z.string(), z.unknown()) });
const NewCampaign = Named.extend({ start: CampaignStartSchema });
const Revision = z.string().regex(/^[0-9a-f]{32}$/);
/** The same as for the draft of an email. */
const Draft = z.object({
  content: CampaignContent,
  from: z.array(Revision).min(1).max(100),
  to: Revision,
});
const Use = z.object({
  type: z.enum(['email', 'form', 'field', 'segment', 'campaign']),
  id: z.string().max(200),
});

/** What someone has to be allowed to delete, to ask which campaigns need it. */
const deletes = {
  ...{ email: 'emails.delete', form: 'forms.delete' },
  ...{ field: 'fields.delete', segment: 'segments.delete' },
  campaign: 'campaigns.delete',
} as const;

/** What someone can choose in a campaign. */
export interface CampaignChoices {
  emails: { id: string; name: string; published: boolean }[];
  forms: {
    id: string;
    name: string;
    published: boolean;
    fields: CampaignField[];
    /** What a rule about the answers can be about. */
    subjects: EntrySubject[];
  }[];
  /** The fields of a contact. */
  contact: CampaignField[];
  /** `broken` is one with a rule about something that is gone. */
  segments: { id: string; name: string; people: number; broken: boolean }[];
  campaigns: { id: string; name: string }[];
  /** Who can be the owner of a contact, or get an email about one. */
  users: { id: string; name: string }[];
  /** Only for who may see contacts. */
  tags: string[];
  scores: { id: string; name: string }[];
  /** What plugins add. */
  starts: (PluginStart & { subjects: Subject[] })[];
  /** Of the campaign that someone has open, when another system starts it. The editor asks for it. */
  event?: CampaignEvent;
  timeZone: string;
}

/** What another system sends with the start of a campaign. */
export interface CampaignEvent {
  /** What the requests had until now. The start of a campaign can add names, and choose other types. */
  names: EventName[];
  /** The values of the last request, by the name of the field. */
  examples: Record<string, string>;
  at: Date | null;
}

/** One in the list. */
export interface CampaignRow {
  id: string;
  name: string;
  changedAt: Date;
  changedBy: string | null;
  status: CampaignState['status'];
  /** How many contacts are in it now. */
  peopleNow: number;
  /** How many. */
  steps: number;
  shape: Shape;
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  steps: CampaignSteps;
  starts: PluginStarts;
  questions: PluginQuestions;
  rules: PluginRules;
  timeZone: () => Promise<string>;
  runs: Pick<CampaignRuns, 'startByHand' | 'momentFor' | 'findExit'>;
  maker: Maker;
  mail: Mail;
  currentLine: CurrentLine;
  following: EmailFollowing['current'];
  vault: Vault;
  /** The hosts that an administrator allows. */
  hosts: () => Promise<string[]>;
}

/** The routes of campaigns, at `/auth/api/campaigns`. */
export function campaignsRouter({
  db,
  allow,
  steps,
  starts,
  questions,
  rules,
  timeZone,
  runs,
  following,
  vault,
  hosts,
  ...tools
}: Options) {
  const router = Router();
  const problemsOf = campaignProblems({
    ...{ db, steps, starts, questions, rules, timeZone, following, hosts },
    maker: tools.maker,
  });
  const subjectsOf = subjectsWith(questions);

  router.get('/', allow('campaigns.view'), async (_request, response) => {
    const campaigns = await db
      .selectFrom('campaigns')
      .leftJoin('users', 'users.id', 'campaigns.changedBy')
      .select(['campaigns.id', 'campaigns.name', 'draft'])
      .select(['changedAt', 'users.name as changedBy', 'liveVersion', 'stoppedAt'])
      .select(['pausedAt', 'plannedVersion'])
      .select((row) =>
        row
          .selectFrom('campaignRuns')
          .select(sql<number>`count(distinct contact_id)::int`.as('count'))
          .whereRef('campaignId', '=', 'campaigns.id')
          .where('endedAt', 'is', null)
          .as('peopleNow'),
      )
      .where('campaigns.deletedAt', 'is', null)
      .orderBy('changedAt', 'desc')
      .orderBy('campaigns.id')
      .execute();
    const rows = campaigns.map(
      ({
        draft: { steps },
        liveVersion,
        stoppedAt,
        pausedAt,
        plannedVersion,
        ...campaign
      }): CampaignRow => ({
        ...campaign,
        status: statusOf({ liveVersion, stoppedAt, pausedAt, plannedVersion }),
        peopleNow: campaign.peopleNow ?? 0,
        ...{ steps: allSteps(steps).length, shape: shapeOf(steps) },
      }),
    );
    response.json(rows);
  });

  router.post('/', allow('campaigns.edit'), async (request, response) => {
    const { name, start } = NewCampaign.parse(request.body);
    const id = await db.transaction().execute(async (transaction) => {
      const id = await add(transaction, request, name, { format: 1, start, steps: [] });
      await write(transaction, request, 'campaign.made', { id, name });
      return id;
    });
    response.status(201).json({ id });
  });

  // Before the routes with an id. Someone who makes campaigns only gets to know what there is to
  // choose, so this needs no permission for emails, forms or contacts.
  router.get('/choices', allow('campaigns.view'), async ({ user }, response) => {
    const emails = await db
      .selectFrom('emails')
      .select(['id', 'name'])
      .select(sql<boolean>`published_revision is not null`.as('published'))
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['name']))
      .execute();
    const forms = await db
      .selectFrom('forms')
      .select(['id', 'name', 'draft', 'published'])
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['name']))
      .execute();
    const segments = await db
      .selectFrom('segments')
      .select(['id', 'name', 'people'])
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['name']))
      .execute();
    const campaigns = await db
      .selectFrom('campaigns')
      .select(['id', 'name'])
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['name']))
      .execute();
    const users = await possibleOwners(db).orderBy('users.name').execute();
    const tags = user.may('contacts.view')
      ? await db
          .selectFrom('tags')
          .select('name')
          .orderBy((row) => row.fn('lower', ['name']))
          .execute()
      : [];
    const broken = new Set((await brokenSegments(db, rules)).map(({ id }) => id));
    const scores = user.may('scores.view')
      ? await db.selectFrom('scores').select(['id', 'title as name']).orderBy('id').execute()
      : [];
    const choices: CampaignChoices = {
      segments: segments.map((segment) => ({ ...segment, broken: broken.has(segment.id) })),
      ...{ scores, campaigns, users, tags: tags.map(({ name }) => name) },
      starts: [...starts.values()].map((start) => ({
        ...start,
        subjects: givenSubjects(start),
      })),
      emails,
      forms: forms.map(({ id, name, draft, published }) => ({
        ...{ id, name, published: published !== null },
        fields: entryFields(published ?? draft, questions),
        subjects: subjectsOf(published ?? draft),
      })),
      contact: await contactFields(db),
      timeZone: await timeZone(),
    };
    response.json(choices);
  });

  /**
   * What the rules of a split can be about, next to the answers. Everyone who works on campaigns can
   * use a sensitive field, but never sees what is in it. They can choose an email too, as in a step.
   */
  router.get('/about', allow('campaigns.view'), async ({ user }, response) => {
    const may = (key: string) =>
      ['contacts.sensitive', 'emails.view'].includes(key) || user.may(key);
    const about = await aboutRules(db, { ...user, may }, { rules, following });
    const subjects = [...about.subjects, ...(await campaignSubjects(db))];
    response.json({ ...about, subjects });
  });

  /** The links in an email that is published, and what Vocator counts in it. */
  router.get('/followed/:id', allow('campaigns.view'), async ({ params }, response) => {
    const { id } = Id.parse(params);
    const nothing: FollowedEmail = { links: [], former: {}, clicks: false, opens: 'off' };
    response.json((await readFollowed(db, id, await following())) ?? nothing);
  });

  /** What other systems sent with the start of this campaign, with the last values as examples. */
  router.get('/:id/event', allow('campaigns.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    await findDraft(db, id);
    const last = await lastEvent(db, id, user);
    const examples = Object.fromEntries(
      Object.entries(last?.values ?? {}).map(([name, value]) => [
        name,
        String(value).slice(0, 200),
      ]),
    );
    response.json({
      ...{ names: await learnedNames(db, id), examples, at: last?.at ?? null },
    } satisfies CampaignEvent);
  });

  /** Someone pastes an example, before the first request. */
  router.post('/:id/event', allow('campaigns.edit'), async ({ params, body }, response) => {
    const { id } = Id.parse(params);
    const { data } = PastedEvent.parse(body);
    const { draft } = await findDraft(db, id);
    if (draft.start.type !== 'event') {
      throw fail(409, 'This campaign starts in another way.', 'other-start');
    }
    await learn(db, id, valuesIn(data), null);
    response.json({ id });
  });

  /** Which campaigns need something that someone wants to delete. */
  router.get('/uses', allow('signed-in'), async ({ user, query }, response) => {
    const use = Use.parse(query);
    if (!user.may(deletes[use.type])) {
      throw notAllowed();
    }
    const campaigns = await findUses(db, steps, use);
    response.json({ count: campaigns.length, names: namesFor(user, campaigns) });
  });

  router.get('/:id', allow('campaigns.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const campaign = await db
      .selectFrom('campaigns')
      .leftJoin('users', 'users.id', 'campaigns.changedBy')
      .select(['campaigns.id', 'campaigns.name', 'draft', 'revision', 'liveRevision'])
      .select(['changedAt', 'changedBy as changedById', 'users.name as changedBy'])
      .where('campaigns.id', '=', id)
      .where('campaigns.deletedAt', 'is', null)
      .executeTakeFirst();
    if (!campaign) {
      throw noCampaign();
    }
    response.json({
      ...campaign,
      ...{ state: await readState(db, id), problems: await problemsOf(id, campaign.draft) },
    });
  });

  // The draft saves by itself, so this is not in the activity log.
  router.put('/:id', allow('campaigns.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { content, from, to } = Draft.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['revision', 'draft'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!campaign) {
        throw noCampaign();
      }
      if (!from.includes(campaign.revision)) {
        throw draftChanged();
      }
      if (kindOfStart(campaign.draft.start) !== kindOfStart(content.start)) {
        throw fail(400, 'A campaign always starts in the same way.', 'other-start');
      }
      await transaction
        .updateTable('campaigns')
        .set({ draft: content, revision: to })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
    });
    response.json({ problems: await problemsOf(id, content) });
  });

  router.put('/:id/name', allow('campaigns.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { name } = Named.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('campaigns')
        .select('name')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noCampaign();
      }
      if (old.name === name) {
        return;
      }
      await transaction
        .updateTable('campaigns')
        .set({ name, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      const details = { name: [old.name, name] };
      await write(transaction, request, 'campaign.renamed', { id, name }, details);
    });
    response.json({ id });
  });

  /** The copy has the same steps, and starts in the way that someone chooses for it. */
  router.post('/:id/copy', allow('campaigns.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params);
    const { name, start } = NewCampaign.parse(request.body);
    const id = await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['name', 'draft'])
        .where('id', '=', from)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!campaign) {
        throw noCampaign();
      }
      const id = await add(transaction, request, name, { ...campaign.draft, start });
      await copyCategories(transaction, 'campaigns', from, id);
      const details = { from: campaign.name };
      await write(transaction, request, 'campaign.copied', { id, name }, details);
      return id;
    });
    response.status(201).json({ id });
  });

  router.delete('/:id', allow('campaigns.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['name', 'createdBy', 'liveVersion', 'plannedVersion'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!campaign) {
        return;
      }
      if (campaign.liveVersion) {
        throw fail(409, 'Stop this campaign first.', 'campaign-live');
      }
      await refuseWhileLive(transaction, { type: 'campaign', id });
      // Nothing happens in it any more, so only the lists have to leave it out.
      if (campaign.plannedVersion) {
        await removePlan(transaction, id, campaign.plannedVersion);
      }
      await endRuns(transaction, id, 'stopped');
      await transaction.deleteFrom('campaignKeptStarts').where('campaignId', '=', id).execute();
      await transaction
        .updateTable('campaigns')
        .set({ deletedAt: sql`now()`, ...noPause })
        .where('id', '=', id)
        .execute();
      const { name, createdBy } = campaign;
      const item = { kind: 'campaign', id, name, ownerId: createdBy };
      await putInBin(transaction, item, byPerson(request));
      await write(transaction, request, 'campaign.deleted', { id, name });
    });
    response.json({ id });
  });

  addLiveRoutes(router, {
    ...{ db, allow, rules, problemsOf, write, timeZone, startByHand: runs.startByHand },
    usesOf: (content) => usesOf(steps, content),
  });
  addSecretRoutes(router, { db, allow, vault });
  addTestRoutes(router, {
    ...{ db, allow, steps, rules, problemsOf, timeZone, ...tools },
    ...{ momentFor: runs.momentFor, findExit: runs.findExit },
    typesOf: (content) => typesOf(content, questions),
  });

  return router;
}

const subjectsWith =
  (questions: PluginQuestions) =>
  ({ blocks }: FormContent) =>
    entrySubjects(blocks, (question) => questions.baseOf(question), countries);

type ProblemOptions = Pick<
  Options,
  'db' | 'steps' | 'starts' | 'questions' | 'rules' | 'timeZone' | 'following' | 'hosts' | 'maker'
>;

/** Finds what a campaign misses. */
function campaignProblems(options: ProblemOptions) {
  const { db, steps, starts, questions, rules, timeZone, following, hosts, maker } = options;
  const subjectsOf = subjectsWith(questions);
  /** Everything that is missing, from the start to the last step. */
  return async function problemsOf(
    id: string,
    { start, exits, steps: all, spam }: CampaignContent,
  ): Promise<CampaignProblem[]> {
    const form = await findForm(db, start);
    const given = start.type === 'plugin' ? starts.get(start.start) : undefined;
    const problems: CampaignProblem[] = [];
    if (start.type === 'segment') {
      const segment =
        start.segment &&
        (await db
          .selectFrom('segments')
          .select('id')
          .where('id', '=', start.segment)
          .where('deletedAt', 'is', null)
          .executeTakeFirst());
      if (!segment) {
        problems.push({ at: 'start', problem: start.segment ? 'segment-gone' : 'no-segment' });
      }
    } else if (start.type === 'plugin') {
      if (!given) {
        const detail = start.pluginName || sure(start.start.split(':')[0]);
        problems.push({ at: 'start', problem: 'start-gone', detail });
      }
    } else if (start.type === 'form' && !start.form) {
      problems.push({ at: 'start', problem: 'no-form' });
    } else if (start.type === 'form' && !form) {
      problems.push({ at: 'start', problem: 'form-gone' });
    } else if (form && !form.published) {
      problems.push({ at: 'start', problem: 'form-draft', detail: form.name });
    }
    if (!all.length) {
      problems.push({ at: 'steps', problem: 'no-steps' });
    }
    if (spam && !spam.length) {
      problems.push({ at: 'spam', problem: 'no-steps' });
    }
    const content = form && (form.published ?? form.draft);
    const entry = content ? entryFields(content, questions) : [];
    const joined = start.type === 'segment' ? segmentFields : [];
    const sent = await eventFields(db, id, start);
    const fields = [
      ...entry,
      ...joined,
      ...sent,
      ...(given?.fields ?? []),
      ...(await contactFields(db)),
    ];
    const everywhere = [...(await readSubjects(db, rules)), ...(await campaignSubjects(db))];
    const subjects = [
      ...(content ? subjectsOf(content) : []),
      ...(given ? givenSubjects(given) : []),
      ...eventSubjects(sent),
      ...everywhere,
    ];
    if (exits && (await findBroken(db, [exits], everywhere)).length) {
      problems.push({ at: 'start', problem: 'exits' });
    }
    const settings = await following();
    const tools = {
      ...{ db, fields, subjects, starts, timeZone: await timeZone() },
      followed: (email: string) => readFollowed(db, email, settings),
      hosts: await hosts(),
    };
    const sites = await sitesOf(maker);
    for (const { id: at, settings } of [...allSteps(all), ...allSteps(spam ?? [])].filter(
      isWritten,
    )) {
      if (await missesFile(db, settings, sites)) {
        problems.push({ at, problem: 'file-gone' });
      }
    }
    return [
      ...problems,
      ...(await steps.findProblems(all, tools)),
      ...(spam ? [...(await steps.findProblems(spam, tools)), ...spamProblems(spam)] : []),
    ];
  };
}

/** The live campaigns that miss something now, which was there when they went live. */
export async function brokenCampaigns(options: ProblemOptions) {
  const problemsOf = campaignProblems(options);
  const campaigns = await options.db
    .selectFrom('campaigns')
    .innerJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
    .select(['campaigns.id', 'name', 'content'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const broken: { id: string; name: string }[] = [];
  for (const { id, name, content } of campaigns) {
    const problems = await problemsOf(id, content);
    // After a date has passed, a live campaign just goes on.
    if (problems.some(({ problem }) => problem !== 'date-past')) {
      broken.push({ id, name });
    }
  }
  return broken;
}

/** It comes back stopped, with all versions and results. */
export const campaignInBin: BinKind = {
  ...{ id: 'campaign', permission: 'campaigns.delete' },
  async restore(db, id) {
    await db.updateTable('campaigns').set({ deletedAt: null }).where('id', '=', id).execute();
  },
  async erase(db, id) {
    await db.deleteFrom('campaigns').where('id', '=', id).execute();
    await forgetUnused(db);
  },
};

async function findDraft(db: Kysely<Database>, id: string) {
  const campaign = await db
    .selectFrom('campaigns')
    .select('draft')
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (!campaign) {
    throw fail(404, 'This campaign does not exist.', 'no-campaign');
  }
  return campaign;
}

const findForm = async (db: Kysely<Database>, start: CampaignStart) => {
  const form = formOf(start);
  return form
    ? db
        .selectFrom('forms')
        .select(['name', 'draft', 'published'])
        .where('id', '=', form)
        .where('deletedAt', 'is', null)
        .executeTakeFirst()
    : undefined;
};

/** What comes with someone who joined a segment. */
const segmentFields: CampaignField[] = [
  { id: 'segment:name', title: 'Name of the segment', type: 'text' },
  { id: 'segment:joined', title: 'Joined the segment on', type: 'date-time' },
];

/** The answers of a form, as the steps of a campaign can use them. */
export const entryFields = (
  { blocks }: Pick<FormContent, 'blocks'>,
  questions: Pick<PluginQuestions, 'baseOf'>,
): CampaignField[] =>
  questionsIn(blocks).map((question) => ({
    ...{ id: `entry:${question.name}`, title: question.title || question.name },
    type: question.type === 'plugin' ? questions.baseOf(question) : answerType(question),
  }));

/** What an email in this campaign can fill in, next to the fields of the contact. */
export async function startSources(
  db: Kysely<Database>,
  questions: Pick<PluginQuestions, 'baseOf'>,
  starts: PluginStarts,
  id: string,
): Promise<MergeSource[]> {
  const campaign = await db
    .selectFrom('campaigns')
    .select('draft')
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (campaign?.draft.start.type === 'segment') {
    const nl = ['Naam van het segment', 'In het segment gekomen op'];
    const fields = segmentFields.map(({ id, title }, index) => ({
      ...{ id, title, titles: { nl: sure(nl[index]) }, sample: '' },
    }));
    return [{ id: 'segment', title: 'Segment', titles: { nl: 'Segment' }, fields }];
  }
  if (campaign?.draft.start.type === 'plugin') {
    const start = starts.get(campaign.draft.start.start);
    if (!start?.fields.length) {
      return [];
    }
    const fields = start.fields.map(({ type: _, ...field }) => ({ ...field, sample: '' }));
    return [{ id: 'start', title: start.title, titles: start.titles, fields }];
  }
  if (campaign?.draft.start.type === 'event') {
    const fields = (await eventFields(db, id, campaign.draft.start)).map((field) => ({
      ...{ id: field.id, title: field.title, titles: {}, sample: '' },
    }));
    const title = {
      title: 'Data from another system',
      titles: { nl: 'Gegevens van een ander systeem' },
    };
    return fields.length ? [{ id: 'event', ...title, fields }] : [];
  }
  const form = campaign && (await findForm(db, campaign.draft.start));
  if (!form) {
    return [];
  }
  const fields = entryFields(form.published ?? form.draft, questions).map(({ id, title }) => ({
    ...{ id, title, titles: {}, sample: '' },
  }));
  const title = `Entry of ${form.name}`;
  return [{ id: 'entry', title, titles: { nl: `Inzending van ${form.name}` }, fields }];
}

const contactFields = async (db: Kysely<Database>): Promise<CampaignField[]> =>
  (await readFields(db)).map(({ name, title, type }) => ({ id: `contact:${name}`, title, type }));

/** There are never so many campaigns that the database has to look inside them. */
export async function findUses(
  db: Kysely<Database>,
  steps: CampaignSteps,
  { type, id }: CampaignUse,
) {
  const campaigns = await db
    .selectFrom('campaigns')
    .select(['id', 'name', 'draft'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    // One that looks at itself goes away with it.
    .$if(type === 'campaign', (query) => query.where('id', '!=', id))
    .execute();
  return campaigns.filter(({ draft }) =>
    usesOf(steps, draft).some((use) => use.type === type && use.id === id),
  );
}

/** Someone who may not see campaigns only hears how many there are. */
const namesFor = (user: Pick<User, 'may'>, campaigns: { name: string }[]) =>
  user.may('campaigns.view') ? campaigns.slice(0, 5).map(({ name }) => name) : [];

async function add(db: Kysely<Database>, { user }: Request, name: string, draft: CampaignContent) {
  const revision = crypto.randomUUID().replaceAll('-', '');
  const { id } = await db
    .insertInto('campaigns')
    .values({ name, draft, revision, createdBy: user.id, changedBy: user.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

const write = (
  db: Kysely<Database>,
  request: Request,
  kind: Kind,
  subject: { id: string; name: string },
  details = {},
) => record(db, { kind, userId: request.user.id, subject, details, address: request.ip });

const noCampaign = () => fail(404, 'This campaign does not exist.', 'no-campaign');
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed');
