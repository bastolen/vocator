import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { isGoodCondition } from './form-conditions.ts';
import { readSubjects, type PluginRules } from './rule-query.ts';
import type { RuleGroup, Subject } from './rules.ts';
import { segmentsIn } from './segment-uses.ts';

/** Which of these groups have a rule about something that is not there any more. */
export async function findBroken(db: Kysely<Database>, groups: RuleGroup[], subjects: Subject[]) {
  const wanted = groups.flatMap(segmentsIn);
  const segments = wanted.length
    ? await db
        .selectFrom('segments')
        .select('id')
        .where('deletedAt', 'is', null)
        .where('id', 'in', wanted)
        .execute()
    : [];
  const known = new Set(segments.map(({ id }) => id));
  return groups.filter(
    (rules) => !isGoodCondition(rules, subjects) || segmentsIn(rules).some((id) => !known.has(id)),
  );
}

/** The segments with a rule about something that is not there any more, such as a deleted field. */
export async function brokenSegments(db: Kysely<Database>, plugins: PluginRules) {
  const segments = await db
    .selectFrom('segments')
    .select(['id', 'name', 'rules'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const groups = segments.map(({ rules }) => rules).filter(({ rules }) => rules.length);
  const broken = new Set(
    groups.length ? await findBroken(db, groups, await readSubjects(db, plugins)) : [],
  );
  return segments.filter(({ rules }) => broken.has(rules)).map(({ id, name }) => ({ id, name }));
}
