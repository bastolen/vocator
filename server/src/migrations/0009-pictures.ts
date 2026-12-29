import { sql, type Kysely } from 'kysely';

export async function pictures(db: Kysely<unknown>) {
  await sql`
    create table pictures (
      -- Not in the order of time like the others, because this is in a public address.
      id uuid primary key default gen_random_uuid(),
      -- For the people who work with it. Readers never see it.
      name text not null,
      -- What an email starts with when someone puts the picture in it.
      alt text not null default '',
      type text not null,
      width integer not null,
      height integer not null,
      size integer not null,
      data bytea not null,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now()
    )`.execute(db);
  // A picture is compressed already, so PostgreSQL does not have to try.
  await sql`alter table pictures alter column data set storage external`.execute(db);
  await sql`create index on pictures (created_at, id)`.execute(db);
  await sql`create index on pictures (created_by)`.execute(db);

  // Browsers and inboxes keep a picture for a year, so there can never be another one at its address.
  await sql`
    create function keep_picture() returns trigger language plpgsql as $$
    begin
      raise exception 'A picture never changes. Add another one.';
    end $$`.execute(db);
  await sql`
    create trigger keep_picture before update of id, type, width, height, size, data on pictures
    for each row execute function keep_picture()`.execute(db);

  // Which pictures a published version needs. PostgreSQL refuses to delete those.
  await sql`
    create table email_version_pictures (
      version_id uuid not null references email_versions on delete cascade,
      picture_id uuid not null references pictures on delete restrict,
      primary key (version_id, picture_id)
    )`.execute(db);
  await sql`create index on email_version_pictures (picture_id)`.execute(db);
}
