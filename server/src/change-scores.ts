import type { Kysely } from 'kysely';

import type { Database, ScoreChange, User } from '@vocator/plugin-kit/server';

import type { AppName } from './contact-events.ts';
import { currentId, noContact } from './contacts.ts';
import { fail } from './errors.ts';
import { mostAtOnce } from './score-changes.ts';
import { saveChange, type PointChange } from './score-points.ts';
import { levelAt, mostPoints, readScores } from './scores.ts';

/** Who changes scores from outside of Vocator. */
interface Source {
  app?: AppName;
  /** The title of the plugin. */
  plugin?: string;
  userId?: string;
  /** Selects the contacts that they may change. A plugin may change all of them. */
  reach?: User['reach'];
  timeZone: (db: Kysely<Database>) => Promise<string>;
}

/** The first name that is not one of a score. */
export const unknownScore = (scores: { name: string }[], given: object = {}) =>
  Object.keys(given).find((name) => !scores.some((score) => score.name === name));

/** The points and the names of the levels, both by the name of the score. */
export function shownScores(
  scores: Awaited<ReturnType<typeof readScores>>,
  /** Without scores this is null. A score that is missing in it has zero points. */
  points: Record<string, number> | null,
) {
  const all = points ? scores : [];
  const pointsOf = (name: string) => points?.[name] ?? 0;
  return {
    scores: Object.fromEntries(all.map(({ name }) => [name, pointsOf(name)])),
    scoreLevels: Object.fromEntries(
      all.map(({ name, levels }) => [name, levelAt(levels, pointsOf(name)).title]),
    ),
  };
}

/**
 * Changes scores by their names, for the API and for plugins. It gives the ID of the contact now, and
 * all of their scores after it. Someone who is left out of scores stays without any, and that is no
 * error: another system cannot know it.
 */
export async function changeScores(
  db: Kysely<Database>,
  contactId: string,
  { set = {}, add = {}, reason }: ScoreChange,
  { reach, timeZone, ...by }: Source,
): Promise<{ id: string } & ReturnType<typeof shownScores>> {
  if (!db.isTransaction) {
    const source = { reach, timeZone, ...by };
    return db
      .transaction()
      .execute((transaction) => changeScores(transaction, contactId, { set, add, reason }, source));
  }
  const scores = await readScores(db);
  const unknown = unknownScore(scores, { ...set, ...add });
  if (unknown !== undefined) {
    throw fail(400, `There is no score with the name "${unknown}".`, 'no-score');
  }
  const fits = (points: number, most: number) =>
    Number.isInteger(points) && Math.abs(points) <= most;
  if (
    !Object.values(set).every((points) => fits(points, mostPoints)) ||
    !Object.values(add).every((points) => fits(points, mostAtOnce))
  ) {
    throw fail(400, 'Fill in a number of points that fits.', 'score-points');
  }

  const contact = await db
    .selectFrom('contacts')
    .select(['id', 'known', 'leftOutOfScoresAt'])
    .where('id', '=', await currentId(db, contactId))
    .$if(reach !== undefined, (query) =>
      query.where((row) => reach?.('contacts.edit', 'contacts.ownerId') ?? row.lit(true)),
    )
    // As strong as the lock of `changePoints`, so two changes at once never wait for each other.
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (!contact) {
    throw noContact();
  }
  if (!contact.known) {
    throw fail(
      409,
      'An anonymous contact has no scores. Give the contact an email address or an external ID first.',
      'contact-anonymous',
    );
  }
  const { id } = contact;
  if (contact.leftOutOfScoresAt) {
    return { id, ...shownScores(scores, null) };
  }
  const changes = scores.flatMap(({ id: scoreId, name }): PointChange[] => [
    ...(Object.hasOwn(set, name) ? [{ scoreId, set: set[name] ?? 0 }] : []),
    ...(Object.hasOwn(add, name) ? [{ scoreId, add: add[name] ?? 0 }] : []),
  ]);
  await saveChange(
    db,
    id,
    changes,
    { ...by, why: reason?.trim() || undefined },
    await timeZone(db),
  );
  const rows = await db
    .selectFrom('contactScores')
    .innerJoin('scores', 'scores.id', 'scoreId')
    .select(['name', 'points'])
    .where('contactId', '=', id)
    .execute();
  const points = Object.fromEntries(rows.map(({ name, points }) => [name, points]));
  return { id, ...shownScores(scores, points) };
}
