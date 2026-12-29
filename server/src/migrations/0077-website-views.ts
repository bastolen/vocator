import { sql, type Kysely } from 'kysely';

export async function websiteViews(db: Kysely<unknown>) {
  await sql`
    -- The pages of websites with the tracking script. Landing pages count in page_views.
    create table website_pages (
      id uuid primary key default uuidv7(),
      -- Such as shop.example.com, without www.
      website text not null,
      -- What comes behind the domain, without the question mark and what follows it.
      address text not null,
      title text not null,
      last_view_at timestamptz not null default now(),
      unique (website, address)
    )`.execute(db);
  // Only how often, for every day. There is nothing in it about who looked.
  await sql`
    create table website_page_views (
      page_id uuid not null references website_pages on delete cascade,
      day date not null,
      views integer not null,
      primary key (page_id, day)
    )`.execute(db);
}
