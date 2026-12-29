import { sql, type Kysely } from 'kysely';

export async function mergedContacts(db: Kysely<unknown>) {
  // Links, plugins and other systems can still have the id of a contact that was merged into another.
  await sql`
    create table merged_contacts (
      old_id uuid primary key,
      -- Always the contact that is there now, also when that one was merged later.
      contact_id uuid not null references contacts on delete cascade,
      merged_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on merged_contacts (contact_id)`.execute(db);

  // Another system keeps sending the external ID that did not stay, so it still means this contact.
  await sql`
    create table old_external_ids (
      external_id text primary key,
      contact_id uuid not null references contacts on delete cascade
    )`.execute(db);
  await sql`create index on old_external_ids (contact_id)`.execute(db);
  await sql`
    create function check_old_external_id() returns trigger language plpgsql as $$
    begin
      if exists (
        select from old_external_ids
        where external_id = new.external_id and contact_id <> new.id
      ) then
        raise unique_violation using
          message = 'This external ID is of a contact that was merged into another one.',
          constraint = 'contacts_external_id_key';
      end if;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger contacts_old_external_id
      after insert or update of external_id on contacts
      for each row when (new.external_id is not null)
      execute function check_old_external_id()`.execute(db);
}
