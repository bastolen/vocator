import { sql, type Kysely } from 'kysely';

export async function importHistory(db: Kysely<unknown>) {
  // What still waits has its rows in the old way, so someone has to choose the file again.
  await sql`delete from contact_imports where result is null`.execute(db);
  await sql`
    update contact_imports set status = 'done', finished_at = coalesce(finished_at, now())
    where status <> 'done'`.execute(db);
  await sql`
    alter table contact_imports
      drop constraint contact_imports_status_check,
      add check (status in ('uploading', 'ready', 'checking', 'checked', 'running', 'stopped', 'done')),
      alter column status set default 'uploading',
      alter column columns set default 0,
      alter column total set default 0,
      -- How large the file is, and how much of it arrived. The rows of a plugin have no size.
      add column size bigint,
      add column received bigint not null default 0,
      -- How much is saved, which is something else when the file was UTF-16.
      add column stored bigint not null default 0,
      add column utf16 text,
      add column encoding text not null default 'utf-8',
      add column separator text not null default ',',
      -- Where the first row begins, and how far the rows are counted.
      add column first_position bigint not null default 0,
      add column first_row int not null default 0,
      add column counted_position bigint not null default 0,
      add column counted_row int not null default 0,
      add column lines int not null default 0,
      -- Letters that only make sense in UTF-8, and those that do not.
      add column good_letters bigint not null default 0,
      add column bad_letters bigint not null default 0,
      -- Where this round is, and up to where rows are really imported.
      alter column position type bigint,
      add column row int not null default 0,
      add column imported_position bigint,
      add column imported_row int,
      add column imported_lines int not null default 0,
      -- Of the rows that were seen in this round.
      add column round uuid,
      -- Someone did not wait for the check.
      add column background boolean not null default false,
      -- Of whoever started it, for the email.
      add column language text,
      add column started_at timestamptz,
      -- How long it worked, without the time that it was stopped.
      add column worked_ms bigint not null default 0,
      add column failures int not null default 0,
      -- Whether the one who started it got an email, and a message on the screen.
      add column told boolean not null default true,
      add column seen boolean not null default true`.execute(db);
  await sql`update contact_imports set lines = result_rows.count from (
    select id, (result ->> 'added')::int + (result ->> 'updated')::int + (result ->> 'same')::int
      + (result ->> 'skipped')::int as count
    from contact_imports
  ) result_rows where result_rows.id = contact_imports.id`.execute(db);
  await sql`
    create index on contact_imports (user_id) where not seen`.execute(db);

  // The file, until its import ends. In parts, because it can be larger than the memory.
  await sql`
    create table contact_import_files (
      import_id uuid not null references contact_imports on delete cascade,
      position bigint not null,
      bytes bytea not null,
      primary key (import_id, position)
    )`.execute(db);
  // Without trying to make it smaller, which takes longer than it helps.
  await sql`alter table contact_import_files alter column bytes set storage external`.execute(db);

  // Only the rows that were skipped.
  await sql`
    create table contact_import_skipped (
      import_id uuid not null references contact_imports on delete cascade,
      -- As a spreadsheet counts them.
      number int not null,
      who text not null,
      problem text not null,
      field text,
      -- What was in that field.
      value text,
      -- The contact that it was about, or that was in the way. It can be gone since.
      contact_id uuid,
      primary key (import_id, number)
    )`.execute(db);

  await sql`
    insert into contact_import_skipped (import_id, number, who, problem, field, value)
    select import_id, number,
      coalesce(nullif(concat_ws(' ', cell ->> 'firstName', cell ->> 'lastName'), ''),
        cell ->> 'email', cell ->> 'externalId', cell ->> 'vocatorId', ''),
      contact_import_rows.problem, field, coalesce(cell ->> field, cell ->> ('field:' || field))
    from contact_import_rows
    join contact_imports on contact_imports.id = import_id
    cross join lateral (
      select jsonb_object_agg(name, nullif(left(btrim(cells ->> (place - 1)::int), 200), '')) as cell
      from jsonb_array_elements_text(settings -> 'columns') with ordinality one(name, place)
      where name is not null
    ) named
    where contact_import_rows.problem is not null`.execute(db);
  await sql`drop table contact_import_rows`.execute(db);

  // Who was in the file already, as a hash. It goes away soon after the round ends.
  await sql`
    create table contact_import_seen (
      round uuid not null,
      person uuid not null,
      primary key (round, person)
    )`.execute(db);
}
