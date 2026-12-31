import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { addEvent, type ContactChanges, type ShownPoints } from './contact-events.ts';
import { currentId, mayDo, noContact } from './contacts.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import { mostAtOnce } from './score-changes.ts';
import { levelAt, mostPoints, noScore, readScores, type Level } from './scores.ts';
import { sure } from './sure.ts';
import { dayIn } from './time-zone.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Someone without a row has zero points. Change it only with `changePoints`. */
    contactScores: { contactId: string; scoreId: string; points: number };
    /** The points at the end of each day on which they changed, for the graph. */
    contactScoreDays: { contactId: string; scoreId: string; day: string; points: number };
  }
}

/** Points to add, which can be below zero, or what the score becomes. */
export type PointChange = { scoreId: string } & ({ add: number } | { set: number });

/** What a change did with one score. */
export interface Changed {
  score: { id: string; title: string };
  from: number;
  to: number;
  shown: ShownPoints;
  /** The names of the level before and after, when it is another one. */
  level?: [string, string];
}

/**
 * Everything that changes the points of a contact goes through here, in the transaction of what
 * caused it. Any number of changes at the same moment all count. It gives what really changed, which
 * is nothing for an anonymous contact, for someone who is left out of scores, and for a deleted score.
 *
 * The timeline is up to who calls it: put `pointsOf` in the `points` of the line about what happened,
 * and call `tellLevels` after that line.
 */
export async function changePoints(
  db: Kysely<Database>,
  contactId: string,
  changes: PointChange[],
  timeZone: string,
): Promise<Changed[]> {
  if (!changes.length) {
    return [];
  }
  const wanted = new Map<string, { base: number | null; add: number }>();
  for (const change of changes) {
    const { base, add } = wanted.get(change.scoreId) ?? { base: null, add: 0 };
    wanted.set(
      change.scoreId,
      'set' in change ? { base: change.set, add: 0 } : { base, add: add + change.add },
    );
  }
  const rows = [...wanted].map(([id, { base, add }]) => ({ id, base, add }));
  const clamp = (points: unknown) =>
    sql`least(greatest(${points}, ${-mostPoints}::bigint), ${mostPoints}::bigint)::int`;
  const change = (id: string) =>
    // The lock on the contact makes changes wait for each other, and for leaving someone out.
    sql<{ scoreId: string; before: number | null; after: number }>`
      with wanted as (
        select id, base, add from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
          as wanted (id uuid, base bigint, add bigint)
      ), contact as (
        select id from contacts
        where id = ${id} and known and left_out_of_scores_at is null
        for no key update
      ), score as (
        select id from scores where id in (select id from wanted) for key share
      )
      insert into contact_scores (contact_id, score_id, points)
      select contact.id, score.id, ${clamp(sql`coalesce(base, 0) + add`)}
      from contact, score join wanted on wanted.id = score.id
      on conflict (contact_id, score_id) do update set points = (
        select ${clamp(sql`coalesce(base, contact_scores.points::bigint) + add`)}
        from wanted where wanted.id = contact_scores.score_id
      )
      returning score_id, old.points as before, new.points as after`.execute(db);
  let { rows: changed } = await change(contactId);
  if (!changed.length) {
    // Someone can merge the contact into another one while this waits.
    const now = await currentId(db, contactId);
    if (now === contactId) {
      return [];
    }
    contactId = now;
    ({ rows: changed } = await change(now));
  }
  const real = changed.filter(({ before, after }) => (before ?? 0) !== after);
  if (!real.length) {
    return [];
  }
  await db
    .insertInto('contactScoreDays')
    .values(
      real.map(({ scoreId, after: points }) => ({
        ...{ contactId, scoreId, points },
        day: sql<string>`(clock_timestamp() at time zone ${timeZone})::date`,
      })),
    )
    .onConflict((conflict) =>
      conflict
        .columns(['contactId', 'scoreId', 'day'])
        .doUpdateSet({ points: sql`excluded.points` }),
    )
    .execute();
  return (await readScores(db)).flatMap(({ id, title, levels }) => {
    const row = real.find(({ scoreId }) => scoreId === id);
    if (!row) {
      return [];
    }
    const from = row.before ?? 0;
    const isSet = (wanted.get(id)?.base ?? null) !== null;
    return {
      ...describe({ id, title }, levels, from, row.after),
      shown: { title, ...(isSet ? { set: row.after } : { add: row.after - from }) },
    };
  });
}

