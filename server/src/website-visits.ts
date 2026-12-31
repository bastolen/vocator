import type { Request } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';

import type { ContactVisit, Database } from '@vocator/plugin-kit/server';

import { isKept } from './anonymous-contacts.ts';
import { addEvent } from './contact-events.ts';
import { contactWasActive } from './contacts.ts';
import type { Devices } from './devices.ts';
import { liveEmailId } from './emails.ts';
import type { Movers } from './merge-contacts.ts';
import type { Happened, ScoreRules } from './point-rules.ts';
import type { EventKind } from './tracking-place.ts';
import { hashOf, lockBrowser, recognize, useCode } from './visitors.ts';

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
      /** The landing page, when it is one. */
      pageId: string | null;
      address: string;
      title: string;
      /** The website that someone came from, such as `google.com`. */
      source: string | null;
      /** The email with the link that led here. */
      sentId: string | null;
      utm: Generated<Partial<Record<string, string>>>;
    };
    websiteVisitEvents: {
      id: Generated<string>;
      visitId: string;
      at: Generated<Date>;
      kind: EventKind;
      /** The page where it happened. */
      address: string;
      name: Generated<string>;
      details: Generated<Record<string, string>>;
    };
  }
}

/** After so many minutes without anything, the next page or event begins a new visit. */
const pause = 30;

interface Followed {
  /** The number in the cookie. */
  code: string;
  website: string;
  /** The page that they opened. */
  page?: {
    address: string;
    title: string;
    /** The landing page, when it is one. */
    pageId?: string;
    /** The website that they came from, and what was in the address of `utm_source` and the others. */
    source?: string;
    utm: Partial<Record<string, string>>;
  };
  /** A landing page takes over the answer from the website with the link that led there. */
  isLanding: boolean;
  /** What they did on a page. */
  event?: { kind: EventKind; address: string; name: string; details: Record<string, string> };
  hasTouch: boolean;
  /** From the link in an email that they clicked. */
  from?: string;
  movers: Movers;
  scores: ScoreRules;
  request: Request;
  devices: Devices;
  /** Whether this person said yes. Without it, Vocator follows everyone. */
  agreed: boolean;
  /** Whether there is room for one more visitor. Only asked for a browser that is new. */
  mayAdd: () => boolean;
}

/**
 * Adds a page or an event to the visit of this browser, and gives what it added. A browser that is new
 * becomes an anonymous contact.
 */
export const follow = (
  db: Kysely<Database>,
  {
    code,
    website,
    isLanding,
    page,
    event,
    agreed,
    mayAdd,
    from,
    movers,
    scores,
    ...more
  }: Followed,
) =>
  db.transaction().execute(async (transaction): Promise<ContactVisit | undefined> => {
    const codeHash = hashOf(code);
    await lockCode(transaction, code);
    const known = await findBrowser(transaction, codeHash);
    if (known ? known.withdrawnAt : !mayAdd()) {
      return;
    }
    const used = from ? await useCode(transaction, from) : undefined;
    const origin = used?.browserId ? await lockBrowser(transaction, used.browserId) : undefined;
    const isNewThere = Boolean(origin && !origin.known && known?.known);
    if (origin && known && isNewThere) {
      // Someone whom Vocator knows here came from a website where it did not know them yet.
      const how = { website: origin.website, from: website };
      await recognize(transaction, origin, known.contactId, how, movers);
    }
    const link = isNewThere ? undefined : used;
    const browser = known ?? (await addBrowser(transaction, codeHash, website, link?.contactId));
    // Someone can also open the link of another person. Then the browser stays with who it belongs to.
    const isTheirs = link && (!browser.known || browser.contactId === link.contactId);
    const email = isTheirs && link.sentId ? await nameEmail(transaction, link.sentId) : undefined;
    const details = { website, email, from: origin?.website };
    if (isTheirs && known) {
      await recognize(transaction, known, link.contactId, details, movers);
    } else if (link && !known) {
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
      const from = isLanding ? origin?.website : undefined;
      await addEvent(transaction, {
        contactId,
        kind: 'visitor.agreed',
        details: { website, from },
      });
    }
    return addToVisit(transaction, {
      ...{ contactId, browserId, website, sentId, page, event, scores },
      saveDevice: () => more.devices.save(transaction, contactId, more.request, more.hasTouch),
    });
  });

