import { Router } from 'express';
import { sql, type Generated, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { byPerson, recordBy, type By } from './by.ts';
import { refuseWhileLive } from './campaign-uses.ts';
import { Words } from './email-content.ts';
import { fail, isTaken } from './errors.ts';
import { FieldName } from './field-types.ts';
import type { ScoreRules } from './point-rules.ts';
import { ChangedRules } from './score-changes.ts';
import { lockRules, segmentsWithScore } from './segment-uses.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    scores: {
      id: Generated<string>;
      /** For other systems, such as `donor`. It never changes. */
      name: string;
      title: string;
      description: Generated<string>;
      createdBy: string | null;
      createdAt: Generated<Date>;
    };
    scoreLevels: {
      id: Generated<string>;
      scoreId: string;
      title: string;
      /** From how many points. Empty for the lowest, which has everything below the next one. */
      least: number | null;
    };
  }
}

export interface Level {
  id: string;
  title: string;
  least: number | null;
}

/** The most points that a score can have, and a level can start at. */
export const mostPoints = 1_000_000_000;
const mostLevels = 10;

const Title = Words(60).pipe(z.string().trim().min(1));
const Levels = z
  .array(
    z.object({
      /** Without it, it is a new level. */
      id: z.uuid().optional(),
      title: Title,
      least: z.int().min(1).max(mostPoints).nullable(),
    }),
  )
  .min(1)
  .max(mostLevels)
  .refine(
    (levels) =>
      levels.every(({ least }, place) =>
        place === 0 ? least === null : least !== null && least > (levels[place - 1]?.least ?? 0),
      ),
    'The lowest level has no limit, and each next one starts higher.',
  )
  .refine(
    (levels) => new Set(levels.map(({ title }) => title.toLowerCase())).size === levels.length,
    'Each level needs another name.',
  );
type Levels = z.infer<typeof Levels>;
const Details = {
  title: Title,
  description: Words(500).pipe(z.string().trim()),
};
const NewScore = z.object({
  ...Details,
  name: FieldName,
  description: Details.description.default(''),
  levels: Levels.optional(),
});
const ChangedScore = z.object({ ...Details, levels: Levels, rules: ChangedRules }).partial();
const Id = z.object({ id: z.uuid() });

/** What a new score has, until someone changes it. */
const usualLevels: Levels = [
  { title: 'Low', least: null },
  { title: 'Medium', least: 20 },
  { title: 'High', least: 50 },
];

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  rules: ScoreRules;
}

/** The routes of scores and their levels, at `/auth/api/scores`. */
export function scoresRouter({ db, allow, rules: scoreRules }: Options) {
  const router = Router();

  router.get('/', allow('scores.view'), async (_, response) => {
    response.json({ scores: await readScores(db) });
  });

  router.post('/', allow('scores.edit'), async (request, response) => {
    const score = NewScore.parse(request.body);
    const id = await db
      .transaction()
      .execute((transaction) => addScore(transaction, score, byPerson(request)));
    response.status(201).json({ id });
  });

  /** How many contacts would get another level, and which segments look at these levels. */
  router.post('/:id/levels/try', allow('scores.edit'), async ({ user, params, body }, response) => {
    const { id } = Id.parse(params);
    const { levels } = z.object({ levels: Levels }).parse(body);
    const old = (await readScores(db, id))[0];
    if (!old) {
      throw noScore();
    }
    checkLevels(old.levels, levels);
    await refuseUsedLevels(db, old, levels);
    const moves = movesBetween(old.levels, levels);
    response.json({
      contacts: await countIn(db, id, moves),
      segments: user.may('segments.view')
        ? await segmentsWithScore(
            db,
            old.name,
            old.levels.map(({ id }) => id),
          )
        : [],
    });
  });

  router.patch('/:id', allow('scores.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { rules, ...change } = ChangedScore.parse(request.body);
    const { user } = request;
    await db.transaction().execute(async (transaction) => {
      if (rules) {
        // First the score, so two people who change its rules wait for each other.
        await lockScore(transaction, id, change.levels !== undefined);
        await scoreRules.save(transaction, id, rules, user);
      }
      await changeScore(transaction, id, change, byPerson(request), Boolean(rules));
    });
    response.json({ id });
  });

  router.delete('/:id', allow('scores.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db
      .transaction()
      .execute((transaction) => deleteScore(transaction, id, byPerson(request)));
    response.json({ id });
  });

  return router;
}