function describe(score: Changed['score'], levels: Level[], from: number, to: number) {
  const [before, after] = [levelAt(levels, from), levelAt(levels, to)];
  return {
    ...{ score, from, to },
    ...(before.id !== after.id && { level: [before.title, after.title] as [string, string] }),
  };
}

/** For the line in the timeline about what gave the points. */
export const pointsOf = (changed: Changed[]): Pick<ContactChanges, 'points'> =>
  changed.length ? { points: changed.map(({ shown }) => shown) } : {};

/** Adds a line for each new level, with the same cause as the line about what happened. */
export async function tellLevels(
  db: Kysely<Database>,
  contactId: string,
  changed: Changed[],
  { userId, ...cause }: Omit<ContactChanges, 'points' | 'score' | 'level'> & { userId?: string },
) {
  for (const { score, level } of changed) {
    if (level) {
      const details = { ...cause, score, level };
      await addEvent(db, { contactId, kind: 'score.level', userId, details });
    }
  }
}

/** A line in the timeline: its id, or what it is about, such as the click with this id. */
export type Line = string | { kind: string; about: string[]; id: string };

/**
 * Changes points because of something that has a line in the timeline already. The points come on that
 * line, and after it there is a line for each new level. Give it the transaction of what happened.
 */
export async function changeWithLine(
  db: Kysely<Database>,
  contactId: string,
  changes: PointChange[],
  line: Line,
  timeZone: string,
): Promise<Changed[]> {
  const changed = await changePoints(db, contactId, changes, timeZone);
  if (!changed.length) {
    return changed;
  }
  // The contact is locked now, so nobody else changes this line.
  const found = await db
    .selectFrom('contactEvents')
    .select(['id', 'contactId', 'userId', 'details'])
    .where('contactId', '=', await currentId(db, contactId))
    .$if(typeof line === 'string', (query) => query.where('id', '=', line as string))
    .$if(typeof line !== 'string', (query) => {
      const { kind, about, id } = line as Exclude<Line, string>;
      return query
        .where('kind', '=', kind)
        .where(sql<boolean>`details #>> ${sql.val(`{${about.join(',')}}`)}::text[] = ${id}`);
    })
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  const { points = [], ...details } = (found?.details ?? {}) as ContactChanges;
  if (found) {
    await db
      .updateTable('contactEvents')
      .set({
        details: { ...details, points: addUp([...points, ...changed.map(({ shown }) => shown)]) },
      })
      .where('id', '=', found.id)
      .execute();
  }
  const { form, email, campaign, plugin, app, website } = details;
  const cause = { form, email, campaign, plugin, app, website, userId: found?.userId ?? undefined };
  await tellLevels(db, found?.contactId ?? contactId, changed, cause);
  return changed;
}

/** One label for each score, because a visit can give points for many pages. */
function addUp(all: ShownPoints[]) {
  const sums: ShownPoints[] = [];
  for (const points of all) {
    const same = sums.find(({ title }) => title === points.title);
    if (same && 'add' in same && 'add' in points) {
      same.add += points.add;
    } else {
      sums.push({ ...points });
    }
  }
  return sums.filter((points) => !('add' in points) || points.add);
}

/** Changes points because of the scores themselves, so each of them is a line in the timeline. */
export async function saveChange(
  db: Kysely<Database>,
  contactId: string,
  changes: PointChange[],
  cause: Pick<ContactChanges, 'why' | 'app' | 'plugin'> & { userId?: string },
  timeZone: string,
) {
  const changed = await changePoints(db, contactId, changes, timeZone);
  const { userId, ...details } = cause;
  for (const one of changed) {
    await addEvent(db, {
      ...{ contactId, kind: 'score.changed', userId },
      details: { ...details, score: one.score, ...pointsOf([one]) },
    });
  }
  await tellLevels(db, contactId, changed, cause);
}

/** Two years, as long as the longest graph. */
const mostDays = 730;

/**
 * Forgets the days that are older than any graph shows. The last one before that stays, because it
 * says with how many points the graph starts.
 */
export const forgetDays = (db: Kysely<Database>) =>
  sql`
    delete from contact_score_days old
    where day < current_date - ${mostDays}::int and exists (
      select from contact_score_days newer
      where newer.contact_id = old.contact_id and newer.score_id = old.score_id
        and newer.day > old.day and newer.day <= current_date - ${mostDays}::int
    )`.execute(db);

