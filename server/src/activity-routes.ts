import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { kinds } from './activity.ts';
import type { PermissionGroup } from './permissions.ts';
import type { Plugin } from './plugins.ts';

const pageSize = 50;

const Filter = z.object({
  person: z.uuid().optional(),
  kind: z.string().max(200).optional(),
  from: z.coerce.date().optional(),
  until: z.coerce.date().optional(),
  /** The last entry that is already on the screen. */
  before: z.uuid().optional(),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  groups: PermissionGroup[];
  plugins: Plugin[];
  /** After how many days an entry is deleted. */
  days: number;
}

/**
 * The routes to read the activity log, at `/auth/api/activity`. There is no
 * route to change or delete an entry, or to choose how long they stay.
 */
export function activityRouter({ db, allow, groups, plugins, days }: Options) {
  const router = Router();

  router.get('/', allow('activity.view'), async (request, response) => {
    const { person, kind, from, until, before } = Filter.parse(request.query);
    let query = db
      .selectFrom('activity')
      .select(['id', 'at', 'kind', 'userId', 'userName', 'subjectId', 'subjectName'])
      .select(['details', 'address'])
      .orderBy('at', 'desc')
      .orderBy('id', 'desc')
      // One more than fits, to know whether there are older ones.
      .limit(pageSize + 1);
    // The command `cleanup:run` deletes older ones, and it can be a while ago that it ran.
    query = query.where('at', '>=', sql<Date>`now() - ${days} * interval '1 day'`);
    if (person) {
      query = query.where((row) =>
        row.or([row('userId', '=', person), row('subjectId', '=', person)]),
      );
    }
    if (kind) {
      query = query.where('kind', '=', kind);
    }
    if (from) {
      query = query.where('at', '>=', from);
    }
    if (until) {
      query = query.where('at', '<', until);
    }
    if (before) {
      // PostgreSQL looks up the time itself, because it is more exact than a date in JavaScript.
      query = query.where((row) =>
        row(
          row.refTuple('at', 'id'),
          '<',
          row
            .selectFrom('activity as last')
            .select(['last.at', 'last.id'])
            .where('id', '=', before)
            .$asTuple('at', 'id'),
        ),
      );
    }
    const entries = await query.execute();
    response.json({ entries: entries.slice(0, pageSize), more: entries.length > pageSize });
  });

  /** What the screen needs to know once: what to filter on, and the words of plugins. */
  router.get('/about', allow('activity.view'), async (_request, response) => {
    const users = await db
      .selectFrom('users')
      .select(['id', 'name', 'email'])
      .orderBy('name')
      .execute();
    const deleted = await db
      .selectFrom('activity')
      .select(['subjectId as id', 'subjectName as name'])
      .where('kind', '=', 'user.deleted')
      .orderBy('subjectName')
      .execute();
    response.json({
      days,
      people: [...users, ...deleted],
      kinds,
      groups,
      plugins: plugins
        .filter(({ activity }) => activity.length)
        .map(({ title, titles, activity }) => ({ title, titles, kinds: activity })),
    });
  });

  return router;
}
