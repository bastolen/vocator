import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, Database, PluginContext } from '@vocator/plugin-kit/server';

import { addPoints, log, pointsOf } from './store.ts';

const Id = z.object({ id: z.uuid().describe('The ID of the contact.') });
const Points = z.object({ id: z.uuid(), points: z.number().int() });
const Amount = z.object({ points: z.number().int().min(0).max(1000) });

/** Refuses a contact that the app may not see, as if it is not there. */
async function findContact(db: Kysely<Database>, app: ApiApp, id: string) {
  const contact = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', '=', id)
    .where(app.reach('contacts.view', 'contacts.ownerId'))
    .executeTakeFirst();
  if (!contact) {
    throw Object.assign(new Error('There is no such contact.'), {
      ...{ status: 404, code: 'contact-not-found' },
    });
  }
}

/** One request of every method. */
export function addApiRequests({ db: outside, addApiRequest }: PluginContext) {
  addApiRequest('ping', {
    method: 'GET',
    path: '/ping',
    permission: null,
    unlimited: true,
    title: 'Say hello to the test plugin',
    description: 'Every app may do this, and it does not count for the limit.',
    answer: z.object({ app: z.string() }),
    example: { answer: { app: 'Webshop' } },
    run: async ({ app }) => ({ app: app.name }),
  });

  addApiRequest('log.list', {
    method: 'GET',
    path: '/log',
    permission: 'test-plugin.view',
    title: 'List the log',
    description: 'Gives what the test plugin did, with the newest first.',
    query: z.object({ size: z.coerce.number().int().min(1).max(100).default(10) }),
    answer: z.object({ data: z.array(z.object({ id: z.uuid(), hook: z.string() })) }),
    run: async ({ app, db, query }) => ({
      data: await db
        .selectFrom('testPluginLog')
        .select(['id', 'hook'])
        .where(app.reach('test-plugin.view', 'testPluginLog.userId'))
        .orderBy('id', 'desc')
        .limit(query.size)
        .execute(),
    }),
  });

  addApiRequest('points.find', {
    method: 'POST',
    path: '/points/find',
    onlyReads: true,
    permission: ['test-plugin.view', 'contacts.view'],
    reach: false,
    title: 'Find the points of a contact',
    description: 'Changes nothing. The email address is in the body.',
    body: z.object({ email: z.email() }),
    answer: z.object({ data: z.array(Points) }),
    run: async ({ app, db, body }) => ({
      data: await db
        .selectFrom('contacts')
        .innerJoin('testPluginPoints', 'contactId', 'contacts.id')
        .select(['contacts.id', 'points'])
        .where('email', '=', body.email.toLowerCase())
        .where(app.reach('contacts.view', 'contacts.ownerId'))
        .execute(),
    }),
  });

  addApiRequest('points.add', {
    method: 'POST',
    path: '/contacts/{id}/points',
    status: 202,
    permission: ['test-plugin.edit', 'contacts.view'],
    title: 'Give points',
    description: 'Adds points to those that are there.',
    params: Id,
    body: Amount,
    answer: Points,
    example: { body: { points: 2 } },
    async run({ app, db, params: { id }, body, afterwards }) {
      await findContact(db, app, id);
      afterwards(() => log(outside, 'addApiRequest', { contactId: id, detail: app.name }));
      return { id, points: await addPoints(db, id, body.points, 'API') };
    },
  });

  for (const method of ['PUT', 'PATCH'] as const) {
    addApiRequest(method === 'PUT' ? 'points.replace' : 'points.change', {
      method,
      path: '/contacts/{id}/points',
      permission: ['test-plugin.edit', 'contacts.view'],
      title: method === 'PUT' ? 'Replace the points' : 'Change the points',
      description: 'Sets how many points there are. PUT and PATCH do the same here.',
      params: Id,
      body: Amount,
      answer: Points,
      async run({ app, db, params: { id }, body }) {
        await findContact(db, app, id);
        const now = await pointsOf(db, id);
        return { id, points: await addPoints(db, id, body.points - now, 'API') };
      },
    });
  }

  addApiRequest('points.delete', {
    method: 'DELETE',
    path: '/contacts/{id}/points',
    permission: ['test-plugin.edit', 'contacts.view'],
    title: 'Take the points away',
    description: 'Leaves the contact without points.',
    params: Id,
    async run({ app, db, params: { id } }) {
      await findContact(db, app, id);
      await sql`delete from test_plugin_points where contact_id = ${id}`.execute(db);
    },
  });
}
