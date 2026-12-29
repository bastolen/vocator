import type { Request } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { addEvent } from './contact-events.ts';
import { contactWasActive } from './contacts.ts';
import type { Devices } from './devices.ts';
import type { Movers } from './merge-contacts.ts';
import { hashOf, recognize, useCode } from './visitors.ts';

/** Who opened which pages, for browsers that Vocator may follow. */

declare module '@vocator/plugin-kit/server' {
  interface Database {
    websiteBrowsers: {
      id: Generated<string>;
      contactId: string;
      codeHash: Buffer;
      website: string;
      agreedAt: Date | null;
      agreedOn: string | null;
      withdrawnAt: Date | null;
      createdAt: Generated<Date>;
      lastViewAt: Generated<Date>;
    };
    websiteVisits: {
      id: Generated<string>;
      contactId: string;
      browserId: string | null;
      deviceId: string | null;
      website: string;
      startedAt: Generated<Date>;
      lastViewAt: Generated<Date>;
    };
    websiteVisitPages: {
      id: Generated<string>;
      visitId: string;
      at: Generated<Date>;
      address: string;
      title: string;
      /** The website that someone came from, such as `google.com`. */
      source: string | null;
      /** The email with the link that led here. */
      sentId: string | null;
      utm: Generated<Partial<Record<string, string>>>;
    };
  }
}

/** After so many minutes without a page, the next one begins a new visit. */
const pause = 30;

interface Followed {
  /** The number in the cookie. */
  code: string;
  website: string;
  address: string;
  title: string;
  /** The website that they came from, and what was in the address of `utm_source` and the others. */
  source?: string;
  utm: Partial<Record<string, string>>;
  hasTouch: boolean;
  /** From the link in an email that they clicked. */
  from?: string;
  movers: Movers;
  request: Request;
  devices: Devices;
  /** Whether this person said yes. Without it, Vocator follows everyone. */
  agreed: boolean;
  /** Whether there is room for one more visitor. Only asked for a browser that is new. */
  mayAdd: () => boolean;
}

/**
 * Adds a page to the visit of this browser, and tells whether it did. A browser that is new becomes an
 * anonymous visitor.
 */
export const follow = (
  db: Kysely<Database>,
  { code, website, address, title, source, utm, agreed, mayAdd, from, movers, ...more }: Followed,
) =>
  db.transaction().execute(async (transaction) => {
    const codeHash = hashOf(code);
    // Two pages can open at the same moment, and together they are one new visitor.
    await sql`select pg_advisory_xact_lock(hashtext('website_browsers'), hashtext(${code}))`.execute(
      transaction,
    );
    const known = await findBrowser(transaction, codeHash);
    if (known ? known.withdrawnAt : !mayAdd()) {
      return false;
    }
    const link = from ? await useCode(transaction, from) : undefined;
    const browser = known ?? (await addBrowser(transaction, codeHash, website, link?.contactId));
    // Someone can also open the link of another person. Then the browser stays with who it belongs to.
    const isTheirs = link && (!browser.known || browser.contactId === link.contactId);
    const email = isTheirs && link.sentId ? await nameEmail(transaction, link.sentId) : undefined;
    if (isTheirs && known) {
      await recognize(transaction, known, link.contactId, { website, email }, movers);
    } else if (link && !known) {
      const details = { website, email };
      const { contactId } = link;
      await addEvent(transaction, { contactId, kind: 'visitor.recognized', details });
    }
    const sentId = isTheirs ? link.sentId : null;
    const browserId = browser.id;
    const contactId = isTheirs ? link.contactId : browser.contactId;
    const isNewAnswer = agreed && !browser.agreedAt;
    await transaction
      .updateTable('websiteBrowsers')
      .set({
        lastViewAt: sql`now()`,
        ...(isNewAnswer && { agreedAt: sql<Date>`now()`, agreedOn: website }),
      })
      .where('id', '=', browserId)
      .execute();
    if (isNewAnswer) {
      await addEvent(transaction, { contactId, kind: 'visitor.agreed', details: { website } });
    }
    const visit =
      (await transaction
        .updateTable('websiteVisits')
        .set({ lastViewAt: sql`now()` })
        .where('browserId', '=', browserId)
        .where('contactId', '=', contactId)
        .where('website', '=', website)
        .where('lastViewAt', '>', sql<Date>`now() - ${pause}::int * interval '1 minute'`)
        .returning('id')
        .executeTakeFirst()) ??
      (await addVisit(transaction, { contactId, browserId, website }, more));
    await transaction
      .insertInto('websiteVisitPages')
      .values({ visitId: visit.id, address, title, source, sentId, utm: { ...utm } })
      .execute();
    await contactWasActive(transaction, contactId);
    return true;
  });

