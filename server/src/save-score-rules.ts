import type { Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';
import { notAllowed } from './permissions.ts';
import type { Wheres } from './point-rules.ts';
import { isOpen } from './rule-access.ts';
import { goneFrom, isGoodWhere, type Subject } from './rules.ts';
import { mostScoreRules, type ChangedRules } from './score-changes.ts';

/** Saves the rules of a score, as far as someone changed them. Give it a transaction. */
export async function saveRules(
  db: Kysely<Database>,
  scoreId: string,
  { saved, deleted }: ChangedRules,
  user: Pick<User, 'may'>,
  kinds: Subject[],
) {
  const old = await db
    .selectFrom('scoreRules')
    .select(['id', 'kind', 'details', 'points', 'often'])
    .where('scoreId', '=', scoreId)
    .execute();
  if (old.length - deleted.length + saved.filter(({ id }) => !id).length > mostScoreRules) {
    throw fail(400, 'This score has too many rules.', 'score-rules-many');
  }
  for (const { id, kind, details, points, often } of saved) {
    const before = old.find((rule) => rule.id === id);
    if (id && !before) {
      throw fail(409, 'Someone deleted one of these rules. Look at them again.', 'rules-changed');
    }
    const isSame = before?.kind === kind && areSame(before.details, details);
    if (!isSame) {
      const subject = kinds.find(({ on }) => on === kind);
      if (!subject || !isGoodWhere(details, subject.details)) {
        throw fail(400, 'A rule is not finished.', 'score-rule');
      }
      if (!isOpen(subject, user)) {
        throw notAllowed();
      }
      if (goneFrom({ on: kind, is: 'at-least', where: details }, subject)) {
        throw fail(400, 'Something that you chose here is not there.', 'score-rule');
      }
    }
    if (!before) {
      await db.insertInto('scoreRules').values({ scoreId, kind, details, points, often }).execute();
      continue;
    }
    if (isSame) {
      await db
        .updateTable('scoreRules')
        .set({ points, often })
        .where('id', '=', before.id)
        .execute();
      continue;
    }
    // About something else, it is another rule. So it did not count for anyone yet.
    await db.deleteFrom('scoreRules').where('id', '=', before.id).execute();
    await db
      .insertInto('scoreRules')
      .values({ id: before.id, scoreId, kind, details, points, often })
      .execute();
  }
  if (deleted.length) {
    await db
      .deleteFrom('scoreRules')
      .where('scoreId', '=', scoreId)
      .where('id', 'in', deleted)
      .execute();
  }
}

const areSame = (one: Wheres, other: Wheres) => {
  const inOrder = (details: Wheres) =>
    JSON.stringify(
      Object.entries(details)
        .toSorted(([one], [other]) => (one < other ? -1 : 1))
        .map(([key, { is, value }]) => [key, is, value]),
    );
  return inOrder(one) === inOrder(other);
};
