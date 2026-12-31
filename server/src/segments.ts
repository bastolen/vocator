import { Router } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { freeName, putInBin, type BinKind } from './bin.ts';
import { brokenSegments } from './broken-segments.ts';
import { byPerson, recordBy, type By } from './by.ts';
import { endLeft, startJoined } from './campaign-segments.ts';
import { refuseWhileLive } from './campaign-uses.ts';
import { copyCategories } from './category-links.ts';
import { addEvent, type AppName, type ContactChanges } from './contact-events.ts';
import { lockFields } from './contacts.ts';
import { Words } from './email-content.ts';
import type { EmailFollowing } from './email-following.ts';
import { fail, isTaken } from './errors.ts';
import { isInBroadcast } from './in-broadcast.ts';
import { notAllowed } from './permissions.ts';
import { aboutRules, checkUse, findClosed, noSegment, sensitiveSegments } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { areSame, Rules, type RuleGroup } from './rules.ts';
import {
  hideMoves,
  lockRules,
  movedDetails,
  recount,
  segmentsIn,
  usersOf,
} from './segment-uses.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    segments: {
      id: Generated<string>;
      name: string;
      description: Generated<string>;
      rules: ColumnType<RuleGroup, string | undefined, string>;
      createdBy: string | null;
      createdAt: Generated<Date>;
      rulesChangedAt: Generated<Date>;
      updatedAt: ColumnType<Date | null, never, Date>;
      people: Generated<number>;
      withEmail: Generated<number>;
      withPhone: Generated<number>;
      joined: Generated<number>;
      left: Generated<number>;
      /** Since when it is in the bin. */
      deletedAt: ColumnType<Date | null, never, Date | null>;
    };
    segmentCounts: {
      segmentId: string;
      at: Generated<Date>;
      people: number;
      joined: number;
      left: number;
    };
    segmentMembers: { segmentId: string; contactId: string; joinedAt: Generated<Date> };
    segmentChoices: {
      segmentId: string;
      contactId: string;
      included: boolean;
      chosenBy: string | null;
      /** The app that chose it with the API. */
      chosenApp: ColumnType<AppName | null, string | null | undefined, string | null>;
      chosenAt: Generated<Date>;
    };
  }
}

const pageSize = 50;

/** One moment in the graph. For a day, a week or a month, it is the first day. */
interface Point {
  at: string;
  people: number;
  joined: number;
  left: number;
}

const mostName = 100;
const Name = Words(mostName).pipe(z.string().trim().min(1));
const Description = Words(500).pipe(z.string().trim());
export const NewSegment = z.object({
  name: Name,
  description: Description.default(''),
  rules: Rules.optional(),
});
export const ChangedSegment = z
  .object({ name: Name, description: Description, rules: Rules })
  .partial();
