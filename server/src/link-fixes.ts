import { sql, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { matchPlaces, placesIn } from './link-places.ts';
import { sure } from './sure.ts';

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
    };
  }
}

/**
 * Keeps links fixed in new finished HTML of a version, where the same place still has the old address.
 * It looks at what the version had before, or else at the version before it.
 */
export async function carryFixes(transaction: Kysely<Database>, versionId: string, htmlId: string) {
  const before = await transaction
    .selectFrom('emailVersionHtml')
    .innerJoin('emailVersions', 'emailVersions.id', 'versionId')
    .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
    .select(['emailId', 'htmlId', 'html', 'plain'])
    .where('emailId', '=', (row) =>
      row.selectFrom('emailVersions').select('emailId').where('id', '=', versionId),
    )
    .where('htmlId', '!=', htmlId)
    .where(
      sql<boolean>`exists (
        select from email_link_fixes fix
        where fix.email_id = email_versions.email_id
      )`,
    )
    .orderBy(sql`version_id = ${versionId}`, 'desc')
    .orderBy('emailVersionHtml.id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!before) {
    return;
  }
  const { emailId } = before;
  const fixes = await transaction
    .selectFrom('emailLinkFixes')
    .selectAll()
    .where('emailId', '=', emailId)
    .where('htmlId', '=', before.htmlId)
    .execute();
  if (!fixes.length) {
    return;
  }
  const now = await transaction
    .selectFrom('emailHtml')
    .select(['html', 'plain'])
    .where('id', '=', htmlId)
    .executeTakeFirstOrThrow();
  const pairs = matchPlaces(placesIn(before), placesIn(now));
  const kept = fixes.filter(({ number }) => pairs.has(number));
  if (kept.length) {
    await transaction
      .insertInto('emailLinkFixes')
      .values(kept.map((fix) => ({ ...fix, htmlId, number: sure(pairs.get(fix.number)) })))
      .onConflict((row) => row.doNothing())
      .execute();
  }
}