async function addVisit(
  db: Kysely<Database>,
  visit: { contactId: string; browserId: string; website: string },
  { devices, request, hasTouch }: Pick<Followed, 'devices' | 'request' | 'hasTouch'>,
) {
  const { contactId, website } = visit;
  const device = await devices.save(db, contactId, request, hasTouch);
  const { id } = await db
    .insertInto('websiteVisits')
    .values({ ...visit, deviceId: device })
    .returning('id')
    .executeTakeFirstOrThrow();
  const details = { website, visit: id, ...(device && { device }) };
  await addEvent(db, { contactId, kind: 'visitor.visited', details });
  return { id };
}

/** Nobody can merge or delete the contact until the page is saved. */
const findBrowser = (db: Kysely<Database>, codeHash: Buffer) =>
  db
    .selectFrom('websiteBrowsers')
    .innerJoin('contacts', 'contacts.id', 'contactId')
    .select(['websiteBrowsers.id', 'contactId', 'known', 'website', 'agreedAt', 'withdrawnAt'])
    .where('codeHash', '=', codeHash)
    .forUpdate('websiteBrowsers')
    .executeTakeFirst();

async function addBrowser(
  db: Kysely<Database>,
  codeHash: Buffer,
  website: string,
  knownId?: string,
) {
  const contactId = knownId ?? (await addAnonymous(db, website));
  const browser = await db
    .insertInto('websiteBrowsers')
    .values({ contactId, codeHash, website })
    .returning(['id', 'contactId', 'agreedAt'])
    .executeTakeFirstOrThrow();
  return { ...browser, known: knownId !== undefined };
}

async function addAnonymous(db: Kysely<Database>, website: string) {
  const { id: contactId } = await db
    .insertInto('contacts')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  await addEvent(db, { contactId, kind: 'contact.added', details: { website } });
  return contactId;
}

async function nameEmail(db: Kysely<Database>, sentId: string) {
  const { emailId, name } = await db
    .selectFrom('sentEmails')
    .select(['emailId', 'name'])
    .where('id', '=', sentId)
    .executeTakeFirstOrThrow();
  return { name, sent: sentId, ...(emailId && { id: emailId }) };
}

/** Someone does not want to be followed any more. What Vocator knew already stays with the contact. */
export const withdraw = (db: Kysely<Database>, code: string, website: string) =>
  db.transaction().execute(async (transaction) => {
    const browser = await transaction
      .updateTable('websiteBrowsers')
      .set({ withdrawnAt: sql<Date>`now()` })
      .where('codeHash', '=', hashOf(code))
      .where('withdrawnAt', 'is', null)
      .returning('contactId')
      .executeTakeFirst();
    if (browser) {
      const { contactId } = browser;
      await addEvent(transaction, { contactId, kind: 'visitor.withdrew', details: { website } });
    }
  });

/** Deletes the visits of a contact, and gives how many there were. The contact stays. */
export async function forgetVisits(db: Kysely<Database>, contactId: string) {
  await db
    .deleteFrom('contactDevices')
    .where('id', 'in', (row) =>
      row
        .selectFrom('websiteVisits')
        .select('deviceId')
        .where('contactId', '=', contactId)
        .where('deviceId', 'is not', null)
        .$castTo<{ deviceId: string }>(),
    )
    .execute();
  await db
    .deleteFrom('contactEvents')
    .where('contactId', '=', contactId)
    .where('kind', '=', 'visitor.visited')
    .execute();
  const { numDeletedRows } = await db
    .deleteFrom('websiteVisits')
    .where('contactId', '=', contactId)
    .executeTakeFirst();
  return Number(numDeletedRows);
}