const Copy = z.object({ name: Name, description: Description.optional() });
const Id = z.object({ id: z.uuid() });
const People = z.object({
  show: z.enum(['in', 'added', 'removed']).default('in'),
  page: z.int().min(1).max(1_000_000).default(1),
});
const ByHand = z.object({
  contactId: z.uuid(),
  /** Nothing leaves it to the rules again, from the next update on. */
  choice: z.enum(['in', 'out']).nullable(),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  rules: PluginRules;
  timeZone: () => Promise<string>;
  following: EmailFollowing['current'];
}

/** The routes of segments, at `/auth/api/segments`. */
export function segmentsRouter({ db, allow, rules: pluginRules, timeZone, following }: Options) {
  const router = Router();

  router.get('/', allow('segments.view'), async ({ user }, response) => {
    const segments = await db
      .selectFrom('segments')
      .select(['id', 'name', 'description', 'rules', 'rulesChangedAt', 'updatedAt'])
      .select(['people', 'withEmail', 'withPhone'])
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['name']))
      .execute();
    const closed = await findClosed(db, user, pluginRules);
    const broken = new Set((await brokenSegments(db, pluginRules)).map(({ id }) => id));
    response.json(
      segments.map(({ rules, ...segment }) => ({
        ...segment,
        hasRules: rules.rules.length > 0,
        closed: closed.has(segment.id),
        broken: broken.has(segment.id),
      })),
    );
  });

  /** What rules can be about, for the screen that makes them. */
  router.get('/about', allow('segments.view'), async ({ user }, response) => {
    response.json(await aboutRules(db, user, { rules: pluginRules, following }));
  });

  router.post('/', allow('segments.edit'), async (request, response) => {
    const segment = NewSegment.parse(request.body);
    const id = await db
      .transaction()
      .execute((transaction) => addSegment(transaction, segment, byPerson(request), pluginRules));
    response.status(201).json({ id });
  });

  /** The segments of one contact, for its page. */
  router.get('/of/:id', allow('contacts.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    if (!user.may('segments.view')) {
      throw notAllowed();
    }
    await checkContact(db, user, id);
    const closed = await findClosed(db, user, pluginRules);
    const segments = await db
      .selectFrom('segments')
      .leftJoin('segmentMembers as member', (join) =>
        join.onRef('member.segmentId', '=', 'segments.id').on('member.contactId', '=', id),
      )
      .leftJoin('segmentChoices as choice', (join) =>
        join.onRef('choice.segmentId', '=', 'segments.id').on('choice.contactId', '=', id),
      )
      .leftJoin('users', 'users.id', 'choice.chosenBy')
      .select(['segments.id', 'segments.name', 'member.joinedAt', 'choice.included'])
      .select(['choice.chosenAt', 'users.name as chosenBy'])
      .select(sql<string | null>`choice.chosen_app ->> 'name'`.as('chosenByApp'))
      .where('segments.deletedAt', 'is', null)
      .where((row) =>
        row.or([row('member.contactId', 'is not', null), row('choice.contactId', 'is not', null)]),
      )
      .orderBy((row) => row.fn('lower', ['segments.name']))
      .execute();
    response.json(segments.filter((segment) => !closed.has(segment.id)));
  });

  router.get('/:id', allow('segments.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    const segment = await db
      .selectFrom('segments')
      .leftJoin('users', 'users.id', 'segments.createdBy')
      .select(['segments.id', 'segments.name', 'segments.description', 'segments.rules'])
      .select(['segments.rulesChangedAt', 'segments.updatedAt', 'segments.createdAt'])
      .select('users.name as createdBy')
      .select(['segments.people', 'segments.withEmail', 'segments.withPhone'])
      .select(['segments.joined', 'segments.left'])
      .where('segments.id', '=', id)
      .where('segments.deletedAt', 'is', null)
      .executeTakeFirst();
    if (!segment) {
      throw noSegment();
    }
    const { all } = await db
      .selectFrom('contacts')
      .select((row) => row.fn.countAll<string>().as('all'))
      .where('known', '=', true)
      .executeTakeFirstOrThrow();
    const closed = (await findClosed(db, user, pluginRules)).has(id);
    const { rules, ...rest } = segment;
    response.json({ ...rest, closed, rules: closed ? null : rules, all: Number(all) });
  });

  /** How many people were in it, joined and left in each hour, day, week or month, for the graph. */
  router.get('/:id/history', allow('segments.view'), async ({ params }, response) => {
    const { id } = Id.parse(params);
    await checkThere(db, id);
    const { since } = await db
      .selectFrom('segmentCounts')
      .select((row) => row.fn.min('at').as('since'))
      .where('segmentId', '=', id)
      .executeTakeFirstOrThrow();
    if (!since) {
      return void response.json({ unit: 'hour', points: [] });
    }
    const days = (Date.now() - since.getTime()) / 86_400_000;
    const unit = days <= 2 ? 'hour' : days <= 60 ? 'day' : days <= 400 ? 'week' : 'month';
    const zone = await timeZone();
    const { rows: points } = await sql<Point>`
      select ${
        unit === 'hour' ? sql`period` : sql`to_char(period at time zone ${zone}, 'YYYY-MM-DD')`
      } as at,
        (select people from segment_counts
          where segment_id = ${id} and at < date_add(period, step, ${zone})
          order by at desc limit 1) as people,
        coalesce(sum(joined), 0)::int as joined,
        coalesce(sum("left"), 0)::int as "left"
      from (
        select ${`1 ${unit}`}::interval as step, min(at) as first
        from segment_counts where segment_id = ${id}
      ) start
      cross join
        generate_series(date_trunc(${unit}, first, ${zone}), now(), step, ${zone}) as period
      left join segment_counts on segment_id = ${id}
        and at >= period and at < date_add(period, step, ${zone})
      group by period, step order by period`.execute(db);
    response.json({ unit, points });
  });

  router.patch('/:id', allow('segments.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const change = ChangedSegment.parse(request.body);
    await db
      .transaction()
      .execute((transaction) =>
        changeSegment(transaction, id, change, byPerson(request), pluginRules),
      );
    response.json({ id });
  });

  /** With the rules and who was added or removed by hand. The people come with the next update. */
  router.post('/:id/copy', allow('segments.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params);
    const { name, description } = Copy.parse(request.body);
    const id = await explain(() =>
      db.transaction().execute(async (transaction) => {
        await lockRules(transaction);
        const old = await transaction
          .selectFrom('segments')
          .select(['name', 'description', 'rules'])
          .where('id', '=', from)
          .where('deletedAt', 'is', null)
          .executeTakeFirst();
        if (!old) {
          throw noSegment();
        }
        await checkOpen(transaction, request.user, pluginRules, from);
        const { id } = await transaction
          .insertInto('segments')
          .values({
            ...{ name, createdBy: request.user.id },
            description: description ?? old.description,
            rules: JSON.stringify(old.rules),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await transaction
          .insertInto('segmentChoices')
          .columns(['segmentId', 'contactId', 'included', 'chosenBy', 'chosenApp', 'chosenAt'])
          .expression((row) =>
            row
              .selectFrom('segmentChoices')
              .select([sql<string>`${id}::uuid`.as('segmentId'), 'contactId', 'included'])
              .select(['chosenBy', 'chosenApp', 'chosenAt'])
              .where('segmentId', '=', from),
          )
          .execute();
        await copyCategories(transaction, 'segments', from, id);
        const by = byPerson(request);
        await recordBy(transaction, by, 'segment.copied', { id, name }, { copyOf: old.name });
        return id;
      }),
    );
    response.status(201).json({ id });
  });

  /** The other segments with a rule about this one. */
  router.get('/:id/use', allow('segments.view'), async ({ params }, response) => {
    const { id } = Id.parse(params);
    await checkThere(db, id);
    response.json({ segments: await usersOf(db, id) });
  });

  router.delete('/:id', allow('segments.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db
      .transaction()
      .execute((transaction) => deleteSegment(transaction, id, byPerson(request), pluginRules));
    response.json({ id });
  });

  /** Who is in it now, or who someone added or removed by hand. */
  router.post('/:id/people', allow('contacts.view'), async ({ user, params, body }, response) => {
    const { id } = Id.parse(params);
    const { show, page } = People.parse(body);
    await checkReader(db, user, pluginRules, id);
    const people = db
      .selectFrom('contacts')
      .leftJoin('segmentMembers as member', (join) =>
        join.onRef('member.contactId', '=', 'contacts.id').on('member.segmentId', '=', id),
      )
      .leftJoin('segmentChoices as choice', (join) =>
        join.onRef('choice.contactId', '=', 'contacts.id').on('choice.segmentId', '=', id),
      )
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .$if(show === 'in', (query) => query.where('member.contactId', 'is not', null))
      .$if(show !== 'in', (query) => query.where('choice.included', '=', show === 'added'));
    const { total } = await people
      .select((row) => row.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    const found = await people
      .select(who)
      .select(['member.joinedAt', 'choice.included'])
      .orderBy('member.joinedAt', (order) => order.desc().nullsLast())
      .orderBy('contacts.id', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    response.json({ people: found, total: Number(total), pageSize });
  });

  /** This works right away, also before the next update. */
  router.post('/:id/by-hand', allow('contacts.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { contactId, choice } = ByHand.parse(request.body);
    if (!request.user.may('segments.edit')) {
      throw notAllowed();
    }
    const by = byPerson(request);
    await db.transaction().execute(async (transaction) => {
      const segment = await openByHand(transaction, id, by, pluginRules);
      await checkContact(transaction, by.user, contactId);
      await chooseByHand(transaction, segment, contactId, choice, by);
    });
    response.json({ choice });
  });

  return router;
}

/** Makes a segment, and gives its ID. Give it a transaction. */
export const addSegment = (
  db: Kysely<Database>,
  { name, description, rules }: z.infer<typeof NewSegment>,
  by: By,
  plugins: PluginRules,
) =>
  explain(async () => {
    if (rules) {
      await checkRules(db, rules, by.user, plugins);
    }
    const { id } = await db
      .insertInto('segments')
      .values({
        ...{ name, description, createdBy: by.userId ?? null },
        ...(rules && { rules: JSON.stringify(rules) }),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await recordBy(db, by, 'segment.made', { id, name });
    return id;
  });

/** Changes what is given, and leaves the rest. Give it a transaction. */
export const changeSegment = (
  db: Kysely<Database>,
  id: string,
  { rules, ...values }: z.infer<typeof ChangedSegment>,
  by: By,
  plugins: PluginRules,
) =>
  explain(async () => {
    if (rules) {
      await checkRules(db, rules, by.user, plugins, id);
    }
    const old = await db
      .selectFrom('segments')
      .select(['name', 'rules'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!old) {
      throw noSegment();
    }
    await checkOpen(db, by.user, plugins, id);
    const isNew = rules && !areSame(rules, old.rules);
    const change = {
      ...values,
      ...(isNew && { rules: JSON.stringify(rules), rulesChangedAt: sql<Date>`clock_timestamp()` }),
    };
    if (!Object.keys(change).length) {
      return;
    }
    await db.updateTable('segments').set(change).where('id', '=', id).execute();
    await recordBy(db, by, 'segment.changed', { id, name: values.name ?? old.name });
  });

/** Give it a transaction. */
export async function deleteSegment(
  db: Kysely<Database>,
  id: string,
  by: By,
  plugins: PluginRules,
) {
  await lockRules(db);
  // Without it, "not in this segment" would suddenly be everyone.
  if ((await usersOf(db, id)).length) {
    throw fail(409, 'Another segment uses this one.', 'segment-in-use');
  }
  // A segment that is left out would suddenly get it.
  if (await isInBroadcast(db, { segment: id })) {
    throw fail(
      409,
      'A broadcast that did not start yet uses this segment.',
      'segment-in-broadcast',
    );
  }
  await refuseWhileLive(db, { type: 'segment', id });
  const sensitive = await sensitiveSegments(db, plugins);
  const deleted = await db
    .updateTable('segments')
    .set({ deletedAt: sql`now()` })
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .returning(['name', 'createdBy'])
    .executeTakeFirst();
  if (!deleted) {
    throw noSegment();
  }
  // Its rules can be gone before the timelines are, such as with a field that someone deletes too.
  if (sensitive.has(id)) {
    await hideMoves(db, id);
  }
  const { name, createdBy } = deleted;
  await putInBin(db, { kind: 'segment', id, name, ownerId: createdBy }, by);
  await recordBy(db, by, 'segment.deleted', { id, name });
}

/** The next `segment:update` finds out who is in it now. Who was added or removed by hand stays so. */
export const segmentInBin: BinKind = {
  ...{ id: 'segment', permission: 'segments.delete' },
  async restore(db, id) {
    await lockRules(db);
    const { name } = await db
      .selectFrom('segments')
      .select('name')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    const others = await db
      .selectFrom('segments')
      .select('name')
      .where('deletedAt', 'is', null)
      .execute();
    const free = freeName(
      name,
      others.map((other) => other.name),
      mostName,
    );
    await db
      .updateTable('segments')
      // Until the update, it still has who was in it before.
      .set({ name: free, deletedAt: null, rulesChangedAt: sql`clock_timestamp()` })
      .where('id', '=', id)
      .execute();
    return free;
  },
  erase: (db, id) => db.deleteFrom('segments').where('id', '=', id).execute(),
};

/** The segment that `chooseByHand` needs, if this person or app may look into it. */
export async function openByHand(db: Kysely<Database>, id: string, by: By, plugins: PluginRules) {
  // An update that runs now would otherwise not see the choice, and turn it back.
  const segment = await db
    .selectFrom('segments')
    .select(['id', 'name'])
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!segment) {
    throw noSegment();
  }
  await checkOpen(db, by.user, plugins, id);
  return { ...segment, sensitive: await sensitiveSegments(db, plugins) };
}

/**
 * Adds a contact to a segment or removes them, whatever the rules say. Nothing leaves it to the rules
 * again. With `form` or `campaign`, that is why. Give it a transaction, and first look if
 * the contact is there.
 */
export async function chooseByHand(
  db: Kysely<Database>,
  segment: Awaited<ReturnType<typeof openByHand>>,
  contactId: string,
  choice: 'in' | 'out' | null,
  { userId, app, form, campaign }: Partial<By> & Pick<ContactChanges, 'form' | 'campaign'>,
) {
  const segmentId = segment.id;
  if (!choice) {
    await db
      .deleteFrom('segmentChoices')
      .where('segmentId', '=', segmentId)
      .where('contactId', '=', contactId)
      .execute();
    return;
  }
  const included = choice === 'in';
  const chosen = {
    ...{ included, chosenBy: userId ?? null, chosenApp: app ? JSON.stringify(app) : null },
    chosenAt: sql<Date>`clock_timestamp()`,
  };
  await db
    .insertInto('segmentChoices')
    .values({ segmentId, contactId, ...chosen })
    .onConflict((conflict) => conflict.columns(['segmentId', 'contactId']).doUpdateSet(chosen))
    .execute();
  const moved = included
    ? await db
        .insertInto('segmentMembers')
        .values({ segmentId, contactId })
        .onConflict((conflict) => conflict.doNothing())
        .returning('contactId')
        .execute()
    : await db
        .deleteFrom('segmentMembers')
        .where('segmentId', '=', segmentId)
        .where('contactId', '=', contactId)
        .returning('contactId')
        .execute();
  if (!moved.length) {
    return;
  }
  await addEvent(db, {
    ...{ contactId, kind: included ? 'segment.joined' : 'segment.left', userId },
    details: {
      ...movedDetails(segment, segment.sensitive, form ? 'form' : campaign ? 'campaign' : 'user'),
      ...(app && { app }),
      ...(form && { form }),
      ...(campaign && { campaign }),
    },
  });
  await recount(db, contactId, included ? 1 : -1, segmentId);
  if (included) {
    await startJoined(db, segmentId, { contactIds: [contactId] });
  } else {
    await endLeft(db, segmentId);
  }
}

const who = [
  'contacts.id',
  'contacts.firstName',
  'contacts.lastName',
  'contacts.email',
  'contacts.externalId',
] as const;

async function checkOpen(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
  id: string,
) {
  if ((await findClosed(db, user, plugins)).has(id)) {
    throw notAllowed();
  }
}

/** Whoever sees the people of a segment needs both permissions. */
async function checkReader(db: Kysely<Database>, user: User, plugins: PluginRules, id: string) {
  if (!user.may('segments.view')) {
    throw notAllowed();
  }
  await checkThere(db, id);
  await checkOpen(db, user, plugins, id);
}

async function checkThere(db: Kysely<Database>, id: string) {
  const segment = await db
    .selectFrom('segments')
    .select('id')
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (!segment) {
    throw noSegment();
  }
}

/** An anonymous visitor is no contact yet, so they cannot be in a segment. */
async function checkContact(db: Kysely<Database>, user: By['user'], id: string) {
  const contact = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', '=', id)
    .where('known', '=', true)
    .where(user.reach('contacts.view', 'contacts.ownerId'))
    .executeTakeFirst();
  if (!contact) {
    throw fail(404, 'This contact does not exist.', 'no-contact');
  }
}

/** Refuses rules that are not right, or that would make a segment wait for itself. */
async function checkRules(
  db: Kysely<Database>,
  rules: RuleGroup,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
  id?: string,
) {
  await lockRules(db);
  // Before anything else, so nobody deletes a field in the meantime.
  await lockFields(db);
  const old = id
    ? await db.selectFrom('segments').select('rules').where('id', '=', id).executeTakeFirst()
    : undefined;
  await checkUse(db, rules, user, plugins, old?.rules);
  const wanted = segmentsIn(rules);
  if (!id || !wanted.length) {
    return;
  }
  // With those in the bin, because someone can restore them.
  const segments = await db.selectFrom('segments').select(['id', 'rules']).execute();
  const others = new Map(segments.map(({ id, rules }) => [id, segmentsIn(rules)]));
  if (reaches(others, wanted, id)) {
    throw fail(400, 'A segment cannot be about itself.', 'segment-circle');
  }
}

/** Whether a segment is found by going from one to the next. */
function reaches(others: Map<string, string[]>, from: string[], id: string) {
  const seen = new Set<string>();
  const left = [...from];
  for (let next = left.pop(); next; next = left.pop()) {
    if (next === id) {
      return true;
    }
    if (seen.has(next)) {
      continue;
    }
    seen.add(next);
    left.push(...(others.get(next) ?? []));
  }
  return false;
}

async function explain<Result>(work: () => Promise<Result>) {
  try {
    return await work();
  } catch (error) {
    if (!isTaken(error)) {
      throw error;
    }
    throw fail(409, 'There is already a segment with this name.', 'segment-name-taken');
  }
}