/**
 * Deletes everything about the scores of a contact, also what the timeline says about them. That
 * someone left them out stays. Give it a transaction in which the contact is locked.
 */
async function forgetScores(db: Kysely<Database>, contactId: string) {
  // The days go with it.
  await db.deleteFrom('contactScores').where('contactId', '=', contactId).execute();
  await db.deleteFrom('scoreRuleContacts').where('contactId', '=', contactId).execute();
  await db
    .deleteFrom('contactEvents')
    .where('contactId', '=', contactId)
    .where('kind', 'in', ['score.changed', 'score.level'])
    .execute();
  await sql`
    update contact_events set details = details - 'points'
    where contact_id = ${contactId} and details ? 'points'`.execute(db);
}

/**
 * Adds up the points of two contacts that become one, also those of every day in the graph. When one
 * of the two is left out of scores, the one that stays is too. Give it the transaction in which both
 * are locked, before the old one is deleted.
 */
export async function mergeScores(
  db: Kysely<Database>,
  { oldId, contactId }: { oldId: string; contactId: string },
): Promise<Changed[]> {
  const both = [oldId, contactId];
  const leftOut = await db
    .selectFrom('contacts')
    .select((row) => row.fn.min('leftOutOfScoresAt').as('since'))
    .where('id', 'in', both)
    .executeTakeFirstOrThrow();
  if (leftOut.since) {
    await db
      .updateTable('contacts')
      .set({ leftOutOfScoresAt: leftOut.since })
      .where('id', '=', contactId)
      .execute();
    await forgetScores(db, contactId);
    return [];
  }
  // What counted once for one of them does not count again.
  await sql`
    insert into score_rule_contacts (rule_id, contact_id, day)
    select rule_id, ${contactId}, day from score_rule_contacts where contact_id = ${oldId}
    on conflict (rule_id, contact_id)
      do update set day = greatest(score_rule_contacts.day, excluded.day)`.execute(db);
  const { rows: added } = await sql<{ scoreId: string; before: number | null; after: number }>`
    insert into contact_scores (contact_id, score_id, points)
    select ${contactId}, score_id, points from contact_scores where contact_id = ${oldId}
    on conflict (contact_id, score_id) do update set points = least(greatest(
      contact_scores.points::bigint + excluded.points, ${-mostPoints}::bigint
    ), ${mostPoints}::bigint)::int
    returning score_id, old.points as before, new.points as after`.execute(db);
  // On a day that only one of them has, the other still had the points of an earlier day.
  const pointsOn = (id: string) => sql`coalesce((
    select points from contact_score_days before
    where before.contact_id = ${id} and before.score_id = days.score_id and before.day <= days.day
    order by before.day desc limit 1
  ), 0)::bigint`;
  await sql`
    insert into contact_score_days (contact_id, score_id, day, points)
    select ${contactId}, score_id, day, least(greatest(
      ${pointsOn(oldId)} + ${pointsOn(contactId)}, ${-mostPoints}::bigint
    ), ${mostPoints}::bigint)::int
    from (
      select distinct score_id, day from contact_score_days
      where contact_id in (${oldId}, ${contactId})
    ) days
    on conflict (contact_id, score_id, day) do update set points = excluded.points`.execute(db);
  return (await readScores(db)).flatMap(({ id, title, levels }) => {
    const row = added.find(({ scoreId }) => scoreId === id);
    const from = row?.before ?? 0;
    return !row || row.after === from
      ? []
      : {
          ...describe({ id, title }, levels, from, row.after),
          shown: { title, add: row.after - from },
        };
  });
}

const Contact = z.object({ id: z.uuid() });
const Period = z.object({ days: z.coerce.number().int().min(1).max(mostDays).default(90) });
const ByHand = z.object({
  scoreId: z.uuid(),
  way: z.enum(['add', 'take', 'set']),
  points: z.int(),
  reason: Words(500).pipe(z.string().trim()),
});
const LeftOut = z.object({ leftOut: z.boolean() });

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  timeZone: () => Promise<string>;
}

