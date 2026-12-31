import { z } from 'zod';

import type { ApiRequest } from '@vocator/plugin-kit/server';

import { exampleCategories } from './api-category-filter.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { byApp } from './by.ts';
import {
  addCategory,
  addItems,
  changeCategory,
  ChangedCategory,
  deleteCategory,
  ItemPlace,
  NewCategory,
  oneCategory,
  readCategories,
  readGroups,
  removeItem,
} from './categories.ts';
import { viewerOf } from './category-kinds.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid().describe('The ID of the category.') });
const kind = z
  .string()
  .describe(
    '`campaigns`, `segments`, `emails`, `forms` or `pages`, or a kind of a plugin, such as `shop:products`.',
  );

const Category = z.object({
  id: z.uuid(),
  name: z.string().describe('No two categories have the same name.'),
  description: z.string(),
  createdAt: z.iso.datetime(),
});
const WithItems = Category.extend({
  items: z
    .array(z.object({ kind, id: z.string(), name: z.string() }))
    .describe('What is in it. Kinds that the app may not see are left out.'),
});

const example = {
  ...sure(exampleCategories[0]),
  description: 'Everything for the open day in March.',
  createdAt: '2027-01-14T09:30:00.000Z',
};
const item = { kind: 'emails', id: '0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f' };

const shown = ({ createdAt, ...category }: { createdAt: Date } & Record<string, unknown>) => ({
  ...(category as Omit<z.infer<typeof Category>, 'createdAt'>),
  createdAt: createdAt.toISOString(),
});

/** What other systems can do with categories. */
export const categoryRequests = ({
  categoryKinds: kinds,
  ...tools
}: ApiTools): Record<string, ApiRequest> => ({
  'categories.list': apiRequest({
    ...{ method: 'GET', path: '/categories', permission: 'categories.view' },
    title: 'List categories',
    description: 'Gives all categories, with the oldest first.',
    query: Page,
    answer: pageOf(Category),
    example: { answer: { data: [example], next: null } },
    async run({ db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const rows = await readCategories(db)
        .clearOrderBy()
        .$if(from !== undefined, (query) => query.where('id', '>', sure(from)))
        .orderBy('id')
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(rows, '/categories', {}, ({ id }) => [id], shown);
    },
  }),

  'categories.read': apiRequest({
    ...{ method: 'GET', path: '/categories/{id}', permission: 'categories.view' },
    title: 'Get a category',
    description: 'Gives one category, with what is in it.',
    params: Id,
    answer: WithItems,
    example: { answer: { ...example, items: [{ ...item, name: 'Invitation' }] } },
    async run({ app, db, params: { id } }) {
      const category = await oneCategory(db, id);
      const { groups } = await readGroups(db, kinds, viewerOf(app), id);
      return {
        ...shown(category),
        items: groups.flatMap(({ kind, items }) =>
          items.map(({ id, name }) => ({ kind, id, name })),
        ),
      };
    },
  }),

  'categories.add': apiRequest({
    ...{ method: 'POST', path: '/categories', permission: 'categories.edit' },
    title: 'Add a category',
    description: 'Adds an empty category.',
    body: z.strictObject({ ...NewCategory.shape }),
    answer: Category,
    example: { body: { name: example.name, description: example.description }, answer: example },
    async run({ app, db, address, body }) {
      const id = await addCategory(db, body, byApp(app, address));
      return shown(await oneCategory(db, id));
    },
  }),

  'categories.change': apiRequest({
    ...{ method: 'PATCH', path: '/categories/{id}', permission: 'categories.edit' },
    title: 'Change a category',
    description: 'Changes the name or the description, and leaves what you do not send.',
    params: Id,
    body: z.strictObject({ ...ChangedCategory.shape }),
    answer: Category,
    example: { body: { name: example.name }, answer: example },
    async run({ app, db, address, params: { id }, body }) {
      await changeCategory(db, id, body, byApp(app, address));
      return shown(await oneCategory(db, id));
    },
  }),

  'categories.delete': apiRequest({
    ...{ method: 'DELETE', path: '/categories/{id}', permission: 'categories.delete' },
    title: 'Delete a category',
    description: 'Deletes a category, and nothing that is in it.',
    params: Id,
    run: ({ app, db, address, params: { id } }) => deleteCategory(db, id, byApp(app, address)),
  }),

  'categories.add-items': apiRequest({
    ...{ method: 'POST', path: '/categories/{id}/items', permission: 'categories.edit' },
    ...{ status: 200, title: 'Add items to a category' },
    description:
      'Puts 1 to 100 items in a category. The app also needs **View** for each kind of item. When one of them is not there, none is added. An item that is already in the category stays in it.',
    params: Id,
    body: z.strictObject({
      items: z
        .array(
          z.strictObject({
            kind: ItemPlace.shape.kind.describe(sure(kind.description)),
            id: ItemPlace.shape.id,
          }),
        )
        .min(1)
        .max(100),
    }),
    answer: z.object({ added: z.int().describe('How many of them were not in it yet.') }),
    example: { body: { items: [item] }, answer: { added: 1 } },
    async run({ app, db, address, params: { id }, body: { items } }) {
      const changer = { by: byApp(app, address), viewer: viewerOf(app) };
      return { added: await addItems(db, kinds, id, items, changer, { onlySees: true }) };
    },
  }),

  'categories.remove-item': apiRequest({
    ...{ method: 'DELETE', path: '/categories/{id}/items/{kind}/{item}' },
    permission: 'categories.edit',
    title: 'Remove an item from a category',
    description:
      'Takes an item out of a category, and leaves the item itself. The app also needs **View** for the kind of item. That also works when the item is not in the category.',
    params: Id.extend({
      kind: ItemPlace.shape.kind.describe(sure(kind.description)),
      item: ItemPlace.shape.id.describe('The ID of the item.'),
    }),
    async run({ app, db, address, params: { id, kind, item } }) {
      const changer = { by: byApp(app, address), viewer: viewerOf(app) };
      await removeItem(db, kinds, id, { kind, id: item }, changer, { onlySees: true });
    },
  }),
});
