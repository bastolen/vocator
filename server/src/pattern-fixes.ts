import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import type { PatternContent } from './email-content.ts';
import { ownLook } from './email-style.ts';
import { newRevision } from './emails.ts';
import { fail } from './errors.ts';
import { changeLinks } from './link-content.ts';
import { renewPages } from './pages.ts';
import { findUses, isEmail, isPage, renewEmails } from './patterns.ts';
import { notAllowed } from './permissions.ts';
import type { Maker } from './plugin-blocks.ts';
import { checkAddress, findLink, saveFixes, tagsFor, type By, type Place } from './sent-links.ts';
import { startContent } from './themes.ts';

/** What someone sees before a link in a synced pattern changes. */
export interface PatternToFix {
  id: string;
  name: string;
  /** Whether its draft has other changes, and this link. Someone chooses if it changes there too. */
  draft: boolean;
  /** The other emails and the landing pages that change with it. */
  emails: { id: string; name: string }[];
  pages: { id: string; name: string }[];
  /** Whether it is on a landing page that visitors see, which takes a permission of its own. */
  isLive: boolean;
}

interface PatternLink {
  id: string;
  /** Where the link goes now. */
  now: string;
  /** The keys of the places in the pattern. Without it, these are all of them. */
  keys?: Set<string>;
}

interface Affected {
  id: string;
  name: string;
  /** Someone can restore it, so it changes too, but nobody sees it. */
  inBin: boolean;
  html: Awaited<ReturnType<typeof findLink>>['html'];
  places: Place[];
}

/** The emails where this link came from the pattern, in any version that people got or can get. */
async function findEmails(
  db: Kysely<Database>,
  { id, now, keys }: PatternLink,
  maker: Maker,
): Promise<Affected[]> {
  const uses = JSON.stringify([{ type: 'pattern', pattern: id }]);
  const { rows } = await sql<Pick<Affected, 'id' | 'name' | 'inBin'>>`
    select id, name, deleted_at is not null as in_bin from emails where exists (
      select from email_versions where email_id = emails.id
        and content->'mjml' is null and content->'blocks' @> ${uses}::jsonb
    ) order by lower(name), id`.execute(db);
  const found: Affected[] = [];
  for (const email of rows) {
    const { html, places, inPattern } = await findLink(db, email.id, now, maker);
    const own = places.filter((place) => {
      const pattern = inPattern.get(place);
      return pattern?.id === id && (!keys || keys.has(pattern.key));
    });
    if (own.length) {
      found.push({ ...email, html, places: own });
    }
  }
  return found;
}

const findPattern = (db: Kysely<Database>, id: string) =>
  db
    .selectFrom('patterns')
    .select(['name', 'draft', 'revision', 'published', 'publishedRevision'])
    .where('id', '=', id)
    .where('deletedAt', 'is', null);

/** Changes the link in what the pattern has. Gives nothing when it is not in there. */
async function changePattern(
  db: Kysely<Database>,
  pattern: PatternContent,
  { now, keys, address }: Omit<PatternLink, 'id'> & { address: string },
  maker: Maker,
) {
  const { content: start } = await startContent(db);
  const { content, changed } = await changeLinks(
    db,
    { ...start, blocks: pattern.blocks },
    {
      ...{ address, maker, theme: { theme: ownLook, css: '' } },
      find: (places) =>
        new Set(
          places
            .filter(({ link, key }) => link === now && (!keys || keys.has(key)))
            .map(({ number }) => number),
        ),
    },
  );
  return changed.size ? { ...pattern, blocks: content.blocks } : undefined;
}

/** Only to find out whether the link is there. */
const anyOther = 'https://link.invalid/other';

export async function readPattern(
  db: Kysely<Database>,
  link: PatternLink & { emailId: string },
  maker: Maker,
): Promise<PatternToFix | undefined> {
  const pattern = await findPattern(db, link.id).executeTakeFirst();
  if (!pattern?.published) {
    return;
  }
  const { name, draft, published, revision, publishedRevision } = pattern;
  const change = { ...link, address: anyOther };
  const isThere = await changePattern(db, published, change, maker);
  const uses = isThere ? await findUses(db, link.id) : [];
  const emails = new Map(
    [
      ...uses.filter(isEmail),
      ...(await findEmails(db, link, maker)).filter(({ inBin }) => !inBin),
    ].map(({ id, name }) => [id, name]),
  );
  emails.delete(link.emailId);
  const pages = new Map(uses.filter(isPage).map(({ id, name }) => [id, name]));
  const list = (names: Map<string, string>) => [...names].map(([id, name]) => ({ id, name }));
  return {
    ...{ id: link.id, name },
    draft: revision !== publishedRevision && Boolean(await changePattern(db, draft, change, maker)),
    ...{ emails: list(emails), pages: list(pages) },
    isLive: uses.some(({ kind }) => kind === 'live-page'),
  };
}

/**
 * Gives a link in a synced pattern another address: in the pattern, in every email and landing page
 * with it, and in what was sent already. Other changes in the draft of the pattern stay there.
 */
export async function fixPattern(
  transaction: Kysely<Database>,
  link: PatternLink,
  {
    address,
    draft,
    by,
    mayPages,
    maker,
  }: { address: string; draft: boolean; by: By; mayPages: boolean; maker: Maker },
) {
  const { id } = link;
  const pattern = await findPattern(transaction, id).forUpdate().executeTakeFirst();
  if (!pattern?.published) {
    throw fail(409, 'This link is another one by now.', 'link-changed');
  }
  const change = { ...link, address };
  const published = await changePattern(transaction, pattern.published, change, maker);
  const isSame = pattern.revision === pattern.publishedRevision;
  const next = isSame
    ? published
    : draft
      ? await changePattern(transaction, pattern.draft, change, maker)
      : undefined;
  if (published && !mayPages) {
    const uses = await findUses(transaction, id);
    if (uses.some(({ kind }) => kind === 'live-page')) {
      throw notAllowed();
    }
  }
  for (const { id: emailId, html, places } of await findEmails(transaction, link, maker)) {
    checkAddress(address, places, tagsFor(html, places));
    // A draft of the pattern that keeps the old address opens the new one too once it is published.
    await saveFixes(transaction, places, { id: emailId, address, by, inDraft: !next });
  }
  const revision = newRevision();
  if (next) {
    await transaction
      .updateTable('patterns')
      .set({ draft: next, revision, changedAt: sql`now()` })
      .set({ ...(by.userId && { changedBy: by.userId }) })
      .where('id', '=', id)
      .execute();
  }
  if (!published) {
    return pattern.name;
  }
  await transaction
    .updateTable('patterns')
    .set({ published, publishedRevision: isSame ? revision : newRevision() })
    .where('id', '=', id)
    .execute();
  const emails = await renewEmails(transaction, id, maker);
  const pages = await renewPages(transaction, id, maker.plugins);
  await record(transaction, {
    ...{ kind: 'pattern.link-fixed', userId: by.userId, subject: { id, name: pattern.name } },
    details: { link: [link.now, address], ...(emails && { emails }), ...(pages && { pages }) },
    address: by.ip,
  });
  return pattern.name;
}
