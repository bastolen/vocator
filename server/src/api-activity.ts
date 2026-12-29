import { sql } from 'kysely';
import { z } from 'zod';

import type { ApiRequest } from '@vocator/plugin-kit/server';

import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { sure } from './sure.ts';

const Time = z.iso.datetime();
const Entry = z.object({
  id: z.uuid(),
  at: Time,
  kind: z
    .string()
    .describe(
      'What happened, such as `user.invited`, `login.failed` or `hello:greeted` of a plugin.',
    ),
  by: z
    .object({
      type: z.enum(['user', 'app']),
      id: z.uuid().nullable().describe('The ID of the user. Empty for an app.'),
      name: z.string().describe('The name at that time.'),
      user: z.string().optional().describe('The user that the app did it for, with OAuth.'),
    })
    .nullable()
    .describe('Who did it. Empty when nobody was signed in, or when it happened on the server.'),
  about: z
    .object({ id: z.uuid().nullable(), name: z.string().nullable() })
    .nullable()
    .describe('The user, segment or something else that it is about.'),
  details: z
    .record(z.string(), z.unknown())
    .describe(
      'More about it, which is different for each kind. A change has the old and the new value.',
    ),
  address: z.string().nullable().describe('The IP address, if it is known.'),
});

const example = {
  id: '0199f220-4d5e-7f60-8a71-2b3c4d5e6f70',
  ...{ at: '2027-01-14T09:30:00.000Z', kind: 'segment.changed' },
  by: { type: 'user' as const, id: '0199f1a0-1b2c-7d3e-8f40-5a6b7c8d9e0f', name: 'Noor Bakker' },
  about: { id: '0199f1d8-41c7-7b90-8f2e-6a5d4c3b2e19', name: 'Ceramics in Utrecht' },
  ...{ details: {}, address: '203.0.113.7' },
};

/** What other systems can read of the activity log. Nothing can change it. */
export const activityRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'activity.list': apiRequest({
    ...{ method: 'GET', path: '/activity', permission: 'activity.view' },
    title: 'List the activity log',
    description:
      'Gives what people and apps did, with the newest first, and from which IP address. Entries go away after some time, which is 31 days unless someone chose another number on the server.',
    query: Page.extend({
      user: z.uuid().optional().describe('Only what this user did, or what was done to them.'),
      kind: z.string().max(200).optional().describe('Only this kind.'),
      since: z.iso.datetime({ offset: true }).optional().describe('Only from this moment on.'),
      until: z.iso.datetime({ offset: true }).optional().describe('Only before this moment.'),
    }),
    answer: pageOf(Entry),
    example: { answer: { data: [example], next: null } },
    async run({ db, query: { after, user, kind, since, until } }) {
      const [at, id] =
        readCursor(after, z.tuple([z.iso.datetime({ offset: true }), z.uuid()])) ?? [];
      const rows = await db
        .selectFrom('activity')
        .select(['id', 'at', 'kind', 'userId', 'userName', 'subjectId', 'subjectName'])
        .select(['details', 'address'])
        // More exact than a date in JavaScript, so a page starts where the last one stopped.
        .select(sql<string>`to_json(at) #>> '{}'`.as('place'))
        .where('at', '>=', sql<Date>`now() - ${tools.activityDays} * interval '1 day'`)
        .$if(user !== undefined, (query) =>
          query.where((row) =>
            row.or([row('userId', '=', sure(user)), row('subjectId', '=', sure(user))]),
          ),
        )
        .$if(kind !== undefined, (query) => query.where('kind', '=', sure(kind)))
        .$if(since !== undefined, (query) => query.where('at', '>=', new Date(sure(since))))
        .$if(until !== undefined, (query) => query.where('at', '<', new Date(sure(until))))
        .$if(at !== undefined, (query) =>
          query.where(sql<boolean>`(at, id) < (${at}::timestamptz, ${id}::uuid)`),
        )
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(
        rows,
        '/activity',
        { user, kind, since, until },
        ({ place, id }) => [place, id],
        ({ id, at, kind, userId, userName, subjectId, subjectName, details, address }) => {
          const { app, ...rest } = details;
          const isApp = typeof app === 'string';
          return {
            ...{ id, at: at.toISOString(), kind, address },
            details: isApp ? rest : details,
            by: isApp
              ? { type: 'app' as const, id: null, name: app, ...(userName && { user: userName }) }
              : userName === null
                ? null
                : { type: 'user' as const, id: userId, name: userName },
            about:
              subjectId === null && subjectName === null
                ? null
                : { id: subjectId, name: subjectName },
          };
        },
      );
    },
  }),
});
