import { sql, type Kysely } from 'kysely';

/** The patterns that a theme brings. People insert them, and never change them. */
export async function themePatterns(db: Kysely<unknown>) {
  await sql`
    create table theme_patterns (
      id uuid primary key default uuidv7(),
      theme_id uuid not null references themes on delete cascade,
      -- The name and the category, also in other languages.
      about jsonb not null,
      -- The same as the content of a normal pattern.
      content jsonb not null
    )`.execute(db);
  await sql`create index on theme_patterns (theme_id)`.execute(db);
}