/** The scores with their levels from low to high. The first one was there first. */
export async function readScores(db: Kysely<Database>, id?: string) {
  const scores = await db
    .selectFrom('scores')
    .select(['id', 'name', 'title', 'description', 'createdAt'])
    .$if(id !== undefined, (query) => query.where('id', '=', sure(id)))
    .orderBy('id')
    .execute();
  const levels = await db
    .selectFrom('scoreLevels')
    .select(['id', 'scoreId', 'title', 'least'])
    .orderBy(sql.ref('least'), (order) => order.asc().nullsFirst())
    .execute();
  return scores.map((score) => ({
    ...score,
    levels: levels
      .filter(({ scoreId }) => scoreId === score.id)
      .map(({ id, title, least }): Level => ({ id, title, least })),
  }));
}

/** The level that someone has with these points. */
export const levelAt = (levels: Level[], points: number) =>
  sure(levels.findLast(({ least }) => least === null || least <= points));

/** Makes a score in which everyone starts at zero, and gives its ID. Give it a transaction. */
export const addScore = (
  db: Kysely<Database>,
  { levels = usualLevels, ...score }: z.infer<typeof NewScore>,
  by: By,
) =>
  explain(async () => {
    const { id } = await db
      .insertInto('scores')
      .values({ ...score, createdBy: by.userId ?? null })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('scoreLevels')
      .values(levels.map(({ title, least }) => ({ scoreId: id, title, least })))
      .execute();
    await recordBy(db, by, 'score.made', { id, name: score.title });
    return id;
  });

/** Two people who change a score wait for each other. New points do not wait for this. */
async function lockScore(db: Kysely<Database>, id: string, hasLevels: boolean) {
  if (hasLevels) {
    // Always before the score, as when someone deletes it. Otherwise the two can wait for each other.
    await lockRules(db);
  }
  const score = await db
    .selectFrom('scores')
    .select('id')
    .where('id', '=', id)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (!score) {
    throw noScore();
  }
}

/** Changes what is given, and leaves the rest. Give it a transaction. */
export const changeScore = (
  db: Kysely<Database>,
  id: string,
  { levels, ...values }: z.infer<typeof ChangedScore>,
  by: By,
  /** Something else about it changed too, such as its rules. */
  hasMore = false,
) =>
  explain(async () => {
    await lockScore(db, id, levels !== undefined);
    const old = (await readScores(db, id))[0];
    if (!old) {
      throw noScore();
    }
    const change = Object.fromEntries(
      Object.entries(values).filter(
        ([name, value]) => value !== undefined && value !== old[name as 'title' | 'description'],
      ),
    );
    const hasOther = levels !== undefined && !areSame(old.levels, levels);
    if (!hasOther && !hasMore && !Object.keys(change).length) {
      return;
    }
    const title = values.title ?? old.title;
    if (Object.keys(change).length) {
      await db.updateTable('scores').set(change).where('id', '=', id).execute();
    }
    if (hasOther) {
      checkLevels(old.levels, levels);
      await refuseUsedLevels(db, old, levels);
      await tellMoves(db, { id, title }, movesBetween(old.levels, levels), by);
      await saveLevels(db, id, levels);
    }
    await recordBy(db, by, 'score.changed', { id, name: title });
  });

/** Everyone loses their points in it, and its line in the graph. Give it a transaction. */
export async function deleteScore(db: Kysely<Database>, id: string, by: By) {
  await lockRules(db);
  const [score] = await readScores(db, id);
  if (!score) {
    throw noScore();
  }
  // A rule never changes by itself, because then other people would be in the segment.
  if ((await segmentsWithScore(db, score.name)).length) {
    throw fail(409, 'A segment uses this score.', 'score-in-use');
  }
  await refuseWhileLive(db, { type: 'score', id: score.name });
  const deleted = await db
    .deleteFrom('scores')
    .where('id', '=', id)
    .returning('title')
    .executeTakeFirst();
  if (!deleted) {
    throw noScore();
  }
  await recordBy(db, by, 'score.deleted', { id, name: deleted.title });
}

const areSame = (old: Level[], levels: Levels) =>
  old.length === levels.length &&
  old.every(
    ({ id, title, least }, place) =>
      id === levels[place]?.id && title === levels[place].title && least === levels[place].least,
  );

/**
 * The lowest level stays the lowest, because everyone without points is in it. Then nobody without
 * points ever gets another level.
 */
