import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiRequest, Database } from '@vocator/plugin-kit/server';

import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { noFile } from './library.ts';
import { fileColumns, mediaPath } from './media-files.ts';
import { sure } from './sure.ts';

const types = ['jpg', 'png', 'gif', 'pdf'] as const;

const LibraryFile = z.object({
  id: z.uuid(),
  name: z.string().describe('What people call it in Vocator.'),
  type: z.enum(types),
  url: z
    .url()
    .describe(
      'Where everyone can open it. This changes when someone hides or shows the address, so ask for it again when it stops working.',
    ),
  hidden: z
    .boolean()
    .describe(
      'Whether the address is hidden: it is long and random, and search engines hear that they should not list it. Everyone with the address can still open the file.',
    ),
  alt: z.string().describe('The alt text of a picture. Empty when it has none.'),
  width: z.number().nullable().describe('In pixels. Empty for a PDF.'),
  height: z.number().nullable().describe('In pixels. Empty for a PDF.'),
  size: z.number().describe('In bytes.'),
  createdAt: z.iso.datetime(),
});

const example = {
  id: '0c1d2e3f-4a5b-4c6d-8e7f-8a9b0c1d2e3f',
  ...{ name: 'Summer sale', type: 'jpg' as const, hidden: false, alt: 'A red kite on the beach' },
  url: 'https://vocator.example.com/media/summer-sale.jpg',
  ...{ width: 1200, height: 800, size: 184_320, createdAt: '2027-01-14T09:30:00.000Z' },
};

/** What other systems can read of the library. */
export const fileRequests = (tools: ApiTools): Record<string, ApiRequest> => {
  const shown = ({ address, createdAt, ...file }: Row) => ({
    ...file,
    url: tools.maker.publicUrl + mediaPath({ address }),
    createdAt: createdAt.toISOString(),
  });
  return {
    'files.list': apiRequest({
      ...{ method: 'GET', path: '/files', permission: 'files.view' },
      title: 'List files',
      description:
        'Gives the pictures and PDFs in the library, also those with a hidden address. What is in the bin is not in it.',
      query: Page.extend({ type: z.enum(types).optional() }),
      answer: pageOf(LibraryFile),
      example: { answer: { data: [example], next: null } },
      async run({ db, query: { after, type } }) {
        const from = readCursor(after, z.tuple([z.uuid()]));
        const rows = await readFiles(db)
          .$if(from !== undefined, (query) => query.where('id', '>', sure(from)[0]))
          .$if(type !== undefined, (query) => query.where('type', '=', sure(type)))
          .limit(tools.pageSize + 1)
          .execute();
        return tools.page(rows, '/files', { type }, ({ id }) => [id], shown);
      },
    }),

    'files.read': apiRequest({
      ...{ method: 'GET', path: '/files/{id}', permission: 'files.view' },
      title: 'Get a file',
      description: 'Gives one picture or PDF of the library.',
      params: z.object({ id: z.uuid().describe('The ID of the file.') }),
      answer: LibraryFile,
      example: { answer: example },
      async run({ db, params: { id } }) {
        const file = await readFiles(db).where('id', '=', id).executeTakeFirst();
        if (!file) {
          throw noFile();
        }
        return shown(file);
      },
    }),
  };
};

// Not in the order of time, because the IDs are random.
const readFiles = (db: Kysely<Database>) =>
  db.selectFrom('mediaFiles').select(fileColumns).where('deletedAt', 'is', null).orderBy('id');

type Row = Awaited<ReturnType<ReturnType<typeof readFiles>['execute']>>[number];
