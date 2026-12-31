import { Router, type Request } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import type { Kind as ActivityKind } from './activity.ts';
import { byPerson, recordBy, type By } from './by.ts';
import { viewerOf, type CategoryKinds, type FoundItem, type Viewer } from './category-kinds.ts';
import { coreKinds, notInBin } from './category-links.ts';
import { Words } from './email-content.ts';
import { fail, isTaken } from './errors.ts';
import { notAllowed } from './permissions.ts';

const Name = Words(100).pipe(z.string().trim().min(1));
const Description = Words(500).pipe(z.string().trim());
export const NewCategory = z.object({ name: Name, description: Description.default('') });
export const ChangedCategory = z.object({ name: Name, description: Description }).partial();
export const ItemPlace = z.object({
  kind: z.string().min(1).max(200),
  id: z.string().min(1).max(200),
});
const Items = z.object({ items: z.array(ItemPlace).min(1).max(500) });
const Names = z.array(Name).max(100).default([]);
const Change = z.object({ add: Names, remove: Names });
const Id = z.object({ id: z.uuid() });
const Kind = z.object({ kind: z.string().max(200) });

type Place = z.infer<typeof ItemPlace>;

/** What a change needs: who does it, and what they may see. */
export interface Changer {
  by: By;
  viewer: Viewer;
}

