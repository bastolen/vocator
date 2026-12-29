import type { Kysely, Transaction } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    dashboardLayouts: { userId: string; columns: Columns; known: string[] };
  }
}

/** The ids of the parts in the left and in the right column, from top to bottom. */
export type Columns = [string[], string[]];

/** A part that this person may see. */
export interface Available {
  id: string;
  /** Whether it is there for people who never arranged anything. */
  isDefault: boolean;
}

export interface DashboardLayout {
  columns: Columns;
  /** False for someone who follows the default. */
  arranged: boolean;
  /** What they can add. */
  others: { id: string; isNew: boolean }[];
}

const find = (db: Kysely<Database>, userId: string) =>
  db.selectFrom('dashboardLayouts').selectAll().where('userId', '=', userId);

export async function readLayout(
  db: Kysely<Database>,
  { id }: Pick<User, 'id'>,
  available: Available[],
): Promise<DashboardLayout> {
  const saved = await find(db, id).executeTakeFirst();
  const ids = available.map(({ id }) => id);
  const columns = saved
    ? (saved.columns.map((column) => column.filter((id) => ids.includes(id))) as Columns)
    : inTurns(available.filter(({ isDefault }) => isDefault).map(({ id }) => id));
  return {
    ...{ columns, arranged: Boolean(saved) },
    others: ids
      .filter((id) => !columns.flat().includes(id))
      .map((id) => ({ id, isNew: saved !== undefined && !saved.known.includes(id) })),
  };
}

/** Left, right, left and so on. */
const inTurns = (ids: string[]) =>
  [0, 1].map((side) => ids.filter((_, index) => index % 2 === side)) as Columns;

export async function saveLayout(
  db: Kysely<Database>,
  { id: userId }: Pick<User, 'id'>,
  available: Available[],
  columns: Columns,
) {
  const ids = available.map(({ id }) => id);
  const chosen = columns.flat();
  if (new Set(chosen).size < chosen.length || chosen.some((id) => !ids.includes(id))) {
    throw fail(400, 'A part is on the dashboard twice, or does not exist.', 'dashboard-layout');
  }
  await change(db, userId, (saved) => ({
    columns: saved ? withHidden(saved.columns, columns, ids) : columns,
    known: saved ? [...new Set([...saved.known, ...chosen])] : ids,
  }));
}

/** After someone saw what they can add, nothing in it is new any more. */
export const seeLayout = (db: Kysely<Database>, { id }: Pick<User, 'id'>, available: Available[]) =>
  change(
    db,
    id,
    (saved) =>
      saved && {
        columns: saved.columns,
        known: [...new Set([...saved.known, ...available.map(({ id }) => id)])],
      },
  );

export const forgetLayout = (db: Kysely<Database>, { id }: Pick<User, 'id'>) =>
  db.deleteFrom('dashboardLayouts').where('userId', '=', id).execute();

interface Saved {
  columns: Columns;
  known: string[];
}

const change = (db: Kysely<Database>, userId: string, make: (saved?: Saved) => Saved | undefined) =>
  db.transaction().execute(async (transaction: Transaction<Database>) => {
    const next = make(await find(transaction, userId).forUpdate().executeTakeFirst());
    if (!next) {
      return;
    }
    const values = { columns: JSON.stringify(next.columns) as never, known: next.known };
    await transaction
      .insertInto('dashboardLayouts')
      .values({ userId, ...values })
      .onConflict((conflict) => conflict.column('userId').doUpdateSet(values))
      .execute();
  });

/**
 * Keeps the parts that this person does not see now, such as of a plugin that is off, right after what
 * was above them. So they come back in the same place.
 */
export function withHidden(saved: Columns, next: Columns, visible: string[]): Columns {
  return next.map((column, side) => {
    const all = [...column];
    sure(saved[side]).forEach((id, index) => {
      if (visible.includes(id)) {
        return;
      }
      const above = sure(saved[side])
        .slice(0, index)
        .findLast((other) => all.includes(other));
      all.splice(above === undefined ? 0 : all.indexOf(above) + 1, 0, id);
    });
    return all;
  }) as Columns;
}
