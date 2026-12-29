import { sql, type Kysely } from 'kysely';

/** What people call a few patterns that belong together. Empty for those without one. */
export async function patternCategories(db: Kysely<unknown>) {
  await sql`alter table patterns add column category text not null default ''`.execute(db);
}
