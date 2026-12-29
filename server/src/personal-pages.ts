import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { Person } from './email-content.ts';
import { addressOf, fieldsIn, linksIn, type Pieces, type WebLink } from './email-render.ts';
import type { Finished } from './finished-html.ts';
import { readPageKnown } from './merge-sources.ts';
import { readPerson } from './merge-values.ts';
import { addressProblem } from './page-content.ts';
import type { PluginBlocks } from './plugin-blocks.ts';
import { sure } from './sure.ts';

/**
 * Landing pages with merge tags. Someone who opens one from an email sees their own details, and
 * everyone else the words for an empty field. The link in the email has a code behind it, made for
 * that one email. Whoever has that link sees the same, so a page never shows a sensitive field.
 */

interface Tools {
  plugins: PluginBlocks;
  timeZone: () => Promise<string>;
}

/** What the code is called in the address of a page. */
export const codeName = 'for';
/** After so many days, a link opens the page as it is for everyone. */
const keepCodes = 90;
/** A visitor does not wait longer than this for a plugin, in milliseconds. */
const patience = 2000;

export const isCode = (text: unknown): text is string =>
  typeof text === 'string' && /^[\w-]{32}$/.test(text);

/** The merge tags in a finished page. What is about the page itself is not one of them. */
export const personalIn = (html: Pieces) => [
  ...new Set(fieldsIn(html).filter((id) => !id.startsWith('page:'))),
];

/** Puts the code behind the address, before what comes after a `#`. */
export function withCode(address: string, code: string) {
  const [, page, place = ''] = sure(address.match(/^([^#]*)(#.*)?$/s));
  return `${page}${sure(page).includes('?') ? '&' : '?'}${codeName}=${code}${place}`;
}

/** The address of a landing page behind the domain, empty for the home page. */
function pageIn(link: string, publicUrl: string) {
  if (!URL.canParse(link)) {
    return;
  }
  const { origin, pathname } = new URL(link);
  if (origin !== new URL(publicUrl).origin) {
    return;
  }
  const address = pathname.replace(/^\/|\/+$/g, '').toLowerCase();
  return address && addressProblem(address) ? undefined : address;
}

/** Finds the links that go to a published page with merge tags, also with its old address. */
async function findPersonal(db: Kysely<Database>, publicUrl: string, links: string[]) {
  const pages = new Map(
    links.flatMap((link) => {
      const address = pageIn(link, publicUrl);
      return address === undefined ? [] : [[link, address] as const];
    }),
  );
  if (!pages.size) {
    return new Set<string>();
  }
  const wanted = [...new Set(pages.values())];
  const rows = await db
    .selectFrom('pages')
    .leftJoin('pageAddresses', 'pageAddresses.pageId', 'pages.id')
    .select(['pages.address', 'pageAddresses.address as old', 'isHome'])
    .where((is) =>
      is.or([
        is('pages.address', 'in', wanted),
        is('pageAddresses.address', 'in', wanted),
        ...(wanted.includes('') ? [is('isHome', '=', true)] : []),
      ]),
    )
    .where(sql<boolean>`jsonb_path_exists(made, '$.html.**.field ? (!(@ starts with "page:"))')`)
    .execute();
  const personal = new Set(
    rows.flatMap(({ address, old, isHome }) => [
      address,
      ...(old ? [old] : []),
      ...(isHome ? [''] : []),
    ]),
  );
  return new Set([...pages].flatMap(([link, address]) => (personal.has(address) ? [link] : [])));
}

/** Gives the address of one link the code, when it goes to a page with merge tags. */
export async function toPersonalPage(
  db: Kysely<Database>,
  publicUrl: string,
  address: string,
  code: string | null,
) {
  if (!code) {
    return address;
  }
  return (await findPersonal(db, publicUrl, [address])).has(address)
    ? withCode(address, code)
    : address;
}

/** The same for all links in an email that do not go through Vocator. */
export async function linksToPages(
  db: Kysely<Database>,
  publicUrl: string,
  { html, plain }: Finished,
  { person, code }: { person: Person; code: string | null },
) {
  const links = linksIn({ html, plain }).map((link) => addressOf(link, person));
  const personal = code ? await findPersonal(db, publicUrl, links) : new Set<string>();
  return (link: WebLink) => {
    const address = addressOf(link, person);
    return code && personal.has(address) ? withCode(address, code) : address;
  };
}

/**
 * What a page fills in for who has this code: nothing for one that is unknown or too old. It looks at
 * the fields again on every visit, so one that became sensitive is gone right away.
 */
export async function readVisitor(
  db: Kysely<Database>,
  code: unknown,
  html: Pieces,
  tools: Tools,
): Promise<Person> {
  const used = personalIn(html);
  if (!used.length || !isCode(code)) {
    return {};
  }
  const sent = await db
    .selectFrom('sentEmails')
    .select('contactId')
    .where('pageCode', '=', code)
    .where('startedAt', '>', sql<Date>`now() - ${keepCodes} * interval '1 day'`)
    .executeTakeFirst();
  return sent ? readForPage(db, sent.contactId, used, tools) : {};
}

/** The details of a contact that a page may show. */
export async function readForPage(
  db: Kysely<Database>,
  contactId: string,
  used: string[],
  { plugins, timeZone }: Tools,
) {
  const { ids } = await readPageKnown(db, plugins.sources);
  return readPerson(
    db,
    contactId,
    used.filter((id) => ids.has(id)),
    { values: plugins.values, timeZone, patience },
  );
}
