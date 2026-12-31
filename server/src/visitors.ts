import { createHash, randomBytes } from 'node:crypto';

import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { withCode } from './address-codes.ts';
import { joinAnonymous } from './anonymous-contacts.ts';
import { addEvent, type ContactChanges } from './contact-events.ts';
import type { Movers } from './merge-contacts.ts';

/**
 * Who a visitor of a website is. A form or a link in an email says so, and then the browser belongs to
 * that contact from then on. An anonymous contact becomes a part of it, with the earlier visits.
 */

declare module '@vocator/plugin-kit/server' {
  interface Database {
    visitorCodes: {
      codeHash: Buffer;
      contactId: string;
      sentId: string | null;
      /** The browser that clicked on a link from one website to another. */
      browserId: string | null;
      expiresAt: Date;
    };
  }
}

/** What the code is called in the address of a website. The script takes it out right away. */
export const visitorCode = 'vo';
/** So many minutes a code works. A link between websites opens right away. */
const minutes = 60;
const minutesOfLink = 5;

export const hashOf = (code: string) => createHash('sha256').update(code).digest();

/** Puts a new code behind the address. */
export async function withVisitor(
  db: Kysely<Database>,
  address: string,
  { contactId, sentId }: { contactId: string; sentId: string },
) {
  const code = randomBytes(24).toString('base64url');
  await forgetCodes(db);
  await db
    .insertInto('visitorCodes')
    .values({
      ...{ codeHash: hashOf(code), contactId, sentId },
      expiresAt: sql`now() + ${minutes}::int * interval '1 minute'`,
    })
    .execute();
  return withCode(address, visitorCode, code);
}

/** The script put this code behind a link to another website. Only for a browser that is followed. */
export async function keepLink(db: Kysely<Database>, visitor: string, code: string) {
  await forgetCodes(db);
  await db
    .insertInto('visitorCodes')
    .columns(['codeHash', 'contactId', 'browserId', 'expiresAt'])
    .expression(
      sql`select ${hashOf(code)}, contact_id, id, now() + ${minutesOfLink}::int * interval '1 minute'
        from website_browsers where code_hash = ${hashOf(visitor)} and withdrawn_at is null`,
    )
    .onConflict((row) => row.doNothing())
    .execute();
}

/** Whether who clicked on this link said yes on the website that they came from. The code still works. */
export async function hasAgreed(db: Kysely<Database>, code: string) {
  const found = await db
    .selectFrom('visitorCodes')
    .innerJoin('websiteBrowsers', 'websiteBrowsers.id', 'browserId')
    .select('websiteBrowsers.id')
    .where('visitorCodes.codeHash', '=', hashOf(code))
    .where('expiresAt', '>', sql<Date>`now()`)
    .where('agreedAt', 'is not', null)
    .where('withdrawnAt', 'is', null)
    .executeTakeFirst();
  return Boolean(found);
}

const forgetCodes = (db: Kysely<Database>) =>
  db
    .deleteFrom('visitorCodes')
    .where('expiresAt', '<', sql<Date>`now()`)
    .execute();

/** Who the code is for. It works only once. */
export const useCode = (db: Kysely<Database>, code: string) =>
  db
    .deleteFrom('visitorCodes')
    .where('codeHash', '=', hashOf(code))
    .where('expiresAt', '>', sql<Date>`now()`)
    .returning(['contactId', 'sentId', 'browserId'])
    .executeTakeFirst();

export interface Browser {
  id: string;
  contactId: string;
  /** Whether that is a normal contact, and not an anonymous one. */
  known: boolean;
  /** The website where Vocator saw it first. */
  website: string;
}

/** Nobody can merge or delete the contact until this is done. Nothing for who does not want it any more. */
export const lockBrowser = (db: Kysely<Database>, id: string): Promise<Browser | undefined> =>
  db
    .selectFrom('websiteBrowsers')
    .innerJoin('contacts', 'contacts.id', 'contactId')
    .select(['websiteBrowsers.id', 'contactId', 'known', 'website'])
    .where('websiteBrowsers.id', '=', id)
    .where('withdrawnAt', 'is', null)
    .forUpdate('websiteBrowsers')
    .executeTakeFirst();

/**
 * Gives a browser to the contact who uses it. The earlier visits of an anonymous contact come along.
 * Those of another contact stay there, because then two people share the browser.
 */
export async function recognize(
  db: Kysely<Database>,
  browser: Browser,
  contactId: string,
  how: Pick<ContactChanges, 'form' | 'email' | 'website' | 'from' | 'signedIn' | 'plugin'>,
  movers: Movers,
) {
  const { id, contactId: oldId, known, website } = browser;
  if (oldId === contactId) {
    return;
  }
  let joined: ContactChanges = {};
  if (known) {
    await db.updateTable('websiteBrowsers').set({ contactId }).where('id', '=', id).execute();
  } else {
    joined = await joinAnonymous(db, { oldId, contactId }, movers);
  }
  const details = { website, ...joined, ...how };
  await addEvent(db, { contactId, kind: 'visitor.recognized', details });
}
