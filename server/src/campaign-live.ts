import type { Request, Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { CampaignUse, Database, PluginContext } from '@vocator/plugin-kit/server';

import type { Kind } from './activity.ts';
import { byPerson } from './by.ts';
import { checkSteps } from './campaign-changes.ts';
import { stepsOf, type CampaignContent, type CampaignProblem } from './campaign-content.ts';
import { countRuns, findToChange, goOn, pause, takeOut, type Counted } from './campaign-control.ts';
import { endRuns } from './campaign-ends.ts';
import { addFailureRoutes } from './campaign-failures.ts';
import { noPause, noPlan, type PauseReason } from './campaign-pauses.ts';
import { addResultRoutes } from './campaign-results.ts';
import type { CampaignRuns } from './campaign-runs.ts';
import { countPresent, holdSegment, startPresent } from './campaign-segments.ts';
import { momentOf } from './campaign-time.ts';
import { currentId, noContact } from './contacts.ts';
import { fail } from './errors.ts';
import type { PluginRules } from './rule-query.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid() });
const OneVersion = Id.extend({ number: z.coerce.number().int().min(1) });
/** A moment in the time zone of Vocator. */
const Moment = z.object({ date: z.iso.date(), time: z.iso.time({ precision: -1 }) });
const Live = z.object({
  /** What someone saw, so nobody puts something live that a colleague just changed. */
  revision: z.string().max(100),
  /** Whether the runs of older versions stop now. Otherwise they finish. */
  endOlder: z.boolean().default(false),
  /** When it goes live by itself. Without it, that is now. */
  at: Moment.optional(),
  /** After this, nobody new starts. */
  until: Moment.optional(),
});
export const Continue = z.object({
  /** Whether the waits last longer by the time of the pause. Otherwise, those that ended go on now. */
  waitLonger: z.boolean(),
  /** Whether what was kept during the pause still starts a run. */
  startKept: z.boolean(),
});
const Person = z.object({ contact: z.uuid() });
const OnePerson = Id.extend(Person.shape);
const Stop = z.object({ endRuns: z.boolean() });

/** How many runs went through it, how many are in it now, and how many people those are. */
export interface RunCounts {
  /** Without those of suspected spam. */
  runs: number;
  people: number;
  runsNow: number;
  peopleNow: number;
  /** How many of those stay at a step that does not work. */
  failed: number;
  /** On the route of suspected spam, which has no contacts. */
  spam: number;
  /** How many of `runsNow` are on that route. */
  spamNow: number;
}

export interface VersionRow extends RunCounts {
  number: number;
  liveAt: Date;
  liveBy: string | null;
  isLive: boolean;
  /** It goes live by itself then. */
  plannedFor: Date | null;
  /** After this, nobody new starts. */
  endsAt: Date | null;
}

export interface CampaignState {
  /** `stopped` was live before, and `planned` was not. */
  status: 'draft' | 'planned' | 'live' | 'paused' | 'stopped';
  liveAt: Date | null;
  stoppedAt: Date | null;
  /** The number of the version that is live, or that was the last one. */
  version: number | null;
  /** Whether the draft is different from that version. */
  changed: boolean;
  /** The number that the next version gets. */
  next: number;
  /** The version that goes live by itself. */
  plan: { version: number; at: Date } | null;
  /** When the version that is live ends. */
  endsAt: Date | null;
  pause: {
    at: Date;
    by: string | null;
    /** Why Vocator did it by itself. */
    reason: PauseReason | null;
    /** How many waits ended in the meantime. */
    waited: number;
    /** How many entries were kept. */
    kept: number;
  } | null;
  counts: RunCounts;
}

export type WriteCampaign = (
  db: Kysely<Database>,
  request: Request,
  kind: Extract<Kind, `campaign.${string}`>,
  subject: { id: string; name: string },
  details?: object,
) => Promise<unknown>;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  problemsOf: (id: string, content: CampaignContent) => Promise<CampaignProblem[]>;
  usesOf: (content: CampaignContent) => CampaignUse[];
  write: WriteCampaign;
  timeZone: () => Promise<string>;
  startByHand: CampaignRuns['startByHand'];
  rules: PluginRules;
}

