import { sql, type Generated, type Kysely, type RawBuilder, type SqlBool } from 'kysely';

import type {
  CampaignRun as RunOfPlugin,
  CampaignStart as StartOfPlugin,
  Database,
} from '@vocator/plugin-kit/server';

import {
  formOf,
  kindOfStart,
  segmentOf,
  type CampaignContent,
  type CampaignStart,
  type CampaignStep,
  type WaitSettings,
} from './campaign-content.ts';
import { createExits } from './campaign-exits.ts';
import { waysOf, type Way } from './campaign-paths.ts';
import {
  changeWhatIsDue,
  endWhatIsOver,
  pauseWhenManyFail,
  tellAboutPauses,
} from './campaign-pauses.ts';
import { readGiven, type Given, type PluginStarts } from './campaign-plugin-starts.ts';
import type { CampaignSteps } from './campaign-steps.ts';
import { momentOf, nextAllowed } from './campaign-time.ts';
import { createWaits, keepEvent } from './campaign-waits.ts';
import { addEvent, type AppName } from './contact-events.ts';
import { fail } from './errors.ts';
import type { FieldType, FieldValue } from './field-types.ts';
import type { Mail } from './mail.ts';
import type { PluginRules } from './rule-query.ts';
import type { Kind } from './rules.ts';
import { TimeZone } from './time-zone.ts';

/** What came with the start of a run. It is a copy, so it never changes. */
export interface Context {
  entry?: {
    id: string;
    form: { id: string; name: string };
    answers: Record<string, FieldValue>;
    /** What the options are called. */
    labels: Record<string, string | string[]>;
    /** What each answer is, for a merge tag and for a rule. */
    types: Record<string, { type?: FieldType; kind?: Kind; country?: true }>;
    /** The contact fields that the answers went to. One of them can be sensitive. */
    fields: Record<string, string>;
  };
  /** The segment that someone joined, as it was called then, and when that was. */
  segment?: { id: string; name: string; joined: string };
  given?: Given;
  /** The app that started it through the API. */
  app?: AppName;
  /** When campaigns started each other before this run, so that does not go on forever. */
  chain?: string[];
}

/** How many times campaigns can start each other in a row, within a day. */
const longestChain = 10;
const day = 24 * 60 * 60_000;

/** What came of the step that starts a campaign. */
export type StartResult = HandResult | 'not-live' | 'circle';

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
  | 'app';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    campaignVersions: {
      id: Generated<string>;
      campaignId: string;
      number: number;
      content: CampaignContent;
      uses: string;
      liveBy: string | null;
      liveByName: string | null;
      liveAt: Generated<Date>;
      gone: Generated<number>;
      endsAt: Date | null;
      language: string | null;
    };
    campaignKeptStarts: {
      id: Generated<string>;
      campaignId: string;
      contactId: string | null;
      /** Only for suspected spam, which has no contact. */
      entryId: Generated<string | null>;
      context: Context;
      once: string;
      userId: string | null;
      at: Generated<Date>;
    };
    campaignRuns: {
      id: Generated<string>;
      campaignId: string;
      versionId: string;
      contactId: string | null;
      /** Only for suspected spam, which has no contact. */
      entryId: Generated<string | null>;
      context: Context;
      once: string | null;
      startedAt: Generated<Date>;
      step: string | null;
      dueAt: Date | null;
      /** Until when it waits because this person got enough marketing emails. */
      fullUntil: Date | null;
      tries: Generated<number>;
      failingSince: Date | null;
      problem: string | null;
      failed: Generated<boolean>;
      failedAt: Date | null;
      skip: Generated<boolean>;
      endedAt: Date | null;
      reason: EndReason | null;
      /** Which of the rules for who leaves early ended it, when one of them is enough. */
      exitRule: number | null;
    };
    campaignRunSteps: {
      runId: string;
      step: string;
      at: Generated<Date>;
      path: string | null;
      details: Generated<StepDetails>;
    };
  }
}

