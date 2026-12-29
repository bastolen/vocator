import { sql, type Kysely } from 'kysely';

export async function visitEvents(db: Kysely<unknown>) {
  await sql`
    -- What someone did on a website besides opening pages. It goes together with the visit.
    create table website_visit_events (
      id uuid primary key default uuidv7(),
      visit_id uuid not null references website_visits on delete cascade,
      at timestamptz not null default now(),
      kind text not null check (kind in ('bottom', 'link', 'download', 'search', 'event')),
      -- The page where it happened.
      address text not null,
      -- The address of the link or the file, what they searched for, or the name that the website gave.
      name text not null default '',
      -- What the website sent with an event of its own, such as a product.
      details jsonb not null default '{}'
    )`.execute(db);
  await sql`create index on website_visit_events (visit_id)`.execute(db);
}
