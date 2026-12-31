import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiRequest, Database } from '@vocator/plugin-kit/server';

import {
  category,
  exampleCategories,
  inCategory,
  ownCategories,
  withCategories,
  withItsCategories,
} from './api-category-filter.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { noPage } from './pages.ts';
import { sure } from './sure.ts';

const Time = z.iso.datetime();

const LandingPage = z.object({
  id: z.uuid(),
  name: z.string().describe('What people call it in Vocator.'),
  title: z
    .string()
    .describe('What visitors see in their browser. For a page that is not published, the draft.'),
  address: z.string().describe('What comes behind the domain, such as `courses/pottery`.'),
  url: z.string().nullable().describe('Where visitors find it. Empty when it is not published.'),
  isHome: z.boolean().describe('Whether visitors also get it on the bare domain.'),
  status: z.enum(['draft', 'published']).describe('Visitors only get a published page.'),
  changed: z.boolean().describe('Whether the draft is different from the published version.'),
  language: z.string().describe('Such as `en`.'),
  publishedAt: Time.nullable(),
  changedAt: Time,
  changedBy: z.string().nullable().describe('Who changed it last. Empty when that person is gone.'),
  categories: ownCategories,
});

const example = {
  id: '0199f204-6f70-7b8c-9d0e-1f2a3b4c5d6e',
  ...{ name: 'Open day', title: 'Come to our open day', address: 'open-day' },
  ...{ url: 'https://vocator.example.com/open-day', isHome: false },
  ...{ status: 'published' as const, changed: false, language: 'en' },
  publishedAt: '2027-01-14T09:30:00.000Z',
  ...{ changedAt: '2027-01-14T09:30:00.000Z', changedBy: 'Noor Bakker' },
  categories: exampleCategories,
};

/** What other systems can read of landing pages. */
export const pageRequests = (tools: ApiTools): Record<string, ApiRequest> => {
  const shown = (site: string, { publishedAt, changedAt, published, ...page }: Row) => ({
    ...page,
    url: published ? `${site}/${page.address}` : null,
    status: published ? ('published' as const) : ('draft' as const),
    publishedAt: published ? (publishedAt?.toISOString() ?? null) : null,
    changedAt: changedAt.toISOString(),
  });
  return {
    'pages.list': apiRequest({
      ...{ method: 'GET', path: '/pages', permission: 'pages.view' },
      title: 'List landing pages',
      description:
        'Gives the landing pages that people made in Vocator, with the oldest first. Choose a `status` to only get those.',
      query: Page.extend({ status: z.enum(['draft', 'published']).optional(), category }),
      answer: pageOf(LandingPage),
      example: { answer: { data: [example], next: null } },
      async run({ app, db, query: { after, status, category } }) {
        const from = readCursor(after, z.tuple([z.uuid()]));
        const rows = await readPages(db)
          .$if(category !== undefined, (query) =>
            query.where(inCategory(app, 'pages', sure(category), 'pages.id')),
          )
          .$if(from !== undefined, (query) => query.where('pages.id', '>', sure(from)[0]))
          .$if(status !== undefined, (query) =>
            query.where('published', status === 'published' ? 'is not' : 'is', null),
          )
          .limit(tools.pageSize + 1)
          .execute();
        const site = await tools.pagesAddress();
        const toItem = (row: Row) => shown(site, row);
        const page = tools.page(rows, '/pages', { status, category }, ({ id }) => [id], toItem);
        return { ...page, data: await withCategories(db, app, 'pages', page.data) };
      },
    }),

    'pages.read': apiRequest({
      ...{ method: 'GET', path: '/pages/{id}', permission: 'pages.view' },
      title: 'Get a landing page',
      description: 'Gives one landing page.',
      params: z.object({ id: z.uuid().describe('The ID of the landing page.') }),
      answer: LandingPage,
      example: { answer: example },
      async run({ app, db, params: { id } }) {
        const page = await readPages(db).where('pages.id', '=', id).executeTakeFirst();
        if (!page) {
          throw noPage();
        }
        return withItsCategories(db, app, 'pages', shown(await tools.pagesAddress(), page));
      },
    }),
  };
};

const readPages = (db: Kysely<Database>) =>
  db
    .selectFrom('pages')
    .leftJoin('users', 'users.id', 'pages.changedBy')
    .select(['pages.id', 'pages.name', 'address', 'isHome', 'publishedAt', 'pages.changedAt'])
    .select('users.name as changedBy')
    .select(sql<string>`coalesce(published, draft)->>'title'`.as('title'))
    .select(sql<string>`coalesce(published, draft)->>'language'`.as('language'))
    .select(sql<boolean>`published is not null`.as('published'))
    .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
    .where('pages.deletedAt', 'is', null)
    .orderBy('pages.id');

type Row = Awaited<ReturnType<ReturnType<typeof readPages>['execute']>>[number];
