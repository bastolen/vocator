import { sql, type Kysely } from 'kysely';

export async function pages(db: Kysely<unknown>) {
  await sql`
    create table pages (
      id uuid primary key default uuidv7(),
      name text not null,
      -- What comes behind the domain, without the first slash.
      address text not null unique,
      -- What people work on, see page-content.ts.
      draft jsonb not null,
      revision text not null,
      -- What visitors get, and the revision that it came from.
      published jsonb,
      published_revision text,
      published_at timestamptz,
      -- The HTML of that, so a visit only has to look it up.
      made jsonb,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      changed_by uuid references users on delete set null,
      changed_at timestamptz not null default now(),
      check ((published is null) = (published_revision is null)),
      check ((published is null) = (published_at is null)),
      check ((published is null) = (made is null))
    )`.execute(db);
  await sql`create index on pages (created_by)`.execute(db);
  await sql`create index on pages (changed_by)`.execute(db);

  // Where a page was before. The address goes on to the page, until another page takes it.
  await sql`
    create table page_addresses (
      address text primary key,
      page_id uuid not null references pages on delete cascade
    )`.execute(db);
  await sql`create index on page_addresses (page_id)`.execute(db);

  // Which pictures a published page needs. PostgreSQL refuses to delete those.
  await sql`
    create table page_pictures (
      page_id uuid not null references pages on delete cascade,
      picture_id uuid not null references pictures on delete restrict,
      primary key (page_id, picture_id)
    )`.execute(db);
  await sql`create index on page_pictures (picture_id)`.execute(db);
}