/** The routes to put a campaign live and to stop it, next to those in campaigns.ts. */
export function addLiveRoutes(router: Router, options: Options) {
  const { db, allow, rules, problemsOf, usesOf, write, timeZone, startByHand } = options;
  addFailureRoutes(router, options);
  addResultRoutes(router, options);

  router.post('/:id/live', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision, endOlder, at, until } = Live.parse(request.body);
    const { user } = request;
    const { draft: checked } = await find(db, id);
    if ((await problemsOf(id, checked)).length) {
      throw fail(409, 'Something is still missing in this campaign.', 'campaign-problems');
    }
    const live = await db
      .selectFrom('campaigns')
      .innerJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
      .select('content')
      .where('campaigns.id', '=', id)
      .executeTakeFirst();
    await checkSteps(db, user, stepsOf(checked), live ? stepsOf(live.content) : [], rules);
    const zone = await timeZone();
    const now = new Date();
    const toDate = (moment?: z.infer<typeof Moment>) =>
      moment ? momentOf({ type: 'at', ...moment }, { from: new Date(0), timeZone: zone }) : null;
    const [plannedFor, endsAt] = [toDate(at), toDate(until)];
    if (plannedFor && plannedFor <= now) {
      throw fail(400, 'This moment is over.', 'plan-past');
    }
    if (endsAt && endsAt <= (plannedFor ?? now)) {
      throw fail(400, 'The end is before the start.', 'end-early');
    }
    const number = await db.transaction().execute(async (transaction) => {
      if (!plannedFor) {
        await holdSegment(transaction, checked.start);
      }
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['name', 'draft', 'revision', 'plannedVersion'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!campaign) {
        throw noCampaign();
      }
      const { name, draft } = campaign;
      const isSame = JSON.stringify(draft) === JSON.stringify(checked);
      if (campaign.revision !== revision || !isSame) {
        throw draftChanged();
      }
      if (campaign.plannedVersion) {
        await removePlan(transaction, id, campaign.plannedVersion);
      }
      const { last } = await transaction
        .selectFrom('campaignVersions')
        .select((row) => row.fn.coalesce(row.fn.max('number'), sql<number>`0`).as('last'))
        .where('campaignId', '=', id)
        .executeTakeFirstOrThrow();
      const version = await transaction
        .insertInto('campaignVersions')
        .values({
          ...{ campaignId: id, number: last + 1, content: draft, liveBy: user.id },
          ...{ liveByName: user.name, uses: JSON.stringify(usesOf(draft)), endsAt },
          ...(plannedFor && { liveAt: plannedFor }),
          language: request.headers['accept-language']?.slice(0, 100) ?? null,
        })
        .returning(['id', 'number'])
        .executeTakeFirstOrThrow();
      await transaction
        .updateTable('campaigns')
        .set({ liveRevision: revision })
        .set(
          plannedFor
            ? { plannedVersion: version.id, plannedFor, plannedEndOlder: endOlder }
            : { liveVersion: version.id, stoppedAt: null },
        )
        .where('id', '=', id)
        .execute();
      const details = { version: version.number, ...(endsAt && { until: endsAt }) };
      if (plannedFor) {
        const planned = { ...details, at: plannedFor };
        await write(transaction, request, 'campaign.planned', { id, name }, planned);
      } else {
        await startPresent(transaction, id, draft.start);
        if (endOlder) {
          await endRuns(transaction, id, 'new-version', version.id);
        }
        await write(transaction, request, 'campaign.live', { id, name }, details);
      }
      return version.number;
    });
    response.json({ version: number });
  });

  /** Takes back what was planned. What is live now stays live. */
  router.delete('/:id/plan', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const { name, plannedVersion } = await findToChange(transaction, id);
      if (!plannedVersion) {
        return;
      }
      const { number } = await removePlan(transaction, id, plannedVersion);
      await write(transaction, request, 'campaign.unplanned', { id, name }, { version: number });
    });
    response.json({ id });
  });

  router.post('/:id/pause', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute((transaction) => pause(transaction, id, byPerson(request)));
    response.json({ id });
  });

  router.post('/:id/continue', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const choices = Continue.parse(request.body);
    await db
      .transaction()
      .execute((transaction) => goOn(transaction, id, choices, byPerson(request)));
    response.json({ id });
  });

  router.post('/:id/stop', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { endRuns: isEnding } = Stop.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const { name, liveVersion, plannedVersion } = await findToChange(transaction, id);
      if (plannedVersion) {
        await removePlan(transaction, id, plannedVersion);
      }
      if (liveVersion) {
        await transaction
          .updateTable('campaigns')
          .set({ liveVersion: null, stoppedAt: sql`now()`, ...noPause })
          .where('id', '=', id)
          .execute();
        await transaction.deleteFrom('campaignKeptStarts').where('campaignId', '=', id).execute();
        await write(transaction, request, 'campaign.stopped', { id, name });
      }
      // Someone can first let people finish, and end them after all.
      if (isEnding) {
        await endRuns(transaction, id, 'stopped');
      }
    });
    response.json({ id });
  });

  /** How many people start right away when the draft goes live. */
  router.get('/:id/present', allow('campaigns.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { draft } = await find(db, id);
    response.json({ people: await countPresent(db, id, draft.start) });
  });

  /** Adds one contact by hand. Many at once go through the changes of contacts. */
  router.post('/:id/people', allow('campaigns.run'), async ({ user, params, body }, response) => {
    const { id } = Id.parse(params);
    const { contact } = Person.parse(body);
    const result = await db.transaction().execute(async (transaction) => {
      const found = await transaction
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', contact)
        .where(user.reach('contacts.view', 'contacts.ownerId'))
        .forKeyShare()
        .executeTakeFirst();
      if (!found) {
        throw noContact();
      }
      const results = await startByHand(transaction, id, {
        contactIds: [contact],
        userId: user.id,
      });
      return sure(results[0]);
    });
    response.json({ result });
  });

  /** Takes one contact out, wherever they are in it and however often. */
  router.delete('/:id/people/:contact', allow('campaigns.run'), async (request, response) => {
    const { user } = request;
    const { id, contact } = OnePerson.parse(request.params);
    const wasIn = await db.transaction().execute(async (transaction) => {
      const found = await transaction
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', await currentId(transaction, contact))
        .where(user.reach('contacts.view', 'contacts.ownerId'))
        // Before the runs, as a step that changes this contact does.
        .forKeyShare()
        .executeTakeFirst();
      if (!found) {
        throw noContact();
      }
      return takeOut(transaction, id, { contactId: found.id, userId: user.id });
    });
    response.json({ wasIn });
  });

  router.get('/:id/versions', allow('campaigns.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { liveVersion, plannedVersion, plannedFor } = await find(db, id);
    const versions = await db
      .selectFrom('campaignVersions')
      .leftJoin('users', 'users.id', 'liveBy')
      .select(['campaignVersions.id', 'number', 'liveAt', 'gone', 'endsAt'])
      .select((row) => row.fn.coalesce('users.name', 'liveByName').as('liveBy'))
      .where('campaignId', '=', id)
      .orderBy('number', 'desc')
      .execute();
    const counts = new Map<string, Counted>(
      (await countRuns(db, id, 'version')).map((row) => [sure(row.version), row]),
    );
    response.json(
      versions.map(({ id, gone, ...version }): VersionRow => ({
        ...version,
        ...withGone(counts.get(id), gone),
        isLive: id === liveVersion,
        plannedFor: id === plannedVersion ? plannedFor : null,
      })),
    );
  });

  router.get('/:id/versions/:number', allow('campaigns.view'), async (request, response) => {
    const { id, number } = OneVersion.parse(request.params);
    await find(db, id);
    const version = await db
      .selectFrom('campaignVersions')
      .select(['number', 'content', 'liveAt'])
      .where('campaignId', '=', id)
      .where('number', '=', number)
      .executeTakeFirst();
    if (!version) {
      throw fail(404, 'This version does not exist.', 'no-version');
    }
    response.json(version);
  });
}

