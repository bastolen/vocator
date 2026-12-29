import { sql, type Kysely } from 'kysely';

export async function landingPageVisitors(db: Kysely<unknown>) {
  await sql`
    -- Which landing page it was, because its address can change.
    alter table website_visit_pages
      add column page_id uuid references pages on delete set null`.execute(db);
  await sql`
    create index on website_visit_pages (page_id, at) where page_id is not null`.execute(db);
}