interface Added extends Pick<Followed, 'website' | 'page' | 'event' | 'scores'> {
  contactId: string;
  /** Nothing for a visit in an app, which a plugin adds. */
  browserId?: string;
  /** The email with the link that led here. */
  sentId?: string | null;
  at?: Date;
  plugin?: { id: string; title: string };
  /** Only for a visit that is new. */
  saveDevice?: () => Promise<string | undefined>;
}

/** Everything that adds to a visit goes through here: the script, and plugins. Give it a transaction. */
export async function addToVisit(
  db: Kysely<Database>,
  {
    contactId,
    browserId,
    website,
    page,
    sentId = null,
    event,
    plugin,
    saveDevice,
    scores,
    ...more
  }: Added,
): Promise<ContactVisit> {
  // A clock that is wrong would otherwise keep a visit open.
  const at = more.at && more.at.getTime() < Date.now() ? more.at : new Date();
  const around = (minutes: number) => new Date(at.getTime() + minutes * 60_000);
  const visit =
    (await db
      .updateTable('websiteVisits')
      .set({
        startedAt: sql<Date>`least(started_at, ${at})`,
        lastViewAt: sql<Date>`greatest(last_view_at, ${at})`,
      })
      .where('browserId', browserId ? '=' : 'is', browserId ?? null)
      .where('contactId', '=', contactId)
      .where('website', '=', website)
      .where('startedAt', '<', around(pause))
      .where('lastViewAt', '>', around(-pause))
      .returning('id')
      .executeTakeFirst()) ?? (await addVisit());
  const visitId = visit.id;
  if (page) {
    await db
      .insertInto('websiteVisitPages')
      .values({ ...page, at, visitId, sentId, utm: { ...page.utm } })
      .execute();
  }
  if (event) {
    await db
      .insertInto('websiteVisitEvents')
      .values({ ...event, at, visitId })
      .execute();
  }
  await contactWasActive(db, contactId, at);
  const address = page && [page.address, `${website}${page.address}`];
  const happened: Happened[] = [
    ...(address ? [{ kind: 'visit:page', values: { page: address } }] : []),
    ...(event?.kind === 'event'
      ? [
          {
            kind: 'visit:event',
            values: { name: [event.name], value: Object.values(event.details) },
          },
        ]
      : []),
  ];
  const line = { kind: 'visitor.visited', about: ['visit'], id: visitId };
  await scores.give(
    db,
    contactId,
    happened.map((one) => ({ ...one, at: more.at && at })),
    line,
  );
  return {
    ...{ contactId, website, at },
    ...(page && {
      page: { address: page.address, title: page.title, source: page.source, utm: page.utm },
    }),
    ...(event && { event }),
    ...(plugin && { plugin: plugin.id }),
  };

  async function addVisit() {
    const deviceId = await saveDevice?.();
    const { id } = await db
      .insertInto('websiteVisits')
      .values({ contactId, browserId, website, deviceId, startedAt: at, lastViewAt: at })
      .returning('id')
      .executeTakeFirstOrThrow();
    const details = {
      ...{ website, visit: id, plugin: plugin?.title },
      ...(deviceId && { device: deviceId }),
    };
    // Without a time of its own, it gets the one of the database, as everything just before it did. The
    // clock of the server can be behind, and has no microseconds.
    await addEvent(db, { contactId, kind: 'visitor.visited', at: more.at && at, details });
    return { id };
  }
}

