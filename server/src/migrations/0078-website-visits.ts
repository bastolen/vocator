import { sql, type Kysely } from 'kysely';

export async function websiteVisits(db: Kysely<unknown>) {
  await sql`
    -- The browsers that Vocator follows, usually after someone agreed. A contact can have more of them.
    create table website_browsers (
      id uuid primary key default uuidv7(),
      contact_id uuid not null references contacts on delete cascade,
      -- A hash of the number in the cookie.
      code_hash bytea not null unique,
      -- Where Vocator saw this browser first.
      website text not null,
      agreed_at timestamptz,
      agreed_on text,
      -- From then on the number does not work any more, also for a page that was still on its way.
      withdrawn_at timestamptz,
      created_at timestamptz not null default now(),
      last_view_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on website_browsers (contact_id)`.execute(db);
  await sql`create index on website_browsers (last_view_at)`.execute(db);
  await sql`
    -- The pages that someone opened after each other, without half an hour in between.
    create table website_visits (
      id uuid primary key default uuidv7(),
      contact_id uuid not null references contacts on delete cascade,
      browser_id uuid references website_browsers on delete set null,
      website text not null,
      started_at timestamptz not null default now(),
      last_view_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on website_visits (contact_id, started_at)`.execute(db);
  await sql`create index on website_visits (browser_id, website, last_view_at)`.execute(db);
  await sql`create index on website_visits (last_view_at)`.execute(db);
  await sql`
    create table website_visit_pages (
      id uuid primary key default uuidv7(),
      visit_id uuid not null references website_visits on delete cascade,
      at timestamptz not null default now(),
      address text not null,
      title text not null
    )`.execute(db);
  await sql`create index on website_visit_pages (visit_id)`.execute(db);
}
