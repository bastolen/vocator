import { sql, type Kysely } from 'kysely';

export async function website(db: Kysely<unknown>) {
  // The page on the bare domain. There can be only one.
  await sql`alter table pages add column is_home boolean not null default false`.execute(db);
  await sql`create unique index on pages (is_home) where is_home`.execute(db);
}