const find = async (db: Kysely<Database>, id: string) => {
  const campaign = await db
    .selectFrom('campaigns')
    .select(['draft', 'liveVersion', 'plannedVersion', 'plannedFor'])
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (!campaign) {
    throw noCampaign();
  }
  return campaign;
};

/** Nobody was in this version, unless a form was sent right after its moment. Then it stays. */
export async function removePlan(transaction: Kysely<Database>, id: string, version: string) {
  // The draft can be another one than the version that stays live.
  await transaction
    .updateTable('campaigns')
    .set({ ...noPlan, liveRevision: null })
    .where('id', '=', id)
    .execute();
  const { number, isUsed } = await transaction
    .selectFrom('campaignVersions')
    .select('number')
    .select(
      sql<boolean>`exists (select from campaign_runs where version_id = campaign_versions.id)`.as(
        'isUsed',
      ),
    )
    .where('id', '=', version)
    .executeTakeFirstOrThrow();
  if (!isUsed) {
    await transaction.deleteFrom('campaignVersions').where('id', '=', version).execute();
  }
  return { number };
}

/** Nobody knows any more who the runs of deleted contacts were, so each of those counts as a person. */
const withGone = (row: Counted | undefined, gone: number): RunCounts => ({
  runs: (row?.runs ?? 0) + gone,
  people: (row?.people ?? 0) + gone,
  runsNow: row?.runsNow ?? 0,
  peopleNow: row?.peopleNow ?? 0,
  failed: row?.failed ?? 0,
  spam: row?.spam ?? 0,
  spamNow: row?.spamNow ?? 0,
});

