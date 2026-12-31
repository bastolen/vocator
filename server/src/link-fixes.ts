import { sql, type Generated, type Kysely, type RawBuilder, type Selectable } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { matchPlaces, placesIn } from './link-places.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Links in finished HTML that someone gave another address. A click looks here first. */
    emailLinkFixes: {
      emailId: string;
      htmlId: string;
      number: number;
      /** The address in the email, with the merge tags still in it. */
      link: string;
      address: string;
      userId: string | null;
      /** Who did it, or the name of the plugin. */
      name: string;
      at: Generated<Date>;
      /** Whether the draft still had the old address after it. */
      inDraft: Generated<boolean>;
    };
  }
}

type Fix = Selectable<Database['emailLinkFixes']>;

/**
 * Keeps links fixed in new finished HTML of a version, where the same place still has the old address.
 * That is so after a change in a synced pattern, and when the draft kept the old address.
 */
export async function carryFixes(
  transaction: Kysely<Database>,
  { versionId, htmlId, same }: { versionId: string; htmlId: string; same?: Set<number> },
) {
  const { emailId } = await transaction
    .selectFrom('emailVersions')
    .select('emailId')
    .where('id', '=', versionId)
    .executeTakeFirstOrThrow();
  const all = await transaction
    .selectFrom('emailLinkFixes')
    .selectAll()
    .where('emailId', '=', emailId)
    .execute();
  if (!all.length) {
    return;
  }
  const others = await transaction
    .selectFrom('emailVersionHtml')
    .innerJoin('emailVersions', 'emailVersions.id', 'versionId')
    .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
    .select(['versionId', 'htmlId', 'html', 'plain'])
    .where('emailId', '=', emailId)
    .where('htmlId', '!=', htmlId)
    .orderBy('emailVersionHtml.id', 'desc')
    .execute();
  const [newest] = others;
  const again = others.find((other) => other.versionId === versionId);
  if (!same) {
    // The draft of the email or of the pattern had the new address, so someone wrote the old one there again.
    await transaction
      .deleteFrom('emailLinkFixes')
      .where((is) => is.and({ emailId, htmlId, inDraft: false }))
      .execute();
  }
  const now = await transaction
    .selectFrom('emailHtml')
    .select(['html', 'plain'])
    .where('id', '=', htmlId)
    .executeTakeFirstOrThrow();
  const places = placesIn(now);
  const kept = new Map<number, Fix>();
  for (const old of same ? [again ?? newest] : others) {
    const fixes = all.filter(
      (fix) => fix.htmlId === old?.htmlId && (same || old === again || fix.inDraft),
    );
    if (!old || !fixes.length) {
      continue;
    }
    const pairs = same ? undefined : matchPlaces(placesIn(old), places);
    for (const fix of fixes) {
      const number = pairs ? pairs.get(fix.number) : same?.has(fix.number) ? fix.number : undefined;
      if (number !== undefined && !kept.has(number)) {
        kept.set(number, fix);
      }
    }
  }
  if (kept.size) {
    await transaction
      .insertInto('emailLinkFixes')
      .values([...kept].map(([number, fix]) => ({ ...fix, htmlId, number })))
      .onConflict((row) => row.doNothing())
      .execute();
  }
}

/** Puts an old version back in the draft, with the addresses that were fixed in it. */
export const fixesInDraft = (transaction: Kysely<Database>, versionId: string) =>
  sql`
    update email_link_fixes set in_draft = true
    from email_versions version join email_version_html made on made.version_id = version.id
    where version.id = ${versionId} and email_link_fixes.email_id = version.email_id
      and email_link_fixes.html_id = made.html_id`.execute(transaction);

/**
 * Whether a link that someone clicked passes a test, by any address that it has or had. `click` is the
 * row in `email_clicks`, and `sent` the one in `sent_emails`.
 */
export function anyAddress(
  { click, sent }: { click: string; sent: string },
  test: (address: RawBuilder<unknown>) => RawBuilder<unknown>,
) {
  const [clicked, email] = [sql.raw(click), sql.raw(sent)];
  return sql<boolean>`exists (
    select from (
      select coalesce((
        select address from email_link_fixes here
        where here.email_id = ${email}.email_id and here.html_id = ${email}.html_id
          and here.number = ${clicked}.number
      ), ${clicked}.link) as address
    ) now, lateral (
      select ${clicked}.link as address
      union all select ${clicked}.opened
      union all select now.address
      union all select other.link from email_link_fixes other
        where other.email_id = ${email}.email_id and other.address = now.address
    ) had
    where ${test(sql`had.address`)})`;
}

/** Each address that links in an email had before, with the one that they have now. */
export async function formerLinks(db: Kysely<Database>, emailId: string) {
  const fixes = await db
    .selectFrom('emailLinkFixes')
    .select(['link', 'address'])
    .where('emailId', '=', emailId)
    .orderBy('at')
    .execute();
  return Object.fromEntries(fixes.map(({ link, address }) => [link, address]));
}
