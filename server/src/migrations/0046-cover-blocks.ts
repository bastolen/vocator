import { sql, type Kysely } from 'kysely';

import { openCovers } from '../email-blocks/old-cover.ts';

/**
 * Everything that has blocks of an email or a page in it. A published version of an email never
 * changes. Its old covers get blocks when someone puts it back, see emails.ts.
 */
const places = {
  emails: ['draft'],
  email_templates: ['content'],
  patterns: ['draft', 'published'],
  theme_patterns: ['content'],
  pages: ['draft', 'published'],
};

/** A cover had one heading, one text and one button. Now it has blocks, and they look the same. */
export async function coverBlocks(db: Kysely<unknown>) {
  for (const [table, columns] of Object.entries(places)) {
    for (const column of columns) {
      const [from, content] = [sql.table(table), sql.ref(column)];
      // The place of a row, because not every table has an id. Nothing else changes them now.
      const { rows } = await sql<{ place: string; content: unknown }>`
        select ctid::text as place, ${content} as content from ${from}
        where jsonb_path_exists(${content}, '$.**.type ? (@ == "cover")')`.execute(db);
      for (const { place, content: old } of rows) {
        await sql`
          update ${from} set ${content} = ${JSON.stringify(openCovers(old))}::jsonb
          where ctid = ${place}::tid`.execute(db);
      }
    }
  }
}
