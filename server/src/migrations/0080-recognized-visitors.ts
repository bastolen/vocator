import { sql, type Kysely } from 'kysely';

export async function recognizedVisitors(db: Kysely<unknown>) {
  await sql`
    -- A link in an email has a code behind it, which says once who clicked on it.
    create table visitor_codes (
      -- Of the code, so nobody can use what is in here.
      code_hash bytea primary key,
      contact_id uuid not null references contacts on delete cascade,
      sent_id uuid references sent_emails on delete cascade,
      expires_at timestamptz not null
    )`.execute(db);
  await sql`create index on visitor_codes (contact_id)`.execute(db);
  await sql`create index on visitor_codes (sent_id)`.execute(db);
  await sql`create index on visitor_codes (expires_at)`.execute(db);
  // The email with the link that led to this page.
  await sql`
    alter table website_visit_pages
      add column sent_id uuid references sent_emails on delete set null`.execute(db);
  await sql`
    create index on website_visit_pages (sent_id) where sent_id is not null`.execute(db);
  // The browser that sent the form, when Vocator follows it.
  await sql`
    alter table form_entries
      add column browser_id uuid references website_browsers on delete set null`.execute(db);
  await sql`create index on form_entries (browser_id) where browser_id is not null`.execute(db);
}