function checkLevels(old: Level[], levels: Levels) {
  const ids = levels.flatMap(({ id }) => id ?? []);
  const known = new Set(old.map(({ id }) => id));
  if (
    levels[0]?.id !== old[0]?.id ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => known.has(id))
  ) {
    throw fail(409, 'Someone changed these levels. Look at them again.', 'levels-changed');
  }
}

/** Refuses to remove a level while a segment, or a campaign that is live, has a rule about it. */
async function refuseUsedLevels(
  db: Kysely<Database>,
  { name, levels: old }: { name: string; levels: Level[] },
  levels: Levels,
) {
  const removed = old.flatMap(({ id }) => (levels.some((level) => level.id === id) ? [] : id));
  if (removed.length && (await segmentsWithScore(db, name, removed)).length) {
    throw fail(409, 'A segment uses a level that you remove.', 'level-in-use');
  }
  for (const id of removed) {
    await refuseWhileLive(db, { type: 'level', id });
  }
}

async function saveLevels(db: Kysely<Database>, scoreId: string, levels: Levels) {
  const kept = levels.flatMap(({ id }) => id ?? []);
  await db
    .deleteFrom('scoreLevels')
    .where('scoreId', '=', scoreId)
    .where('id', 'not in', kept)
    .execute();
  // Two levels can swap limits, and those are different at every moment. So they first get one that
  // nothing has.
  await db
    .updateTable('scoreLevels')
    .set({ least: sql<number>`least + ${mostPoints}` })
    .where('scoreId', '=', scoreId)
    .where('least', 'is not', null)
    .execute();
  for (const { id, title, least } of levels) {
    if (id) {
      await db.updateTable('scoreLevels').set({ title, least }).where('id', '=', id).execute();
    } else {
      await db.insertInto('scoreLevels').values({ scoreId, title, least }).execute();
    }
  }
}

/** Points from `from` until `to` that lead to another level than before. */
interface Move {
  from: number | null;
  to: number | null;
  old: string;
  new: string;
}

/** Another name for a level is no other level. */
function movesBetween(old: Level[], levels: Levels): Move[] {
  const limits = [...new Set([...old, ...levels].map(({ least }) => least ?? -Infinity))].toSorted(
    (one, other) => one - other,
  );
  const numbered = levels.map(({ id, title, least }, place) => ({
    ...{ id: id ?? `new ${place}`, title, least },
  }));
  return limits.flatMap((from, place) => {
    const [before, after] = [levelAt(old, from), levelAt(numbered, from)];
    return before.id === after.id
      ? []
      : {
          from: from === -Infinity ? null : from,
          to: limits[place + 1] ?? null,
          ...{ old: before.title, new: after.title },
        };
  });
}

const within = ({ from, to }: Pick<Move, 'from' | 'to'>) =>
  sql<SqlBool>`(points >= ${from ?? -mostPoints}::int and points < ${to ?? mostPoints + 1}::int)`;

async function countIn(db: Kysely<Database>, scoreId: string, moves: Move[]) {
  if (!moves.length) {
    return 0;
  }
  const { contacts } = await db
    .selectFrom('contactScores')
    .select((row) => row.fn.countAll<string>().as('contacts'))
    .where('scoreId', '=', scoreId)
    .where((row) => row.or(moves.map(within)))
    .executeTakeFirstOrThrow();
  return Number(contacts);
}

/** Writes in the timelines of everyone who gets another level because the levels changed. */
async function tellMoves(
  db: Kysely<Database>,
  score: { id: string; title: string },
  moves: Move[],
  { userId }: By,
) {
  for (const move of moves) {
    const details = { score, level: [move.old, move.new], because: 'levels' };
    await sql`
      insert into contact_events (contact_id, at, kind, user_id, user_name, details)
      select contact_id, clock_timestamp(), 'score.level', ${userId ?? null}::uuid,
        (select name from users where id = ${userId ?? null}::uuid), ${JSON.stringify(details)}::jsonb
      from contact_scores
      where score_id = ${score.id} and ${within(move)}`.execute(db);
  }
}

async function explain<Result>(work: () => Promise<Result>) {
  try {
    return await work();
  } catch (error) {
    if (!isTaken(error)) {
      throw error;
    }
    throw (error as { constraint?: string }).constraint === 'scores_name_key'
      ? fail(409, 'Another score has this API name.', 'score-name-taken')
      : fail(409, 'Another score has this name.', 'score-title-taken');
  }
}

export const noScore = () => fail(404, 'This score does not exist.', 'no-score');
