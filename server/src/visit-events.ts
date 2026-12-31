import { sql, type RawBuilder } from 'kysely';

import { fits, type FindEvents } from './email-events.ts';
import { campaign } from './form-visits.ts';
import type { Detail, Part, Subject } from './rules.ts';
import { sure } from './sure.ts';
import { eventKinds, type EventKind } from './tracking-place.ts';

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
  // Every time that someone did it.
  'visit:bottom': ({ page }) => done('bottom', ofPage(page)),
  'visit:link': ({ to }) => done('link', ofAddress(to)),
  'visit:download': ({ file }) => done('download', ofAddress(file)),
  'visit:search': ({ words }) => done('search', words ? fits(sql`page.name`, words) : sql`true`),
  'visit:event': ({ name, value }) =>
    done(
      'event',
      sql`${name ? fits(sql`page.name`, name) : sql`true`} and ${
        value
          ? sql`exists (select from jsonb_each_text(page.details) detail where ${fits(sql`detail.value`, value)})`
          : sql`true`
      }`,
    ),
};

/** The events of a kind. Each has the page where it happened, so rules read both in the same way. */
const done = (kind: EventKind, where: RawBuilder<unknown>) => sql`
  select visit.contact_id, page.at from website_visit_events page
  join website_visits visit on visit.id = page.visit_id
  where page.kind = ${kind} and ${where}`;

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
export const withoutSlash = (page: string) => page.replace(/(?!^)\/+$/, '');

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

/** The address of a link or a file, which starts with the name of its website. */
function ofAddress(part?: Part) {
  if (!part) {
    return sql`true`;
  }
  return part.is === 'any'
    ? fits(sql`rtrim(page.name, '/')`, {
        ...{
          is: part.is,
          value: (part.value as string[]).map((one) => withoutSlash(tidyPage(one))),
        },
      })
    : fits(sql`page.name`, { ...part, value: tidyPage(part.value as string) });
}

/** What a rule about an event can be about. */
const about = { bottom: 'page', link: 'to', download: 'file', search: 'words', event: 'name' };

/** Whether the contact of a `run` of a campaign did this after the run started. */
export function didInRun(kind: EventKind, is: 'any' | 'is' | 'starts' | 'contains', text: string) {
  const part: Part = is === 'is' ? { is: 'any', value: [text] } : { is, value: text };
  const find = sure(visitEvents[`visit:${kind}`]);
  return sql<boolean>`exists (
    select from (${find(is === 'any' ? {} : { [about[kind]]: part })}) done
    where done.contact_id = run.contact_id and done.at >= run.started_at
  )`;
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
  ...eventKinds.map((kind) => ({
    ...{ ...plain, on: `visit:${kind}`, kind: 'event' as const },
    details: [free(about[kind]), ...(kind === 'event' ? [free('value')] : [])],
  })),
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
