import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, Database } from '@vocator/plugin-kit/server';

import { categoriesOf, type CoreKind } from './category-links.ts';
import { notAllowed } from './permissions.ts';
import { sure } from './sure.ts';

/** On every item that can be in a category. */
export const ownCategories = z
  .array(z.object({ id: z.uuid(), name: z.string() }))
  .nullable()
  .describe('The categories that it is in, or `null` when the app may not see categories.');

export const exampleCategories = [{ id: '0199f210-2c4e-7a6b-8d0f-1a3c5e7b9d2f', name: 'Open day' }];

/** In the address of every list of them. */
export const category = z
  .union([z.uuid(), z.literal('none')])
  .optional()
  .describe(
    'Only what is in the category with this ID, or with `none` what is in no category. The app needs **View** for categories.',
  );

/** Selects what is in this category. `column` has the id of the item. */
export function inCategory(app: ApiApp, kind: CoreKind, chosen: string, column: string) {
  if (!app.may('categories.view')) {
    throw notAllowed();
  }
  const isIn = sql<boolean>`exists (
    select from category_items where kind = ${kind} and item_id = ${sql.ref(column)}::text
      ${chosen === 'none' ? sql`` : sql`and category_id = ${chosen}`}
  )`;
  return chosen === 'none' ? sql<boolean>`not ${isIn}` : isIn;
}

/** Adds the categories to these items. */
export async function withCategories<Item extends { id: string }>(
  db: Kysely<Database>,
  app: ApiApp,
  kind: CoreKind,
  items: Item[],
) {
  const own = app.may('categories.view')
    ? await categoriesOf(
        db,
        kind,
        items.map(({ id }) => id),
      )
    : undefined;
  return items.map((item) => ({ ...item, categories: own ? (own.get(item.id) ?? []) : null }));
}

/** The same for one item. */
export const withItsCategories = async <Item extends { id: string }>(
  db: Kysely<Database>,
  app: ApiApp,
  kind: CoreKind,
  item: Item,
) => sure((await withCategories(db, app, kind, [item]))[0]);