/** The routes of the scores of a contact, at `/auth/api/contacts/<id>/scores`. */
export function contactScoresRouter({ db, allow, timeZone }: Options) {
  const router = Router();

  router.get('/:id/scores', allow('scores.view'), async ({ user, params, query }, response) => {
    const id = await currentId(db, Contact.parse(params).id);
    const { days } = Period.parse(query);
    const contact = await db
      .selectFrom('contacts')
      .select('leftOutOfScoresAt')
      .select(mayDo(user, 'contacts.edit').as('mayEdit'))
      .where('id', '=', id)
      .where('known', '=', true)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    if (!contact) {
      throw noContact();
    }
    const zone = await timeZone();
    const scores = await readScores(db);
    const points = await db
      .selectFrom('contactScores')
      .select(['scoreId', 'points'])
      .where('contactId', '=', id)
      .execute();
    const changes = await db
      .selectFrom('contactScoreDays')
      .select(['scoreId', 'points', sql<string>`day::text`.as('day')])
      .where('contactId', '=', id)
      .orderBy('day')
      .execute();
    const to = dayIn(zone, new Date());
    // There is nothing to show from before Vocator had scores.
    const [first = to] = [
      ...scores.map(({ createdAt }) => dayIn(zone, createdAt)),
      ...changes.map(({ day }) => day),
    ].toSorted();
    const wanted = Temporal.PlainDate.from(to)
      .subtract({ days: days - 1 })
      .toString();
    const from = wanted > first ? wanted : first;
    response.json({
      ...{ from, to, mayEdit: contact.mayEdit, leftOutAt: contact.leftOutOfScoresAt },
      scores: contact.leftOutOfScoresAt
        ? []
        : scores.map(({ id, title, levels }) => {
            const now = points.find(({ scoreId }) => scoreId === id)?.points ?? 0;
            const own = changes.filter(({ scoreId }) => scoreId === id);
            const level = levelAt(levels, now);
            const next = levels[levels.indexOf(level) + 1];
            return {
              ...{ id, title, points: now, level: level.title },
              next: next ? { title: next.title, least: sure(next.least) } : null,
              /** With how many points the graph starts. */
              before: own.findLast(({ day }) => day < from)?.points ?? 0,
              days: own
                .filter(({ day }) => day >= from)
                .map(({ day, points }) => ({ day, points })),
            };
          }),
    });
  });

  /** Someone changes one score by hand, and says why. */
  router.post('/:id/scores', allow('scores.view'), async ({ user, params, body }, response) => {
    const { id } = Contact.parse(params);
    const { scoreId, way, points, reason: why } = ByHand.parse(body);
    if (way === 'set' ? Math.abs(points) > mostPoints : points < 1 || points > mostAtOnce) {
      throw fail(400, 'Fill in a number of points that fits.', 'score-points');
    }
    if (!why) {
      throw fail(400, 'Fill in a reason.', 'reason-needed');
    }
    const zone = await timeZone();
    await db.transaction().execute(async (transaction) => {
      const contact = await editable(transaction, user, id);
      if (contact.leftOutOfScoresAt) {
        throw fail(409, 'This contact is left out of scores.', 'left-out-of-scores');
      }
      const [score] = await readScores(transaction, scoreId);
      if (!score) {
        throw noScore();
      }
      const change = way === 'set' ? { set: points } : { add: way === 'add' ? points : -points };
      const cause = { userId: user.id, why };
      await saveChange(transaction, contact.id, [{ scoreId, ...change }], cause, zone);
    });
    response.json({ id });
  });

  /** Someone can object to it, and then nothing about their scores stays. */
  router.put(
    '/:id/scores/left-out',
    allow('scores.view'),
    async ({ user, params, body }, response) => {
      const { id } = Contact.parse(params);
      const { leftOut } = LeftOut.parse(body);
      await db.transaction().execute(async (transaction) => {
        const contact = await editable(transaction, user, id);
        if (Boolean(contact.leftOutOfScoresAt) === leftOut) {
          return;
        }
        await transaction
          .updateTable('contacts')
          .set({ leftOutOfScoresAt: leftOut ? new Date() : null })
          .where('id', '=', contact.id)
          .execute();
        if (leftOut) {
          await forgetScores(transaction, contact.id);
        }
        await addEvent(transaction, {
          ...{ contactId: contact.id, userId: user.id },
          kind: leftOut ? 'score.left-out' : 'score.let-in',
        });
      });
      response.json({ leftOut });
    },
  );

  return router;
}

/** Locks a contact that this person may change. */
async function editable(db: Kysely<Database>, user: User, id: string) {
  const contact = await db
    .selectFrom('contacts')
    .select(['id', 'leftOutOfScoresAt'])
    .where('id', '=', await currentId(db, id))
    .where('known', '=', true)
    .where(user.reach('contacts.edit', 'contacts.ownerId'))
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (!contact) {
    throw noContact();
  }
  return contact;
}