/** What there is to say about a step, next to the path. */
export interface StepDetails {
  /** The email that it sent, and how that went. */
  sent?: string;
  status?: string;
  problem?: string;
  /** Someone let the run go on without this step. */
  skipped?: true;
  /** What came of starting a campaign. */
  started?: StartResult;
  /** Whether a colleague got an email. */
  told?: 'sent' | 'no-owner';
}

/** What a step says after it was the turn of someone. */
export interface StepResult {
  path?: string;
  /** The run ends here. */
  leave?: true;
  /** It is not done yet, so this looks again then. */
  later?: Date;
  /** This person got enough marketing emails, and can get the next one then. */
  fullUntil?: Date;
  details?: StepDetails;
  /** What it changes in Vocator, in the transaction that brings the run to its next step. */
  change?: (db: Kysely<Database>, contactId: string) => Promise<Changed | void>;
}

/** What came of a change. After `deleted`, the contact and the run are gone. */
type Changed = Pick<StepResult, 'leave' | 'details'> & { deleted?: true };

/**
 * What the steps of Vocator know about a run. Those of plugins get a part of it. On the route of
 * suspected spam there is no contact, so `contactId` is empty there.
 */
export interface RunTools extends RunOfPlugin {
  isSpam: boolean;
  /** The id of the step. */
  step: string;
  run: string;
  context: Context;
  /** Starts this campaign or another one. Give both of these a transaction. */
  startNext(
    db: Kysely<Database>,
    contactId: string,
    campaign: string,
  ): Promise<Pick<StepResult, 'leave' | 'details'>>;
  /** Ends every run of this person in another campaign. */
  leaveOther(db: Kysely<Database>, contactId: string, campaign: string): Promise<void>;
}

/** It has no use to try this again before someone changes something. */
export class CannotGoOn extends Error {}

/** The run ended while its step was busy. */
export class RunGone extends Error {}

/** How often it looks whether someone can get a marketing email again. */
const limitCheck = 60 * 60_000;

/** After how many minutes it tries a step again. The last one repeats, until a day has passed. */
const pauses = [1, 5, 15, 30, 60, 120, 240, 480];
const longest = 24 * 60 * 60_000;

interface Options {
  db: Kysely<Database>;
  steps: CampaignSteps;
  starts: PluginStarts;
  rules: PluginRules;
  timeZone: () => Promise<string>;
  mail: Mail;
  publicUrl: string;
}

interface Start {
  contactId: string;
  context: Context;
  /** The same start twice gives one run. */
  once: string;
  /** Who added this person by hand. */
  userId?: string | null;
  /** The run and the campaign with the step that starts this one. */
  from?: { run: string; id: string; name: string };
}

/**
 * Whether someone who is added by hand starts: yes, after the pause, or no because they went through it
 * before or are still in it.
 */
export type HandResult = 'started' | 'kept' | 'before' | 'busy';

type Run = Pick<
  Database['campaignRuns'],
  'campaignId' | 'versionId' | 'contactId' | 'context' | 'failingSince'
> & { id: string; step: string; tries: number; name: string; skip: boolean };

export type CampaignRuns = ReturnType<typeof createCampaignRuns>;