type SignedIn = Pick<Followed, 'code' | 'website' | 'agreed' | 'mayAdd' | 'movers'> & {
  contactId: string;
  /** The name of the plugin that says so. Without it, they signed in on the website. */
  plugin?: string;
};
/** Gives the browser to a contact, because the website or a plugin says who it is. Tells whether it did. */
export const signIn = (
  db: Kysely<Database>,
  { code, website, agreed, mayAdd, movers, contactId, plugin }: SignedIn,
) =>
  db.transaction().execute(async (transaction) => {
    const codeHash = hashOf(code);
    await lockCode(transaction, code);
    const known = await findBrowser(transaction, codeHash);
    if (known ? known.withdrawnAt : !mayAdd()) {
      return false;
    }
    const details = { website, ...(plugin ? { plugin } : { signedIn: true }) };
    if (known) {
      await recognize(transaction, known, contactId, details, movers);
    } else {
      await addBrowser(transaction, codeHash, website, contactId);
      await addEvent(transaction, { contactId, kind: 'visitor.recognized', details });
    }
    if (agreed && !known?.agreedAt) {
      await transaction
        .updateTable('websiteBrowsers')
        .set({ agreedAt: sql<Date>`now()`, agreedOn: website })
        .where('codeHash', '=', codeHash)
        .execute();
      await addEvent(transaction, { contactId, kind: 'visitor.agreed', details: { website } });
    }
    await contactWasActive(transaction, contactId);
    return true;
  });

/** Two messages can come at the same moment, and together they are one new visitor. */
export const lockCode = (db: Kysely<Database>, code: string) =>
  sql`select pg_advisory_xact_lock(hashtext('website_browsers'), hashtext(${code}))`.execute(db);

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

export interface VisitEvent {
  at: string;
  kind: EventKind;
  /** The address of the link or the file, what they searched for, or the name that the website gave. */
  name: string;
  details: Record<string, string>;
}
export interface ShownVisit {
  lastViewAt: Date;
  /** The first ones, in the order that someone opened them. */
  pages: { at: string; address: string; title: string }[];
  /** How many there are of all. */
  count: number;
  /** What they did there, also the first ones. */
  events: VisitEvent[];
  eventCount: number;
  source: string | null;
  utm: Partial<Record<string, string>>;
  /** The email with the link that they clicked. */
  email: { id?: string; name: string } | null;
}
/** So many pages of one visit show, and so many events. */
export const mostShownPages = 50;

/** The visits of these ids that are still there. */
export async function readVisits(db: Kysely<Database>, ids: string[]) {
  if (!ids.length) {
    return new Map<string, ShownVisit>();
  }
  const { rows } = await sql<ShownVisit & { id: string }>`
    select id, last_view_at, pages.*, events.*, first.source, coalesce(first.utm, '{}') as utm,
      first.email
    from website_visits,
      lateral (
        select count(*)::int as count,
          coalesce(
            jsonb_agg(jsonb_build_object('at', at, 'address', address, 'title', title) order by number)
              filter (where number <= ${mostShownPages}),
            '[]'
          ) as pages
        from (
          select *, row_number() over (order by at, id) as number
          from website_visit_pages where visit_id = website_visits.id
        ) numbered
      ) pages,
      lateral (
        select count(*)::int as event_count,
          coalesce(
            jsonb_agg(
              jsonb_build_object('at', at, 'kind', kind, 'name', name, 'details', details)
              order by number
            ) filter (where number <= ${mostShownPages}),
            '[]'
          ) as events
        from (
          select *, row_number() over (order by at, id) as number
          from website_visit_events where visit_id = website_visits.id
        ) numbered
      ) events
      left join lateral (
        select page.source, utm, case when sent.id is not null
          then jsonb_strip_nulls(jsonb_build_object('id', ${liveEmailId('sent.email_id')}, 'name', name)) end as email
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
  /** After how many days without a visit an anonymous contact goes. */
  visitorDays: number;
}

/**
 * The command `visit:clean-up`. Only anonymous contacts who came from a website go, and not when they
 * sent a form or a colleague wrote a note or chose an owner. It works in parts, so nobody waits long for it.
 */
export async function cleanUpVisits(
  db: Kysely<Database>,
  { visitDays, visitorDays }: Keep,
  signal: AbortSignal,
  log: Pick<Console, 'log'>,
) {
  const before = (days: number) => sql`now() - ${days}::int * interval '1 day'`;
  const steps = {
    'anonymous contacts': sql`
      delete from contacts where id in (
        select id from contacts
        where not known and not ${isKept}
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
