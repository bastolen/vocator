import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { Where } from './rules.ts';

/** What someone can choose about points, in rules, forms and campaigns. The browser reads this too. */

/** The most points that one change can add or take away. */
export const mostAtOnce = 1_000_000;
/** How many scores one action or step can change. */
export const mostChanges = 20;

/** A draft may be unfinished, so there can be no score or no points yet. */
export const ScoreChange = z.object({
  score: z.uuid().toLowerCase().optional(),
  way: z.enum(['add', 'take']),
  points: z.int().min(0).max(mostAtOnce),
});
export type ScoreChange = z.infer<typeof ScoreChange>;
export const ScoreChanges = z.array(ScoreChange).max(mostChanges);

export const isFinished = (changes: ScoreChange[]) =>
  changes.length > 0 && changes.every(({ score, points }) => score && points > 0);

const signed = ({ way, points }: ScoreChange) => (way === 'add' ? points : -points);

/** The points that these changes give in one score. */
export const pointsIn = (changes: unknown, scoreId: string) =>
  (ScoreChanges.safeParse(changes).data ?? [])
    .filter(({ score, points }) => score === scoreId && points)
    .map(signed);

/** The scores that are gone since someone chose them. */
export async function goneScores(db: Kysely<Database>, changes: ScoreChange[]) {
  const wanted = [...new Set(changes.flatMap(({ score }) => score ?? []))];
  const found = wanted.length
    ? await db.selectFrom('scores').select('id').where('id', 'in', wanted).execute()
    : [];
  return wanted.filter((id) => !found.some((score) => score.id === id));
}

/** For `changePoints`, which skips a score that was deleted. */
export const toPoints = (changes: ScoreChange[]) =>
  changes.flatMap((change) =>
    change.score && change.points ? { scoreId: change.score, add: signed(change) } : [],
  );

/** How often a rule counts for the same contact. */
export const oftens = ['every', 'day', 'once'] as const;
export type Often = (typeof oftens)[number];

/** How many rules a score can have. */
export const mostScoreRules = 100;

const Rule = z.object({
  /** Without it, it is a new rule. */
  id: z.uuid().optional(),
  kind: z.string().max(200),
  details: Where.default({}),
  points: z
    .int()
    .min(-mostAtOnce)
    .max(mostAtOnce)
    .refine((points) => points !== 0),
  often: z.enum(oftens),
});
/** What someone changed, so a rule that a colleague added meanwhile stays. */
export const ChangedRules = z.object({
  saved: z.array(Rule).max(mostScoreRules),
  deleted: z.array(z.uuid()).max(mostScoreRules).default([]),
});
export type ChangedRules = z.infer<typeof ChangedRules>;