/** Lets contacts go through campaigns that are live. */
export function createCampaignRuns({
  db,
  steps,
  starts,
  rules,
  timeZone,
  mail,
  publicUrl,
}: Options) {
  const exits = createExits({ rules, timeZone });
  const waits = createWaits({ rules, timeZone });

  /** The time zone of someone, or that of Vocator when it is not known. */
  async function zoneOf(fields: Record<string, unknown>, isOwn: boolean | undefined) {
    const own = isOwn && TimeZone.safeParse(fields.time_zone);
    return own && own.success ? own.data : timeZone();
  }

  /** When it is the turn of someone who comes at this step now. */
  async function dueAt(
    db: Kysely<Database>,
    step: CampaignStep,
    contactId: string | null,
    context: Context,
    from = new Date(),
  ) {
    const time = timeOf(step);
    if (!time) {
      return from;
    }
    const contact = contactId
      ? await db
          .selectFrom('contacts')
          .select('fields')
          .where('id', '=', contactId)
          .executeTakeFirstOrThrow()
      : { fields: {} };
    const values: Record<string, unknown> = {
      ...prefixed('contact', contact.fields),
      ...valuesOf(context),
    };
    return momentOf(time, {
      ...{ from, timeZone: await zoneOf(contact.fields, time.ownZone) },
      valueOf: (field) => values[field],
    });
  }

  /**
   * Starts the campaigns that begin with this form. Give it the transaction that saves the entry. No
   * step happens here, so a visitor never waits for a campaign. During a pause, it is only kept.
   */
  const startWithForm = (db: Kysely<Database>, form: string, start: Start) =>
    startAll(db, sql`content #>> '{start,form}' = ${form}`, start);

  /** The same for suspected spam. It starts only the campaigns that have a route for it. */
  async function startWithSpam(db: Kysely<Database>, form: string, context: Context) {
    const start = { entryId: context.entry!.id, context, once: `spam:${context.entry!.id}` };
    const campaigns = await liveNow(db)
      .where(sql<SqlBool>`content #>> '{start,form}' = ${form} and content ? 'spam'`)
      .orderBy('campaigns.id')
      .execute();
    for (const { pausedAt, ...campaign } of campaigns) {
      if (!pausedAt) {
        await startSpam(db, campaign, start);
      } else {
        await db
          .insertInto('campaignKeptStarts')
          .values({ campaignId: campaign.id, contactId: null, ...start })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      }
    }
  }

  async function startSpam(
    db: Kysely<Database>,
    {
      id: campaignId,
      versionId,
      content,
    }: { id: string; versionId: string; content: CampaignContent },
    { entryId, context, once }: { entryId: string; context: Context; once: string },
  ) {
    const [first] = content.spam ?? [];
    if (!first) {
      return;
    }
    await db
      .insertInto('campaignRuns')
      .values({
        ...{ campaignId, versionId, contactId: null, entryId, context, once },
        ...{ step: first.id, dueAt: await dueAt(db, first, null, context) },
      })
      .onConflict((conflict) => conflict.columns(['campaignId', 'once']).doNothing())
      .execute();
  }

  /** Someone said that an entry is not spam, so it leaves the route for that. */
  async function endSpam(db: Kysely<Database>, entryId: string) {
    await db.deleteFrom('campaignKeptStarts').where('entryId', '=', entryId).execute();
    await db
      .updateTable('campaignRuns')
      .set({ endedAt: sql`clock_timestamp()`, reason: 'not-spam', dueAt: null })
      .where('entryId', '=', entryId)
      .where('endedAt', 'is', null)
      .execute();
  }

  /** The same for something that happened in a plugin, such as `shop:ordered`. A run can wait for it too. */
  async function startWithPlugin(
    db: Kysely<Database>,
    id: string,
    { contactId, once, values = {} }: StartOfPlugin,
  ) {
    const known = starts.get(id);
    if (!known) {
      throw new Error(`Nothing knows the start "${id}".`);
    }
    const given = readGiven(known, values);
    await keepEvent(db, { start: id, contactId, once, values: given.values });
    const start = { contactId, context: { given }, once: `${id}:${once}` };
    await startAll(db, sql`content #>> '{start,start}' = ${id}`, start);
  }

  async function startAll(db: Kysely<Database>, which: RawBuilder<unknown>, start: Start) {
    const campaigns = await liveNow(db)
      .where(which as RawBuilder<SqlBool>)
      .orderBy('campaigns.id')
      .execute();
    for (const { pausedAt, ...campaign } of campaigns) {
      if (pausedAt) {
        await keep(db, campaign.id, start);
      } else {
        await startOne(db, campaign, start);
      }
    }
  }

  /**
   * Starts a campaign for contacts that a colleague chose, in the order of the contacts. They have no
   * context, so an email shows its default text and a split takes the path for everyone else.
   */
  async function startByHand(
    db: Kysely<Database>,
    campaignId: string,
    { contactIds, userId }: { contactIds: string[]; userId: string },
  ): Promise<HandResult[]> {
    const campaign = await liveNow(db).where('campaigns.id', '=', campaignId).executeTakeFirst();
    if (!campaign) {
      throw fail(409, 'This campaign is not live.', 'campaign-not-live');
    }
    const { pausedAt, ...live } = campaign;
    const results: HandResult[] = [];
    for (const contactId of contactIds) {
      const start = { contactId, context: {}, once: `hand:${crypto.randomUUID()}`, userId };
      if (pausedAt) {
        await keep(db, campaignId, start);
      }
      results.push(pausedAt ? 'kept' : ((await startOne(db, live, start)) ?? 'before'));
    }
    return results;
  }

  /** Starts one campaign for a contact, for an app. It says why when no run started. */
  async function startWithApp(
    db: Kysely<Database>,
    campaignId: string,
    {
      contactId,
      given,
      app,
      userId,
    }: { contactId: string; given?: Given; app: AppName; userId?: string },
  ): Promise<{ result: Exclude<StartResult, 'circle'>; run?: string }> {
    const campaign = await liveNow(db).where('campaigns.id', '=', campaignId).executeTakeFirst();
    if (!campaign) {
      return { result: 'not-live' };
    }
    const { pausedAt, ...live } = campaign;
    const once = `app:${crypto.randomUUID()}`;
    const start = { contactId, context: { ...(given && { given }), app }, once, userId };
    if (pausedAt) {
      await keep(db, campaignId, start);
      return { result: 'kept' };
    }
    const result = (await startOne(db, live, start)) ?? 'before';
    if (result !== 'started') {
      return { result };
    }
    const { id } = await db
      .selectFrom('campaignRuns')
      .select('id')
      .where('campaignId', '=', campaignId)
      .where('once', '=', once)
      .executeTakeFirstOrThrow();
    return { result, run: id };
  }

  const keep = (db: Kysely<Database>, campaignId: string, start: Start) =>
    db
      .insertInto('campaignKeptStarts')
      .values({ campaignId, ...start })
      .onConflict((conflict) => conflict.doNothing())
      .execute();

  /** Starts who joined a segment, and what was kept during a pause, for the campaigns that go on. */
  async function startKept(signal: AbortSignal) {
    let last = '00000000-0000-0000-0000-000000000000';
    while (!signal.aborted) {
      const found = await db
        .selectFrom('campaignKeptStarts')
        .innerJoin('campaigns', 'campaigns.id', 'campaignId')
        .innerJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
        .select(['campaignKeptStarts.id', 'campaigns.id as campaignId', 'name'])
        .select(['campaignVersions.id as versionId', 'content'])
        .where('campaignKeptStarts.id', '>', last)
        .where('pausedAt', 'is', null)
        .orderBy('campaignKeptStarts.id')
        .limit(1)
        .executeTakeFirst();
      if (!found) {
        return;
      }
      const { id, campaignId, name, versionId, content } = found;
      last = id;
      await db.transaction().execute(async (transaction) => {
        // Someone can have paused or stopped it again.
        const { pausedAt, liveVersion } = await transaction
          .selectFrom('campaigns')
          .select(['pausedAt', 'liveVersion'])
          .where('id', '=', campaignId)
          .forShare()
          .executeTakeFirstOrThrow();
        if (pausedAt || liveVersion !== versionId) {
          return;
        }
        const kept = await transaction
          .deleteFrom('campaignKeptStarts')
          .where('id', '=', id)
          .returning(['contactId', 'entryId', 'context', 'once', 'userId'])
          .executeTakeFirst();
        if (!kept || !fits(kept.context, content.start)) {
          return;
        }
        const { contactId, entryId, ...start } = kept;
        const campaign = { id: campaignId, name, versionId, content };
        if (entryId) {
          await startSpam(transaction, campaign, { entryId, ...start });
        } else {
          await startOne(transaction, campaign, { contactId: contactId!, ...start });
        }
      });
    }
  }

  /**
   * Starts one contact at the first step, unless they are in the campaign already or were before.
   */
  async function startOne(
    db: Kysely<Database>,
    campaign: { id: string; name: string; versionId: string; content: CampaignContent },
    { contactId, context, once, userId, from }: Start,
  ): Promise<Exclude<HandResult, 'kept'> | undefined> {
    const { id: campaignId, name, versionId, content } = campaign;
    const { once: onlyOnce, single } = content.start;
    if (onlyOnce || single) {
      // Two starts at the same moment would otherwise not see each other.
      await sql`select pg_advisory_xact_lock(hashtext(${campaignId}), hashtext(${contactId}))`.execute(
        db,
      );
      const other = await db
        .selectFrom('campaignRuns')
        .select('endedAt')
        .where('campaignId', '=', campaignId)
        .where('contactId', '=', contactId)
        // A run that starts its own campaign again makes room for the new one.
        .$if(!onlyOnce, (query) =>
          query
            .where('endedAt', 'is', null)
            .$if(!!from, (query) => query.where('id', '!=', from!.run)),
        )
        .orderBy('endedAt', (order) => order.desc().nullsFirst())
        .limit(1)
        .executeTakeFirst();
      if (other) {
        return other.endedAt ? 'before' : 'busy';
      }
    }
    const [first] = content.steps;
    if (!first) {
      return;
    }
    // A step can take someone out of the segment and put them back, which would also never end.
    if (context.segment && (await startedToday(db, campaignId, contactId)) >= longestChain) {
      return;
    }
    const run = await db
      .insertInto('campaignRuns')
      .values({
        ...{ campaignId, versionId, contactId, context, once },
        ...{ step: first.id, dueAt: await dueAt(db, first, contactId, context) },
      })
      .onConflict((conflict) => conflict.columns(['campaignId', 'once']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!run) {
      return;
    }
    const details = {
      campaign: { id: campaignId, name, run: run.id },
      ...(context.entry && { form: { ...context.entry.form, entry: context.entry.id } }),
      ...(context.given?.title && {
        began: { title: context.given.title, titles: context.given.titles },
      }),
      ...(from && { by: { id: from.id, name: from.name } }),
      ...(context.app && { app: context.app }),
      ...(context.segment && { joined: { id: context.segment.id, name: context.segment.name } }),
    };
    const by = userId ?? undefined;
    await addEvent(db, { contactId, kind: 'campaign.started', userId: by, details });
    return 'started';
  }

  /** For the step that starts a campaign. The rules of that campaign say whether someone may start. */
  async function startNext(
    db: Kysely<Database>,
    run: Run,
    contactId: string,
    campaignId: string,
  ): Promise<Pick<StepResult, 'leave' | 'details'>> {
    const now = Date.now();
    const { chain = [], ...own } = run.context;
    const last = [...chain, new Date(now).toISOString()].slice(-longestChain - 1);
    if (last.length > longestChain && now - Date.parse(last[0]!) < day) {
      return { details: { started: 'circle' } };
    }
    const campaign = await liveNow(db).where('campaigns.id', '=', campaignId).executeTakeFirst();
    if (!campaign) {
      return { details: { started: 'not-live' } };
    }
    const { pausedAt, ...live } = campaign;
    const { start } = live.content;
    // What came with this run also belongs to a campaign with the same start.
    const context = { ...(fits(own, start) && own), chain: last };
    const from = { run: run.id, id: run.campaignId, name: run.name };
    const next = { contactId, context, once: `step:${run.id}:${run.step}` };
    if (pausedAt) {
      await keep(db, campaignId, next);
      return { details: { started: 'kept' } };
    }
    const started = (await startOne(db, live, { ...next, from })) ?? 'before';
    const isReplaced = started === 'started' && campaignId === run.campaignId && start.single;
    return { details: { started }, ...(isReplaced && { leave: true }) };
  }

  async function leaveOther(db: Kysely<Database>, contactId: string, campaignId: string) {
    await db
      .deleteFrom('campaignKeptStarts')
      .where('campaignId', '=', campaignId)
      .where('contactId', '=', contactId)
      .execute();
    await db
      .updateTable('campaignRuns')
      .set({ endedAt: sql`clock_timestamp()`, reason: 'leave', dueAt: null })
      .where('campaignId', '=', campaignId)
      .where('contactId', '=', contactId)
      .where('endedAt', 'is', null)
      .execute();
  }

  /** Does the step where someone is, and brings them to the next one. Says how it went. */
  async function advance(run: Run, ways: Map<string, Way>, content: CampaignContent) {
    const { id, step: at, contactId, context, campaignId, name } = run;
    const way = ways.get(at);
    try {
      if (!way) {
        throw new CannotGoOn('This step is not in the campaign.');
      }
      if (await exits.endEarly(db, run.versionId, content, id)) {
        return 'left';
      }
      if (run.skip) {
        // Nobody chose a path, so it is the last one, which is for everyone else.
        const path = way.paths && Object.keys(way.paths).at(-1);
        const next = path === undefined ? way.next : way.paths![path];
        await go(run, { path, details: { skipped: true } }, next, ways, content);
        return 'done';
      }
      const { step } = way;
      // It can be later than it had to be, such as after a problem or when nothing ran for a while.
      const allowed = await allowedAt(step, contactId);
      if (allowed > new Date()) {
        await stay(run, { dueAt: allowed });
        return 'later';
      }
      const result = await steps.run(step, {
        ...{ db, run: id, step: at, context, key: `${id}:${at}` },
        ...{ contactId: contactId ?? '', isSpam: contactId === null },
        campaign: { id: campaignId, name },
        values: valuesOf(context),
        startNext: (db, contactId, campaign) => startNext(db, run, contactId, campaign),
        leaveOther,
      });
      if (result.fullUntil) {
        // Someone can change the limit meanwhile, so it looks more often than that.
        const soon = new Date(Date.now() + limitCheck);
        const fullUntil = await allowedAt(step, contactId, result.fullUntil);
        await stay(run, { dueAt: fullUntil < soon ? fullUntil : soon, fullUntil });
        return 'later';
      }
      if (result.later) {
        await stay(run, { dueAt: result.later, fullUntil: null });
        return 'later';
      }
      if (way.paths && !(result.path !== undefined && Object.hasOwn(way.paths, result.path))) {
        throw new CannotGoOn('The step did not choose one of its paths.');
      }
      const next = way.paths ? way.paths[result.path!] : way.next;
      await go(run, result, result.leave ? undefined : next, ways, content);
      return 'done';
    } catch (error) {
      if (error instanceof RunGone) {
        return 'left';
      }
      return failed(run, error);
    }
  }

  /** The first moment from then on that the days and hours of the step allow. */
  async function allowedAt(step: CampaignStep, contactId: string | null, from = new Date()) {
    const time = timeOf(step);
    if (!time?.only) {
      return from;
    }
    const contact =
      contactId &&
      (await db
        .selectFrom('contacts')
        .select('fields')
        .where('id', '=', contactId)
        .executeTakeFirst());
    return nextAllowed(
      from,
      time.only,
      await zoneOf((contact && contact.fields) || {}, time.ownZone),
    );
  }

  /** Only while it is still at this step, because someone can have ended the run meanwhile. */
  const isStill = (db: Kysely<Database>, { id, step }: Run) =>
    db
      .updateTable('campaignRuns')
      .where('id', '=', id)
      .where('step', '=', step)
      .where('endedAt', 'is', null);

  const stay = (run: Run, set: { dueAt: Date; fullUntil?: Date | null }) =>
    isStill(db, run).set(set).execute();

  async function go(
    run: Run,
    { change, ...result }: StepResult,
    next: string | undefined,
    ways: Map<string, Way>,
    content: CampaignContent,
  ) {
    await db.transaction().execute(async (transaction) => {
      const following = next === undefined ? undefined : ways.get(next)!.step;
      let changed: Changed | void = undefined;
      if (change) {
        const known = await transaction
          .selectFrom('campaignRuns')
          .select('contactId')
          .where('id', '=', run.id)
          .executeTakeFirst();
        if (!known) {
          throw new RunGone();
        }
        if (!known.contactId) {
          throw new CannotGoOn('This step needs a contact.');
        }
        // Before the run, because whoever deletes or merges a contact also takes that one first.
        changed = await change(transaction, known.contactId);
        if (changed?.deleted) {
          return;
        }
      }
      const { path, leave, details = {} } = { ...result, ...changed };
      // Two contacts can become one while the step was busy.
      const now = await transaction
        .selectFrom('campaignRuns')
        .select(['contactId', 'step', 'endedAt'])
        .where('id', '=', run.id)
        .forUpdate()
        .executeTakeFirst();
      // Someone ended it meanwhile, so what the step changed goes back too.
      if (change && (!now || now.endedAt || now.step !== run.step)) {
        throw new RunGone();
      }
      if (!now) {
        return;
      }
      const reason: EndReason | undefined = leave
        ? 'leave'
        : following || (content.stay && run.contactId)
          ? undefined
          : 'end';
      await isStill(transaction, run)
        .set({ tries: 0, failingSince: null, problem: null, failedAt: null, skip: false })
        .set({ fullUntil: null })
        .set({ step: following?.id ?? null })
        .set({
          dueAt: following ? await dueAt(transaction, following, now.contactId, run.context) : null,
        })
        .set(reason ? { endedAt: sql`clock_timestamp()`, reason } : {})
        .execute();
      await transaction
        .insertInto('campaignRunSteps')
        .values({ runId: run.id, step: run.step, path: path ?? null, details })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
  }

  async function failed(run: Run, error: unknown) {
    const tries = run.tries + 1;
    const since = run.failingSince ?? new Date();
    const next = new Date(Date.now() + pauses[Math.min(tries, pauses.length) - 1]! * 60_000);
    const isOver = error instanceof CannotGoOn || next.getTime() > since.getTime() + longest;
    const problem = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    if (!(error instanceof CannotGoOn)) {
      console.error(`A step of the run ${run.id} failed.`, error);
    }
    await isStill(db, run)
      .set({ tries, failingSince: since, problem, failed: isOver, failedAt: new Date() })
      .set({ fullUntil: null })
      .set(isOver ? {} : { dueAt: next })
      .execute();
    await pauseWhenManyFail(db, run);
    return 'failed' as const;
  }

  return {
    startWithForm,
    startWithSpam,
    endSpam,
    startWithPlugin,
    startByHand,
    startWithApp,
    momentFor: dueAt,
    findExit: exits.findExit,

    /** Does everything whose time has come, for the command `campaign:run`. */
    async run(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
      const known = new Map<string, { content: CampaignContent; ways: Map<string, Way> }>();
      const counts = { done: 0, failed: 0, later: 0, left: 0 };
      await changeWhatIsDue(db);
      await startKept(signal);
      if (!signal.aborted) {
        await endWhatIsOver(db);
      }
      const { ended, unknown } = await exits.endAllEarly(db, signal);
      counts.left += ended;
      const unknownWaits = await waits.wake(db, signal);
      while (!signal.aborted) {
        const run = await db
          .selectFrom('campaignRuns')
          .innerJoin('campaigns', 'campaigns.id', 'campaignId')
          .select(['campaignRuns.id', 'campaignId', 'versionId', 'contactId', 'context', 'name'])
          .select(['step', 'tries', 'failingSince', 'skip'])
          // The server and the database can have a slightly different clock. A next step that is due right
          // away has the time of the server, and would otherwise wait for the next command.
          .where('dueAt', '<=', sql<Date>`greatest(clock_timestamp(), ${new Date()}::timestamptz)`)
          .where('endedAt', 'is', null)
          .where('failed', '=', false)
          .where('pausedAt', 'is', null)
          .where('step', 'is not', null)
          .orderBy('dueAt')
          .limit(1)
          .$narrowType<{ step: string }>()
          .executeTakeFirst();
        if (!run) {
          break;
        }
        let version = known.get(run.versionId);
        if (!version) {
          const { content } = await db
            .selectFrom('campaignVersions')
            .select('content')
            .where('id', '=', run.versionId)
            .executeTakeFirstOrThrow();
          version = {
            content,
            ways: new Map([...waysOf(content.steps), ...waysOf(content.spam ?? [])]),
          };
          known.set(run.versionId, version);
        }
        counts[await advance(run, version.ways, version.content)]++;
      }
      const { done, failed, left } = counts;
      const isTold = await tellAboutPauses(db, { mail, publicUrl });
      log.log(
        done || failed ? `Did ${done} steps of campaigns.` : 'No step of a campaign was due.',
      );
      if (left) {
        log.log(`Left a campaign early: ${left}.`);
      }
      for (const { name, rule } of unknownWaits) {
        log.error(`People in ${name} wait too long, because nothing knows the rule "${rule}".`);
      }
      for (const { name, rule } of unknown) {
        log.error(`Nobody leaves ${name} early, because nothing knows the rule "${rule}".`);
      }
      if (failed) {
        log.error(`Did not work: ${failed}. Those are tried again, or wait for someone.`);
      }
      if (signal.aborted) {
        log.log('Stopped. The next time goes on from here.');
      }
      if (!isTold) {
        log.error(
          'Could not send an email about a campaign that paused. The next time tries again.',
        );
      }
      return !failed && !unknown.length && !unknownWaits.length && isTold;
    },
  };
}

/** The campaigns that someone can start now, each with the version that new runs get. */
async function startedToday(db: Kysely<Database>, campaignId: string, contactId: string) {
  const { count } = await db
    .selectFrom('campaignRuns')
    .select((row) => row.fn.countAll<number>().as('count'))
    .where('campaignId', '=', campaignId)
    .where('contactId', '=', contactId)
    .where('startedAt', '>', new Date(Date.now() - day))
    .executeTakeFirstOrThrow();
  return Number(count);
}

const liveNow = (db: Kysely<Database>) =>
  db
    .selectFrom('campaigns')
    // The command can be a little later than the moment that someone planned.
    .innerJoin('campaignVersions', (join) =>
      join.on(
        'campaignVersions.id',
        '=',
        sql<string>`case when planned_for <= now() then planned_version else live_version end`,
      ),
    )
    .select(['campaigns.id', 'name', 'campaignVersions.id as versionId', 'content', 'pausedAt'])
    .where((row) => row.or([row('endsAt', 'is', null), row('endsAt', '>', sql<Date>`now()`)]))
    // Someone who stops it now waits, and then sees this run too.
    .forShare('campaigns');

/** The version that is live now can start with another form or segment. By hand always fits. */
const fits = ({ entry, segment, given }: Context, start: CampaignStart) =>
  (!given || given.start === kindOfStart(start)) &&
  (!entry || entry.form.id === formOf(start)) &&
  (!segment || segment.id === segmentOf(start));

/** What the steps can use of the start, by the names in merge tags. */
export const valuesOf = ({ entry, segment, given }: Context) => ({
  ...prefixed(given?.start === 'event' ? 'event' : 'start', given?.values ?? {}),
  ...prefixed('entry', entry?.answers ?? {}),
  ...(segment && { 'segment:name': segment.name, 'segment:joined': segment.joined }),
});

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
    .$if(except !== undefined, (query) => query.where('versionId', '!=', except!))
    .execute();

const timeOf = ({ type, when, settings }: CampaignStep) =>
  type === 'wait' ? (settings as WaitSettings) : when;

const prefixed = <Value>(source: string, values: Record<string, Value>): Record<string, Value> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [`${source}:${name}`, value]));
