import { z } from 'zod';

import type { PluginContext } from '@vocator/plugin-kit/server';

const Thing = z.object({ name: z.string().trim().min(1).max(200) });
const Id = z.object({ id: z.uuid() });

/** Items that do nothing, to put in categories. */
export function addThings(vocator: PluginContext) {
  const { router, db, allow } = vocator;
  const { addCategoryKind, addSearchGroup, copyCategories, forgetCategoryItem } = vocator;

  addCategoryKind('things', {
    ...{ title: 'Test items', titles: { nl: 'Testitems' }, icon: 'file' },
    ...{ permission: 'test-plugin.view', editPermission: 'test-plugin.edit' },
    // They belong to nobody.
    reach: false,
    async load({ db, ids }) {
      const things = await db
        .selectFrom('testPluginThings')
        .select(['id', 'name'])
        .$if(Boolean(ids), (query) => query.where('id', 'in', ids ?? []))
        .execute();
      return things.map((thing) => ({
        ...{ ...thing, to: '/plugins/test-plugin/things' },
        ...{ detail: 'From the test plugin', details: { nl: 'Van de testplugin' } },
      }));
    },
  });

  addSearchGroup('things', {
    ...{ title: 'Test items', titles: { nl: 'Testitems' }, icon: 'file' },
    ...{ permission: 'test-plugin.view', reach: false },
    list: {
      ...{ text: 'All test items', texts: { nl: 'Alle testitems' } },
      to: '/plugins/test-plugin/things',
    },
    async find({ db, matches, hasWords }) {
      // Nothing answers in time then, so you can see what the window says.
      if (hasWords('test-plugin-slow')) {
        await new Promise((done) => {
          setTimeout(done, 3000);
        });
      }
      const things = await db
        .selectFrom('testPluginThings')
        .select(['id', 'name'])
        .where(matches('testPluginThings.name'))
        .limit(200)
        .execute();
      return things.map(({ id, name }) => ({
        ...{ title: name, titles: { nl: name }, to: '/plugins/test-plugin/things', exact: [id] },
        ...{ detail: 'From the test plugin', details: { nl: 'Van de testplugin' } },
      }));
    },
  });

  router.get('/things', allow('test-plugin.view', { reach: false }), async (_request, response) => {
    response.json(await db.selectFrom('testPluginThings').selectAll().orderBy('name').execute());
  });

  router.post('/things', allow('test-plugin.edit'), async (request, response) => {
    const made = await db
      .insertInto('testPluginThings')
      .values(Thing.parse(request.body))
      .returning('id')
      .executeTakeFirstOrThrow();
    response.json(made);
  });

  router.post('/things/:id/copy', allow('test-plugin.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const copy = await db.transaction().execute(async (transaction) => {
      const { name } = await transaction
        .selectFrom('testPluginThings')
        .select('name')
        .where('id', '=', id)
        .executeTakeFirstOrThrow();
      const copy = await transaction
        .insertInto('testPluginThings')
        .values({ name })
        .returning('id')
        .executeTakeFirstOrThrow();
      await copyCategories(transaction, 'things', id, copy.id);
      return copy;
    });
    response.json(copy);
  });

  router.delete('/things/:id', allow('test-plugin.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      await transaction.deleteFrom('testPluginThings').where('id', '=', id).execute();
      await forgetCategoryItem(transaction, 'things', id);
    });
    response.json({});
  });
}
