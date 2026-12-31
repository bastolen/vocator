import { sql, type Kysely } from 'kysely';

/** The pictures become a library of files, each with an address that another file can get later. */
export async function library(db: Kysely<unknown>) {
  await sql`drop trigger keep_picture on pictures`.execute(db);
  await sql`drop function keep_picture()`.execute(db);
  await sql`alter table pictures rename to media_files`.execute(db);
  await sql`
    alter table media_files
      -- A PDF has no size in pixels.
      alter column width drop not null,
      alter column height drop not null,
      -- What comes after /media/. In the bin, that is trashed/ with a name.
      add address text,
      -- Where the file is on the disk, which never changes.
      add stored text,
      -- Whether it has a random address, so nobody can guess it.
      add hidden boolean not null default false,
      add deleted_at timestamptz,
      -- The address to go back to from the bin.
      add old_address text`.execute(db);
  // What people got in emails shows these at their random address, so that stays.
  await sql`
    update media_files set address = id || '.' || type, stored = 'pictures/' || id || '.' || type`.execute(
    db,
  );
  await sql`
    alter table media_files
      alter column address set not null,
      alter column stored set not null,
      add unique (address),
      add unique (stored),
      add check ((deleted_at is null) = (old_address is null)),
      add check (type = 'pdf' or (width is not null and height is not null))`.execute(db);

  // Blocks have the ID of a picture. This says which address it had, for the file that is there now.
  await sql`
    create table media_old_ids (
      id uuid primary key,
      address text not null,
      width integer,
      height integer
    )`.execute(db);
  await sql`create index on media_old_ids (address)`.execute(db);

  // The files that finished HTML shows or links to, also after those are gone.
  await sql`
    create table email_html_files (
      html_id uuid not null references email_html on delete cascade,
      address text not null,
      primary key (html_id, address)
    )`.execute(db);
  await sql`create index on email_html_files (address)`.execute(db);
  await sql`
    insert into email_html_files (html_id, address)
    select distinct html_id, address from email_version_pictures
    join email_version_html using (version_id)
    join email_html on email_html.id = html_id
    join media_files on media_files.id = picture_id
    where position(picture_id::text in html::text) > 0
      or position(picture_id::text in plain::text) > 0`.execute(db);
  for (const table of [
    ...['email_version_pictures', 'pattern_pictures', 'form_pictures', 'page_pictures'],
  ]) {
    await sql`drop table ${sql.table(table)}`.execute(db);
  }

  // See files.ts. The name of the file on the disk does not have to be its address any more.
  await sql`drop trigger delete_picture_file on media_files`.execute(db);
  await sql`drop function delete_picture_file()`.execute(db);
  await sql`
    create function delete_media_file() returns trigger language plpgsql as $$
    begin
      insert into deleted_files values (old.stored) on conflict do nothing;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger delete_media_file after delete on media_files
    for each row execute function delete_media_file()`.execute(db);
}
