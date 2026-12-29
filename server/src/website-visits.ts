import { createHash } from 'node:crypto';

import { sql, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { addEvent } from './contact-events.ts';
import { contactWasActive } from './contacts.ts';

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
    };
  }
}

/** After so many minutes without a page, the next one begins a new visit. */
const pause = 30;

/** The number is long and random, so nobody can find it back from this. */
export const hashOf = (code: string) => createHash('sha256').update(code).digest();

interface Followed {
  /** The number in the cookie. */
  code: string;
  website: string;
  address: string;
  title: string;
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
  { code, website, address, title, agreed, mayAdd }: Followed,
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
    const browser = known ?? (await addBrowser(transaction, codeHash, website));
    const { id: browserId, contactId } = browser;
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
      (await transaction
        .insertInto('websiteVisits')
        .values({ contactId, browserId, website })
        .returning('id')
        .executeTakeFirstOrThrow());
    await transaction
      .insertInto('websiteVisitPages')
      .values({ visitId: visit.id, address, title })
      .execute();
    await contactWasActive(transaction, contactId);
    return true;
  });

/** Nobody can merge or delete the contact until the page is saved. */
const findBrowser = (db: Kysely<Database>, codeHash: Buffer) =>
  db
    .selectFrom('websiteBrowsers')
    .select(['id', 'contactId', 'agreedAt', 'withdrawnAt'])
    .where('codeHash', '=', codeHash)
    .forUpdate()
    .executeTakeFirst();

async function addBrowser(db: Kysely<Database>, codeHash: Buffer, website: string) {
  const { id: contactId } = await db
    .insertInto('contacts')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  await addEvent(db, { contactId, kind: 'contact.added', details: { website } });
  return db
    .insertInto('websiteBrowsers')
    .values({ contactId, codeHash, website })
    .returning(['id', 'contactId', 'agreedAt'])
    .executeTakeFirstOrThrow();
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
      delete from website_visits where id in (
        select id from website_visits where last_view_at < ${before(visitDays)} limit 1000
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
