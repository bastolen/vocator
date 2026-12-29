import { sql, type Kysely } from 'kysely';

import { withSources } from '../old-fields.ts';
import { sure } from '../sure.ts';

/**
 * A merge tag starts with its source: `{{firstName}}` becomes `{{contact:first_name}}`. Published
 * versions of emails stay as they are, see `old-fields.ts`.
 */
export async function mergeSources(db: Kysely<unknown>) {
  await convert(db, 'emails', ['draft']);
  await convert(db, 'email_templates', ['content']);
  await convert(db, 'theme_patterns', ['content']);
  await convert(db, 'patterns', ['draft', 'published']);
}

async function convert(db: Kysely<unknown>, table: string, columns: string[]) {
  const { rows } = await sql<{ id: string }>`select id from ${sql.table(table)}`.execute(db);
  // One at a time, because the HTML of all emails together can be large.
  for (const { id } of rows) {
    for (const column of columns) {
      // As text, so nothing changes the names of the keys inside.
      const { rows } = await sql<{ json: string | null }>`
        select ${sql.ref(column)}::text as json from ${sql.table(table)}
        where id = ${id}`.execute(db);
      const { json } = sure(rows[0]);
      const before = json && JSON.stringify(JSON.parse(json));
      const after = before && JSON.stringify(withSources(JSON.parse(before)));
      if (!after || after === before) {
        continue;
      }
      await sql`
        update ${sql.table(table)} set ${sql.ref(column)} = ${after}::jsonb where id = ${id}`.execute(
        db,
      );
    }
  }
}