/** Whether it is live, and how many are in it. */
export async function readState(db: Kysely<Database>, id: string): Promise<CampaignState> {
  const campaign = await db
    .selectFrom('campaigns')
    .leftJoin('users', 'users.id', 'pausedBy')
    .select(['liveVersion', 'revision', 'liveRevision', 'stoppedAt', 'users.name as pausedBy'])
    .select(['plannedVersion', 'plannedFor', 'pausedAt', 'pauseReason'])
    .where('campaigns.id', '=', id)
    .executeTakeFirstOrThrow();
  const versions = await db
    .selectFrom('campaignVersions')
    .select(['id', 'number', 'liveAt', 'gone', 'endsAt'])
    .where('campaignId', '=', id)
    .orderBy('number', 'desc')
    .execute();
  const { liveVersion, plannedVersion, plannedFor, pausedAt } = campaign;
  const plan = versions.find(({ id }) => id === plannedVersion);
  const was = versions.filter((version) => version !== plan);
  const newest = versions.find(({ id }) => id === liveVersion) ?? was[0];
  const gone = versions.reduce((sum, { gone }) => sum + gone, 0);
  return {
    status: statusOf(campaign),
    next: (was[0]?.number ?? 0) + 1,
    plan: plan && plannedFor ? { version: plan.number, at: plannedFor } : null,
    endsAt: liveVersion ? (newest?.endsAt ?? null) : null,
    pause: pausedAt && {
      ...{ at: pausedAt, by: campaign.pausedBy, reason: campaign.pauseReason },
      ...(await countPause(db, id, pausedAt)),
    },
    liveAt: newest?.liveAt ?? null,
    stoppedAt: campaign.stoppedAt,
    version: newest?.number ?? null,
    changed: campaign.revision !== campaign.liveRevision,
    counts: withGone((await countRuns(db, id))[0], gone),
  };
}

async function countPause(db: Kysely<Database>, id: string, pausedAt: Date) {
  const { rows } = await sql<{ waited: number; kept: number }>`
    select (
      select count(*)::int from campaign_runs
      where campaign_id = ${id} and ended_at is null and not failed and step is not null
        and due_at > ${pausedAt}::timestamptz and due_at <= now()
    ) as waited, (
      select count(*)::int from campaign_kept_starts
      where campaign_id = ${id} and at > ${pausedAt}::timestamptz
    ) as kept`.execute(db);
  return sure(rows[0]);
}

export const statusOf = ({
  liveVersion,
  stoppedAt,
  pausedAt,
  plannedVersion,
}: Pick<
  Database['campaigns'],
  'liveVersion' | 'stoppedAt' | 'pausedAt' | 'plannedVersion'
>): CampaignState['status'] => {
  if (pausedAt) {
    return 'paused';
  }
  if (liveVersion) {
    return 'live';
  }
  return plannedVersion ? 'planned' : stoppedAt ? 'stopped' : 'draft';
};

const noCampaign = () => fail(404, 'This campaign does not exist.', 'no-campaign');
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed');