const changerOf = (request: Request): Changer => ({
  by: byPerson(request),
  viewer: viewerOf(request.user),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  kinds: CategoryKinds;
}

/** The routes of categories, at `/auth/api/categories`. */
export function categoriesRouter({ db, allow, kinds }: Options) {
  const router = Router();

  router.get('/', allow('categories.view'), async ({ user }, response) => {
    const viewer = viewerOf(user);
    const categories = await readCategories(db).execute();
    const rows = await db
      .selectFrom('categoryItems')
      .select(['categoryId', 'kind'])
      .where(notInBin)
      .execute();
    const seen = new Set(kinds.seenBy(viewer).map(({ id }) => id));
    const counted = Map.groupBy(rows, ({ categoryId }) => categoryId);
    response.json(
      categories.map((category) => {
        const own = counted.get(category.id) ?? [];
        // What this person may not see is only a number, for the question before deleting.
        return {
          ...category,
          items: own.filter(({ kind }) => seen.has(kind)).length,
          all: own.length,
        };
      }),
    );
  });

  router.post('/', allow('categories.edit'), async (request, response) => {
    const category = NewCategory.parse(request.body);
    const id = await db
      .transaction()
      .execute((transaction) => addCategory(transaction, category, byPerson(request)));
    response.status(201).json({ id });
  });

  /** For a list of items or one item: every category, and which items are in which. */
  router.get('/kinds/:kind', allow('categories.view'), async ({ user, params }, response) => {
    const { kind: id } = Kind.parse(params);
    const kind = kinds.find(id);
    if (!kind || !user.may(kind.permission)) {
      throw notAllowed();
    }
    const categories = await readCategories(db).execute();
    const rows = await db
      .selectFrom('categoryItems')
      .select(['categoryId', 'itemId'])
      .where('kind', '=', id)
      .where(notInBin)
      .execute();
    const items = Map.groupBy(rows, ({ itemId }) => itemId);
    response.json({
      categories: categories.map(({ id, name }) => ({ id, name })),
      items: Object.fromEntries(
        [...items].map(([id, rows]) => [id, rows.map(({ categoryId }) => categoryId)]),
      ),
      mayEdit: kinds.mayEdit(kind, user),
      mayMake: user.may('categories.edit'),
    });
  });

  /** Changes the categories of one item by their names, and makes the ones that are new. */
  router.post('/kinds/:kind/:id', allow('categories.view'), async (request, response) => {
    const place = ItemPlace.parse(request.params);
    const change = Change.parse(request.body);
    await db
      .transaction()
      .execute((transaction) =>
        changeCategoriesOf(transaction, kinds, place, change, changerOf(request)),
      );
    response.json({});
  });

  router.get('/:id', allow('categories.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    const category = await oneCategory(db, id);
    const { all, groups } = await readGroups(db, kinds, viewerOf(user), id);
    const mayAdd = kinds.seenBy(user).some((kind) => kinds.mayEdit(kind, user));
    response.json({ ...category, all, groups, mayAdd });
  });

  /** What someone can put in a category: everything that they may edit and that is not in it. */
  router.get('/:id/choices', allow('categories.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    await oneCategory(db, id);
    const viewer = viewerOf(user);
    const inIt = Map.groupBy(await placesIn(db, id), ({ kind }) => kind);
    const groups = await Promise.all(
      kinds
        .seenBy(viewer)
        .filter((kind) => kinds.mayEdit(kind, viewer))
        .map(async (kind) => {
          const there = new Set(inIt.get(kind.id)?.map(({ itemId }) => itemId));
          const items = await loadOrSkip(kinds.load(kind, db, viewer), kind.id);
          return {
            ...{ kind: kind.id, plugin: kind.plugin },
            items: items.filter(({ id }) => !there.has(id)),
          };
        }),
    );
    response.json(groups.filter(({ items }) => items.length));
  });

  router.post('/:id/items', allow('categories.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { items } = Items.parse(request.body);
    const added = await db
      .transaction()
      .execute((transaction) => addItems(transaction, kinds, id, items, changerOf(request)));
    response.json({ added });
  });

  router.delete('/:id/items/:kind/:item', allow('categories.view'), async (request, response) => {
    const { id } = Id.parse({ id: request.params.id });
    const { kind, item } = request.params;
    const place = ItemPlace.parse({ kind, id: item });
    await db
      .transaction()
      .execute((transaction) => removeItem(transaction, kinds, id, place, changerOf(request)));
    response.json({ id });
  });

  router.patch('/:id', allow('categories.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const change = ChangedCategory.parse(request.body);
    await db
      .transaction()
      .execute((transaction) => changeCategory(transaction, id, change, byPerson(request)));
    response.json({ id });
  });

  router.delete('/:id', allow('categories.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db
      .transaction()
      .execute((transaction) => deleteCategory(transaction, id, byPerson(request)));
    response.json({ id });
  });

  return router;
}

export const readCategories = (db: Kysely<Database>) =>
  db
    .selectFrom('categories')
    .select(['id', 'name', 'description', 'createdAt'])
    .orderBy((row) => row.fn('lower', ['name']));

export async function oneCategory(db: Kysely<Database>, id: string) {
  const category = await readCategories(db).where('id', '=', id).executeTakeFirst();
  if (!category) {
    throw noCategory();
  }
  return category;
}

const placesIn = (db: Kysely<Database>, id: string) =>
  db
    .selectFrom('categoryItems')
    .select(['kind', 'itemId'])
    .where('categoryId', '=', id)
    .where(notInBin)
    .execute();

/** A plugin that does not work takes away its own items, and not the whole page. */
const loadOrSkip = (items: Promise<FoundItem[]>, kind: string) =>
  items.catch((error: unknown) => {
    console.error(`Could not read the items of ${kind} for a category.`, error);
    return [];
  });

/** What is in a category, for each kind that this person may see. */
export async function readGroups(
  db: Kysely<Database>,
  kinds: CategoryKinds,
  viewer: Viewer,
  id: string,
) {
  const places = await placesIn(db, id);
  const byKind = Map.groupBy(places, ({ kind }) => kind);
  const groups = await Promise.all(
    kinds.seenBy(viewer).map(async (kind) => {
      const ids = (byKind.get(kind.id) ?? []).map(({ itemId }) => itemId);
      return {
        ...{ kind: kind.id, plugin: kind.plugin, mayEdit: kinds.mayEdit(kind, viewer) },
        items: await loadOrSkip(kinds.load(kind, db, viewer, ids), kind.id),
      };
    }),
  );
  return { all: places.length, groups: groups.filter(({ items }) => items.length) };
}

/** Makes a category, and gives its ID. Give it a transaction. */
export const addCategory = (
  db: Kysely<Database>,
  { name, description }: z.infer<typeof NewCategory>,
  by: By,
) =>
  explain(async () => {
    const { id } = await db
      .insertInto('categories')
      .values({ name, description, createdBy: by.userId ?? null })
      .returning('id')
      .executeTakeFirstOrThrow();
    await recordBy(db, by, 'category.made', { id, name });
    return id;
  });

/** Changes what is given, and leaves the rest. Give it a transaction. */
export const changeCategory = (
  db: Kysely<Database>,
  id: string,
  change: z.infer<typeof ChangedCategory>,
  by: By,
) =>
  explain(async () => {
    const old = await db
      .selectFrom('categories')
      .select(['name', 'description'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!old) {
      throw noCategory();
    }
    const { name = old.name, description = old.description } = change;
    if (name === old.name && description === old.description) {
      return;
    }
    await db.updateTable('categories').set({ name, description }).where('id', '=', id).execute();
    await recordBy(
      db,
      by,
      'category.changed',
      { id, name },
      name === old.name ? undefined : { name: [old.name, name] },
    );
  });

/** Deletes a category, and nothing that is in it. Give it a transaction. */
export async function deleteCategory(db: Kysely<Database>, id: string, by: By) {
  const deleted = await db
    .deleteFrom('categories')
    .where('id', '=', id)
    .returning('name')
    .executeTakeFirst();
  if (!deleted) {
    throw noCategory();
  }
  await recordBy(db, by, 'category.deleted', { id, name: deleted.name });
}

interface Access {
  /** An app only has to see the kind, because most kinds are read only for apps. */
  onlySees?: boolean;
}

/** The items at these places, when this person may put them in a category. */
async function findItems(
  db: Kysely<Database>,
  kinds: CategoryKinds,
  places: Place[],
  viewer: Viewer,
  { onlySees }: Access = {},
) {
  const found: (Place & { name: string })[] = [];
  for (const [id, wanted] of Map.groupBy(places, ({ kind }) => kind)) {
    const kind = kinds.find(id);
    if (!kind) {
      throw fail(400, `There is no kind "${id}" for categories.`, 'no-category-kind');
    }
    if (!(onlySees ? viewer.may(kind.permission) : kinds.mayEdit(kind, viewer))) {
      throw notAllowed();
    }
    const ids = [...new Set(wanted.map(({ id }) => id))];
    const core = coreKinds.find((core) => core === id);
    if (core) {
      // Nobody deletes one before it is in the category.
      await sql`select from ${sql.table(core)} where id::text = any(${ids}) for key share`.execute(
        db,
      );
    }
    const items = await kinds.load(kind, db, viewer, ids);
    if (items.length < ids.length) {
      throw fail(404, 'One of the items does not exist.', 'no-category-item');
    }
    found.push(...items.map(({ id: item, name }) => ({ kind: id, id: item, name })));
  }
  return found;
}

const recordItems = (
  db: Kysely<Database>,
  by: By,
  kind: Extract<ActivityKind, 'category.added' | 'category.removed'>,
  category: { id: string; name: string },
  names: string[],
) => recordBy(db, by, kind, category, { items: names.join(', ') });

/** Puts items in a category, and gives how many were not in it yet. Give it a transaction. */
export async function addItems(
  db: Kysely<Database>,
  kinds: CategoryKinds,
  id: string,
  places: Place[],
  { by, viewer }: Changer,
  access?: Access,
) {
  const category = await lockCategory(db, id);
  const items = await findItems(db, kinds, places, viewer, access);
  const added = await db
    .insertInto('categoryItems')
    .values(items.map(({ kind, id: itemId }) => ({ categoryId: id, kind, itemId })))
    .onConflict((conflict) => conflict.doNothing())
    .returning(['kind', 'itemId'])
    .execute();
  const names = items.flatMap((item) =>
    added.some(({ kind, itemId }) => kind === item.kind && itemId === item.id) ? [item.name] : [],
  );
  if (names.length) {
    await recordItems(db, by, 'category.added', category, names);
  }
  return names.length;
}

/** Takes an item out of a category. Give it a transaction. */
export async function removeItem(
  db: Kysely<Database>,
  kinds: CategoryKinds,
  id: string,
  place: Place,
  { by, viewer }: Changer,
  access?: Access,
) {
  const category = await lockCategory(db, id);
  const items = await findItems(db, kinds, [place], viewer, access);
  const removed = await db
    .deleteFrom('categoryItems')
    .where('categoryId', '=', id)
    .where('kind', '=', place.kind)
    .where('itemId', '=', place.id)
    .returning('itemId')
    .execute();
  if (removed.length) {
    await recordItems(
      db,
      by,
      'category.removed',
      category,
      items.map(({ name }) => name),
    );
  }
}

/** Nobody deletes it halfway. */
async function lockCategory(db: Kysely<Database>, id: string) {
  const category = await db
    .selectFrom('categories')
    .select(['id', 'name'])
    .where('id', '=', id)
    .forKeyShare()
    .executeTakeFirst();
  if (!category) {
    throw noCategory();
  }
  return category;
}

/** Changes the categories of one item. A name that is new becomes a category. */
async function changeCategoriesOf(
  db: Kysely<Database>,
  kinds: CategoryKinds,
  place: Place,
  { add, remove }: z.infer<typeof Change>,
  changer: Changer,
) {
  // Always in the same order, so two changes never wait for each other.
  const names = [...new Map(add.map((name) => [name.toLowerCase(), name]))].toSorted(
    ([one], [other]) => (one < other ? -1 : 1),
  );
  for (const [, name] of names) {
    let category = await findByName(db, name);
    if (!category) {
      if (!changer.viewer.may('categories.edit')) {
        throw notAllowed();
      }
      category = { id: await addCategory(db, { name, description: '' }, changer.by) };
    }
    await addItems(db, kinds, category.id, [place], changer);
  }
  for (const name of remove) {
    const category = await findByName(db, name);
    if (category) {
      await removeItem(db, kinds, category.id, place, changer);
    }
  }
}

const findByName = (db: Kysely<Database>, name: string) =>
  db
    .selectFrom('categories')
    .select('id')
    .where((row) => row(row.fn('lower', ['name']), '=', sql<string>`lower(${name})`))
    .executeTakeFirst();

export const noCategory = () => fail(404, 'This category does not exist.', 'no-category');

async function explain<Result>(work: () => Promise<Result>) {
  try {
    return await work();
  } catch (error) {
    if (isTaken(error)) {
      throw fail(409, 'There is already a category with this name.', 'category-name-taken');
    }
    throw error;
  }
}
