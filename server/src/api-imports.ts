import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, Database } from '@vocator/plugin-kit/server';

import { fieldToApi } from './api-request.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { linesOf, noImport } from './imports.ts';
import { sure } from './sure.ts';

const Time = z.iso.datetime();
const Import = z.object({
  id: z.uuid(),
  name: z.string().describe('The name of the file, or of what a plugin gave.'),
  startedBy: z.string().describe('Who did it.'),
  status: z
    .enum(['uploading', 'ready', 'checking', 'checked', 'running', 'stopped', 'done'])
    .describe(
      '`uploading` waits for the rest of the file, `ready` for someone who chooses what is in the columns, and `checked` for a yes. `checking` and `running` go on by themselves, and `stopped` can go on where it was.',
    ),
  problem: z.string().nullable().describe('Why it stopped, if something went wrong.'),
  rows: z.int().describe('How many rows the file has.'),
  added: z.int(),
  updated: z.int(),
  same: z.int().describe('Everything in the row was there already.'),
  skipped: z.int(),
  duplicates: z.int().describe('How many pairs of possible duplicates it caused.'),
  reasons: z
    .array(
      z.object({
        problem: z.string(),
        field: z.string().nullable().describe('Such as `email` or `fields.age`.'),
        count: z.int(),
      }),
    )
    .describe('Why rows were skipped.'),
  createdAt: Time,
  finishedAt: Time.nullable(),
});

const example = {
  id: '0199f210-2b3c-7d4e-9f50-6a7b8c9d0e1f',
  ...{ name: 'customers.csv', startedBy: 'Noor Bakker', status: 'done' as const, problem: null },
  ...{ rows: 1200, added: 1100, updated: 80, same: 15, skipped: 5, duplicates: 2 },
  reasons: [{ problem: 'email', field: 'email', count: 5 }],
  createdAt: '2027-01-14T09:30:00.000Z',
  finishedAt: '2027-01-14T09:31:10.000Z',
};

/** What other systems can read of imports. It never has what was in a row. */
export const importRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'imports.list': apiRequest({
    ...{ method: 'GET', path: '/imports', permission: 'contacts.view' },
    title: 'List imports',
    description:
      'Gives the imports of contacts, with the newest first, and how many contacts they added and changed. What was in the skipped rows is only in Vocator.',
    query: Page,
    answer: pageOf(Import),
    example: { answer: { data: [example], next: null } },
    async run({ app, db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const rows = await readImports(db, app)
        .$if(from !== undefined, (query) => query.where('id', '<', sure(from)))
        .orderBy('id', 'desc')
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(rows, '/imports', {}, ({ id }) => [id], toImport);
    },
  }),

  'imports.read': apiRequest({
    ...{ method: 'GET', path: '/imports/{id}', permission: 'contacts.view' },
    title: 'Get an import',
    description: 'Gives one import, for example to see whether it is done.',
    params: z.object({ id: z.uuid().describe('The ID of the import.') }),
    answer: Import,
    example: { answer: example },
    async run({ app, db, params: { id } }) {
      const row = await readImports(db, app).where('id', '=', id).executeTakeFirst();
      if (!row) {
        throw noImport();
      }
      return toImport(row);
    },
  }),
});

/** Someone who only sees their own contacts has only their own imports here. */
const readImports = (db: Kysely<Database>, app: ApiApp) =>
  db
    .selectFrom('contactImports')
    .select(['id', 'name', 'userName', 'status', 'problem', 'result', 'settings', 'lines'])
    .select(['createdAt', 'finishedAt'])
    .where(app.reach('contacts.view', 'contactImports.userId'));
type Row = Awaited<ReturnType<ReturnType<typeof readImports>['execute']>>[number];

function toImport(row: Row): z.infer<typeof Import> {
  const { id, name, userName: startedBy, status, problem, result, settings } = row;
  const {
    added = 0,
    updated = 0,
    same = 0,
    skipped = 0,
    duplicates = 0,
    reasons = [],
  } = result ?? {};
  return {
    ...{ id, name, startedBy, status, problem, added, updated, same, skipped, duplicates },
    rows: linesOf(row, settings),
    reasons: reasons.map(({ problem, field, count }) => ({
      ...{ problem, field: field && fieldToApi(field), count },
    })),
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}