export interface ShownVisit {
  lastViewAt: Date;
  /** The first ones, in the order that someone opened them. */
  pages: { at: string; address: string; title: string }[];
  /** How many there are of all. */
  count: number;
  source: string | null;
  utm: Partial<Record<string, string>>;
  /** The email with the link that they clicked. */
  email: { id?: string; name: string } | null;
}
/** So many pages of one visit show. */
export const mostShownPages = 50;

/** The visits of these ids that are still there. */
export async function readVisits(db: Kysely<Database>, ids: string[]) {
  if (!ids.length) {
    return new Map<string, ShownVisit>();
  }
  const { rows } = await sql<ShownVisit & { id: string }>`
    select id, last_view_at, pages.*, first.source, coalesce(first.utm, '{}') as utm,
      first.email
    from website_visits,
      lateral (
        select count(*)::int as count,
          jsonb_agg(jsonb_build_object('at', at, 'address', address, 'title', title) order by number)
            filter (where number <= ${mostShownPages}) as pages
        from (
          select *, row_number() over (order by at, id) as number
          from website_visit_pages where visit_id = website_visits.id
        ) numbered
      ) pages
      left join lateral (
        select page.source, utm, case when sent.id is not null
          then jsonb_strip_nulls(jsonb_build_object('id', email_id, 'name', name)) end as email
        from website_visit_pages page left join sent_emails sent on sent.id = page.sent_id
        where visit_id = website_visits.id
          and (page.source is not null or utm <> '{}' or sent.id is not null)
        order by page.at, page.id limit 1
      ) first on true
    where id = any(${ids}::uuid[])`.execute(db);
  return new Map(rows.map(({ id, ...visit }) => [id, visit]));
}

interface Keep {
  /** How many days visits stay. */
  visitDays: number;
  /** After how many days without a visit an anonymous visitor goes. */
  visitorDays: number;
}

/**
 * The command `visit:clean-up`. Only anonymous visitors who came from a website go, and not when they
 * sent a form. It works in parts, so nobody waits long for it.
 */
export async function cleanUpVisits(
  db: Kysely<Database>,
  { visitDays, visitorDays }: Keep,
  signal: AbortSignal,
  log: Pick<Console, 'log'>,
) {
  const before = (days: number) => sql`now() - ${days}::int * interval '1 day'`;
  const steps = {
    'anonymous visitors': sql`
      delete from contacts where id in (
        select id from contacts
        where not known
          and exists (select from website_browsers where contact_id = contacts.id)
          and not exists (
            select from website_browsers
            where contact_id = contacts.id and last_view_at >= ${before(visitorDays)}
          )
          and not exists (select from form_entries where contact_id = contacts.id)
        limit 1000
      ) returning id`,
    visits: sql`
      with gone as (
        delete from website_visits where id in (
          select id from website_visits where last_view_at < ${before(visitDays)} limit 1000
        ) returning id, contact_id
      ), events as (
        delete from contact_events using gone
        where contact_events.contact_id = gone.contact_id and kind = 'visitor.visited'
          and details ->> 'visit' = gone.id::text
      )
      select id from gone`,
    // Also of opens and clicks in emails.
    devices: sql`
      delete from contact_devices where id in (
        select id from contact_devices where at < ${before(visitDays)} limit 1000
      ) returning id`,
    browsers: sql`
      delete from website_browsers where id in (
        select id from website_browsers where last_view_at < ${before(visitDays)} limit 1000
      ) returning id`,
  };
  const deleted: string[] = [];
  for (const [what, step] of Object.entries(steps)) {
    let total = 0;
    let isFull = true;
    while (isFull && !signal.aborted) {
      const { rows } = await step.execute(db);
      total += rows.length;
      isFull = rows.length === 1000;
    }
    if (total) {
      deleted.push(`${total} ${what}`);
    }
  }
  if (signal.aborted) {
    log.log('Stopped. The next time goes on from here.');
  }
  log.log(deleted.length ? `Deleted ${deleted.join(', ')}.` : 'There was nothing to delete.');
}
