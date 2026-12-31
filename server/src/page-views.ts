import type { Request } from 'express';
import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** How often visitors got a landing page, for every day in the time zone of Vocator. */
    pageViews: { pageId: string; day: string; views: number };
  }
}

/** What programs call themselves that open pages without a person who looks. Cubot makes phones. */
const robots =
  /(?<!\bcu)bot(\b|_)|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|headless|monitor|lighthouse|axios|node/i;

/** Whether it is probably the browser of a person, and not a program that says what it is. */
export const isBrowser = (request: Pick<Request, 'get'>) =>
  isBrowserName(request.get('User-Agent') ?? '');

/** The same for a name that something else passes on. */
export const isBrowserName = (userAgent: string) => userAgent !== '' && !robots.test(userAgent);

/**
 * Whether a person probably looks. Search engines, chat apps that show a link, and browsers that
 * already load a page before someone opens it do not count.
 */
export function isPerson(request: Pick<Request, 'method' | 'get'>) {
  const purpose = request.get('Sec-Purpose') ?? request.get('Purpose') ?? '';
  return (
    request.method === 'GET' && isBrowser(request) && !/prefetch|prerender|preview/i.test(purpose)
  );
}

export const today = (timeZone: string) => sql<string>`(now() at time zone ${timeZone})::date`;

/** Adds one to the day. It keeps nothing about the visitor, so the same person can count twice. */
export async function countView(db: Kysely<Database>, pageId: string, timeZone: string) {
  await db
    .insertInto('pageViews')
    .values({ pageId, day: today(timeZone), views: 1 })
    .onConflict((row) =>
      row.columns(['pageId', 'day']).doUpdateSet({ views: sql`page_views.views + 1` }),
    )
    .execute();
}

/** The views of the last days together, of the page in this row. */
export const recentViews = (days: number, timeZone: string) =>
  sql<number>`(
    select coalesce(sum(views), 0)::int from page_views
    where page_id = pages.id and day > ${today(timeZone)} - ${days}::int
  )`;

export interface PageViews {
  /** Every day from old to new, also those without a view. */
  days: { day: string; views: number }[];
  /** Since the page was made. */
  total: number;
  /** People in these days who agreed that Vocator follows them. Each counts once. */
  agreed: number;
}

export async function readViews(
  db: Kysely<Database>,
  pageId: string,
  { days, timeZone }: { days: number; timeZone: string },
): Promise<PageViews> {
  const { rows } = await sql<{ day: string; views: number }>`
    select to_char(day, 'YYYY-MM-DD') as day, coalesce(views, 0) as views
    from (
      select ${today(timeZone)} - ago as day from generate_series(0, ${days - 1}::int) ago
    ) every_day
    left join (select day, views from page_views where page_id = ${pageId}) counted using (day)
    order by day`.execute(db);
  const { total } = await db
    .selectFrom('pageViews')
    .select(sql<number>`coalesce(sum(views), 0)::int`.as('total'))
    .where('pageId', '=', pageId)
    .executeTakeFirstOrThrow();
  const { agreed } = await db
    .selectFrom('websiteVisitPages')
    .innerJoin('websiteVisits', 'websiteVisits.id', 'visitId')
    .innerJoin('websiteBrowsers', 'websiteBrowsers.id', 'browserId')
    .select(sql<number>`count(distinct website_visits.contact_id)::int`.as('agreed'))
    .where('pageId', '=', pageId)
    .where('agreedAt', 'is not', null)
    .where(sql<boolean>`(at at time zone ${timeZone})::date > ${today(timeZone)} - ${days}::int`)
    .executeTakeFirstOrThrow();
  return { days: rows, total, agreed };
}
