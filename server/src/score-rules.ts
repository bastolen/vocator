import { sql, type Kysely, type RawBuilder, type SelectQueryBuilder } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { notAllowed } from './permissions.ts';
import type { Rule, Subject } from './rules.ts';
import { mostPoints, noScore, readScores, type Level } from './scores.ts';

/** What a rule about the points of a score is about, and one about its level. */
export const scoreRule = (name: string) => `score:${name}`;
export const levelRule = (name: string) => `level:${name}`;

/** The scores that rules can be about: the points of each, and the level that those give. */
export async function scoreSubjects(db: Kysely<Database>): Promise<Subject[]> {
  const scores = await readScores(db);
  return scores.flatMap(({ id, name, title, levels }): Subject[] => {
    const shared = {
      ...{ title, titles: {}, sensitive: false, always: true as const },
      permission: 'scores.view',
      score: { id, levels: levels.map(({ id, least }) => ({ id, least })) },
    };
    // The ID of a level stays the same when someone gives it another name or limit.
    const options = levels.map(({ id, title }) => ({ value: id, label: title }));
    return [
      { ...shared, on: scoreRule(name), kind: 'number', options: [] },
      { ...shared, on: levelRule(name), kind: 'choice', options },
    ];
  });
}

/** An anonymous contact and someone who is left out of scores have none. */
const hasScores = sql<boolean>`(contacts.known and contacts.left_out_of_scores_at is null)`;

/** Points from the first until and including the last. */
type Range = [number, number];

/** What is not in these ranges. */
function outside(ranges: Range[]) {
  const others: Range[] = [];
  let from = -mostPoints;
  for (const [first, last] of ranges.toSorted(([one], [other]) => one - other)) {
    others.push([from, first - 1]);
    from = Math.max(from, last + 1);
  }
  others.push([from, mostPoints]);
  return others.filter(([first, last]) => first <= last);
}

/** The points of who fits a rule. Those are always whole numbers, and what someone fills in is not. */
function rangesOf({ is, value }: Rule, levels: Pick<Level, 'id' | 'least'>[]): Range[] {
  if (is === 'any' || is === 'none') {
    const chosen = value as string[];
    const wanted = levels.flatMap(({ id, least }, place): Range[] => {
      const next = levels[place + 1]?.least;
      return chosen.includes(id) ? [[least ?? -mostPoints, next ? next - 1 : mostPoints]] : [];
    });
    return is === 'none' ? outside(wanted) : wanted;
  }
  const [from, to] = [value].flat() as [number, number?];
  const ranges: Record<string, Range> = {
    more: [Math.floor(from) + 1, mostPoints],
    less: [-mostPoints, Math.ceil(from) - 1],
    between: [Math.ceil(from), Math.floor(to ?? from)],
  };
  const [first, last] = ranges[is] ?? [Math.ceil(from), Math.floor(from)];
  const wanted: Range[] = [[Math.max(first, -mostPoints), Math.min(last, mostPoints)]];
  const there = wanted.filter(([first, last]) => first <= last);
  return is === 'is-not' ? outside(there) : there;
}

/**
 * Who has these points or this level. Someone without a row has zero points, so when zero fits, this
 * looks for who does not fit. An anonymous contact and someone who is left out of scores have no
 * score, so they fit no rule, also not one that says "is not".
 */
export function ofScore(
  rule: Rule,
  { id, levels }: NonNullable<Subject['score']>,
): RawBuilder<unknown> {
  const ranges = rangesOf(rule, levels);
  const has = (wanted: Range[]) => {
    const points = wanted.map(
      ([first, last]) => sql`score.points between ${first}::int and ${last}::int`,
    );
    return sql`exists (
      select from contact_scores score
      where score.contact_id = contacts.id and score.score_id = ${id}::uuid
        and (${sql.join(points, sql` or `)})
    )`;
  };
  if (!ranges.some(([first, last]) => first <= 0 && last >= 0)) {
    return ranges.length ? has(ranges) : sql`false`;
  }
  const others = outside(ranges);
  return others.length ? sql`(${hasScores} and not ${has(others)})` : hasScores;
}

/**
 * The points of a contact by the API name of the score, for a query about `contacts`. A score that is
 * missing in it has zero points. It is null for someone without scores.
 */
export const pointsOfContact = sql<Record<
  string,
  number
> | null>`case when ${hasScores} then coalesce((
  select jsonb_object_agg(scores.name, points)
  from contact_scores join scores on scores.id = score_id
  where contact_id = contacts.id
), '{}') end`;

/** The ID of the score that a list is in the order of, such as for `score:donor`. */
export async function scoreToSort(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  sort: string,
): Promise<string | undefined> {
  const name = /^score:(.*)$/.exec(sort)?.[1];
  if (name === undefined) {
    return;
  }
  if (!user.may('scores.view')) {
    throw notAllowed();
  }
  const score = (await readScores(db)).find((score) => score.name === name);
  if (!score) {
    throw noScore();
  }
  return score.id;
}

/**
 * Adds the points to sort by, for `byPoints`. Without a score, PostgreSQL sees that nothing needs the
 * join and leaves it out.
 */
export const joinPoints = <Row>(
  contacts: SelectQueryBuilder<Database, 'contacts', Row>,
  scoreId: string | undefined,
) =>
  contacts.leftJoin('contactScores as sorted', (join) =>
    join
      .onRef('sorted.contactId', '=', 'contacts.id')
      .on(sql<boolean>`sorted.score_id = ${scoreId ?? null}::uuid`),
  );

/** Someone without a row has zero points, and someone without scores has nothing. */
export const byPoints = sql<
  number | null
>`case when ${hasScores} then coalesce(sorted.points, 0) end`;

/** Only who has more than zero points, with the most first. It needs `joinPoints`. */
export const highestFirst = <Tables, From extends keyof Tables, Row>(
  contacts: SelectQueryBuilder<Tables, From, Row>,
) =>
  contacts
    .where(sql<boolean>`sorted.points > 0`)
    .orderBy(sql`sorted.points`, 'desc')
    .orderBy(sql`contacts.id`, 'desc');
