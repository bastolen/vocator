import { sql, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    categories: {
      id: Generated<string>;
      name: string;
      description: Generated<string>;
      createdBy: string | null;
      createdAt: Generated<Date>;
    };
    categoryItems: {
      categoryId: string;
      kind: string;
      itemId: string;
      addedAt: Generated<Date>;
    };
  }
}

/** The kinds of Vocator itself. They are also the names of their tables. */
export const coreKinds = ['campaigns', 'segments', 'emails', 'forms', 'pages'] as const;
export type CoreKind = (typeof coreKinds)[number];

/**
 * What is in the bin keeps its categories, for when someone restores it, but does not show in them.
 * The ids of Vocator are never the same, so only plugins need the same kind here as for the bin.
 */
export const notInBin = sql<boolean>`not exists (
  select from bin_items where bin_items.item_id = category_items.item_id
    and (bin_items.kind = category_items.kind
      or (category_items.kind not like '%:%' and bin_items.kind not like '%:%'))
)`;

/** Puts a copy in the categories of the original. */
export const copyCategories = async (
  db: Kysely<Database>,
  kind: CoreKind | `${string}:${string}`,
  from: string,
  to: string,
) =>
  void (await db
    .insertInto('categoryItems')
    .columns(['categoryId', 'kind', 'itemId'])
    .expression((row) =>
      row
        .selectFrom('categoryItems')
        .select(['categoryId', 'kind', sql<string>`${to}::text`.as('itemId')])
        .where('kind', '=', kind)
        .where('itemId', '=', from),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute());

/** For the items of plugins. A trigger does it for those of Vocator. */
export const forgetItem = async (db: Kysely<Database>, kind: string, id: string) =>
  void (await db
    .deleteFrom('categoryItems')
    .where('kind', '=', kind)
    .where('itemId', '=', id)
    .execute());

/** The categories of these items, by the id of the item. */
export async function categoriesOf(db: Kysely<Database>, kind: CoreKind, ids: string[]) {
  const rows = ids.length
    ? await db
        .selectFrom('categoryItems')
        .innerJoin('categories', 'categories.id', 'categoryId')
        .select(['itemId', 'categories.id', 'categories.name'])
        .where('kind', '=', kind)
        .where('itemId', 'in', ids)
        .orderBy((row) => row.fn('lower', ['categories.name']))
        .execute()
    : [];
  const byItem = Map.groupBy(rows, ({ itemId }) => itemId);
  return new Map(
    [...byItem.keys()].map((item) => [
      item,
      sure(byItem.get(item)).map(({ id, name }) => ({ id, name })),
    ]),
  );
}
