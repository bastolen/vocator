import { sql, type Kysely } from 'kysely';

export async function contactImports(db: Kysely<unknown>) {
  await sql`
    create table contact_imports (
      id uuid primary key default uuidv7(),
      -- The name of the file, or what a plugin calls it.
      name text not null,
      -- The source of a plugin, such as hello:people.
      source text,
      -- Whoever started it. The name is a copy, for when their account is gone.
      user_id uuid references users on delete set null,
      user_name text not null,
      status text not null default 'ready'
        check (status in ('ready', 'checking', 'checked', 'running', 'stopped', 'done')),
      -- Why it stopped by itself.
      problem text,
      columns int not null,
      settings jsonb,
      total int not null,
      -- How many rows of this round are done, and the number of the last one.
      done int not null default 0,
      position int not null default 0,
      -- What would happen, and what happened.
      checked jsonb,
      result jsonb,
      created_at timestamptz not null default now(),
      worked_at timestamptz not null default now(),
      finished_at timestamptz
    )`.execute(db);
  await sql`create index on contact_imports (user_id)`.execute(db);
  await sql`
    create index on contact_imports (worked_at) where status in ('checking', 'running')`.execute(
    db,
  );

  // Every row goes away as soon as it is saved. The ones that were skipped stay for a while.
  await sql`
    create table contact_import_rows (
      import_id uuid not null references contact_imports on delete cascade,
      -- As a spreadsheet counts them.
      number int not null,
      cells jsonb not null,
      -- Whether an earlier row has the same external ID or email address.
      repeats boolean not null default false,
      problem text,
      field text,
      primary key (import_id, number)
    )`.execute(db);

  // The possible duplicates that an import caused. Who is merged or deleted stays in it, so the page of
  // the import can say what happened with them.
  await sql`
    create table contact_import_duplicates (
      import_id uuid not null references contact_imports on delete cascade,
      contact_id uuid not null,
      other_id uuid not null,
      -- The row that caused it.
      number int not null,
      -- Why they looked the same, as in possible_duplicates.
      reasons text[] not null,
      primary key (import_id, contact_id, other_id)
    )`.execute(db);
  await sql`
    create index on contact_import_duplicates (import_id, number, contact_id, other_id)`.execute(
    db,
  );

  // To find the contacts of one import.
  await sql`
    create index contact_events_import on contact_events ((details #>> '{import,id}'))
    where details #>> '{import,id}' is not null`.execute(db);

  // An import can say that a contact has an external ID that another one has too, because they became
  // one person in the other system. Both keep it until someone merges them. This is the ID that a
  // contact may share, so it says nothing any more after the ID changes.
  await sql`
    alter table contacts
      add column shared_external_id text,
      drop constraint contacts_external_id_key`.execute(db);
  await sql`
    create unique index contacts_external_id_key on contacts (external_id)
      where shared_external_id is distinct from external_id`.execute(db);
  await sql`
    create index contacts_external_id on contacts (external_id)
      where external_id is not null`.execute(db);
  await sql`
    create or replace function check_old_external_id() returns trigger language plpgsql as $$
    begin
      if new.shared_external_id = new.external_id
        or (tg_op = 'UPDATE' and old.external_id = new.external_id) then
        return null;
      end if;
      if exists (
        select from old_external_ids
        where external_id = new.external_id and contact_id <> new.id
      ) or exists (
        select from contacts where external_id = new.external_id and id <> new.id
      ) then
        raise unique_violation using
          message = 'Another contact has this external ID, or had it before they were merged.',
          constraint = 'contacts_external_id_key';
      end if;
      return null;
    end $$`.execute(db);
}
