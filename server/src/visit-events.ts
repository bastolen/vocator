import { sql } from 'kysely';

import { fits, type FindEvents } from './email-events.ts';
import { campaign } from './form-visits.ts';
import type { Detail, Part, Subject } from './rules.ts';

/** What people do on the websites that Vocator follows, by what is in `on` of a rule. */
export const visitEvents: Record<string, FindEvents> = {
  // Every time that someone opened it.
  'visit:page': ({ page }) => sql`
    select visit.contact_id, page.at from website_visit_pages page
    join website_visits visit on visit.id = page.visit_id
    where ${ofPage(page)}`,
  // Once for each visit. The values belong together, so they have to be in one address.
  'visit:utm': (where) => sql`
    select visit.contact_id, min(page.at) as at from website_visit_pages page
    join website_visits visit on visit.id = page.visit_id
    where utm <> '{}' and ${sql.join(
      [
        sql`true`,
        ...Object.entries(where).map(([key, part]) => fits(sql`(utm ->> ${key}::text)`, part)),
      ],
      sql` and `,
    )}
    group by visit.id`,
  'visit:device': ({ device }) => sql`
    select visit.contact_id, visit.started_at as at from website_visits visit
    join contact_devices device on device.id = visit.device_id
    where ${device ? sql`device.kind = any(${device.value}::text[])` : sql`true`}`,
};

/** The last page that someone opened, for `visit:last`. */
export const lastVisit = sql`(
  select max(last_view_at) from website_visits where contact_id = contacts.id
)`;

/**
 * The address as Vocator stores it, whatever someone pasted: without `https://`, `www.` and what comes
 * after a question mark, and with other letters than those of English as the browser sends them.
 */
export const tidyPage = (typed: string) =>
  typed
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/[?#].*$/s, '')
    .replace(/[^\u0021-\u007e]+/gu, (part) => encodeURIComponent(part.toWellFormed()));

/** Without the last slash, because a page is the same with and without it. */
const withoutSlash = (page: string) => page.replace(/(?!^)\/+$/, '');

/** `/pricing` is on every website, and `example.com/pricing` only on that one. */
export function ofPage(part?: Part) {
  if (!part) {
    return sql`true`;
  }
  const address = sql`page.address`;
  const full = sql`(visit.website || page.address)`;
  if (part.is === 'any') {
    const pages = (part.value as string[]).map((page) => withoutSlash(tidyPage(page)));
    const own = { is: part.is, value: pages };
    return sql`(${fits(address, own)} or ${fits(sql`rtrim(${full}, '/')`, own)})`;
  }
  const value = tidyPage(part.value as string);
  const where = part.is === 'starts' && value.startsWith('/') ? address : full;
  return fits(where, { ...part, value });
}

/** Whether the contact of a `run` of a campaign visited this page after the run started. */
export const visitedInRun = (
  is: 'is' | 'starts' | 'contains',
  page: string,
) => sql<boolean>`exists (
  select from website_visits visit join website_visit_pages page on page.visit_id = visit.id
  where visit.contact_id = run.contact_id and page.at >= run.started_at
    and ${ofPage(is === 'is' ? { is: 'any', value: [page] } : { is, value: page })})`;

const plain = { title: '', titles: {}, options: [], sensitive: false };
const free = (key: string): Detail => ({
  ...{ key, title: '', titles: {}, options: [], free: true },
});

/** What a rule can say about visits. Whoever sees a contact sees these too. */
export const visitSubjects: Subject[] = [
  { ...plain, on: 'visit:last', kind: 'date-time', past: true },
  { ...plain, on: 'visit:page', kind: 'event', details: [free('page')] },
  { ...plain, on: 'visit:utm', kind: 'event', details: campaign.map(free) },
  {
    ...{ ...plain, on: 'visit:device', kind: 'event' },
    details: [
      {
        ...{ key: 'device', title: '', titles: {} },
        // The screens have their own words for these.
        options: [
          { value: 'computer', label: 'Computer' },
          { value: 'phone', label: 'Phone' },
          { value: 'tablet', label: 'Tablet' },
        ],
      },
    ],
  },
];
