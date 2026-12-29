import { sql, type Kysely } from 'kysely';

export async function pageViews(db: Kysely<unknown>) {
  // Only how often, for every day. There is nothing in it about who looked.
  await sql`create table page_views (
    page_id uuid not null references pages on delete cascade,
    day date not null,
    views integer not null,
    primary key (page_id, day)
  )`.execute(db);
}
