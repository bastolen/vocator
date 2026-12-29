import { sql, type Kysely } from 'kysely';

export async function contacts(db: Kysely<unknown>) {
  // For searching on a part of a word.
  await sql`create extension if not exists pg_trgm`.execute(db);
  await sql`
    create table contacts (
      id uuid primary key default uuidv7(),
      email text check (email <> '' and email = lower(email)),
      -- The number or code that someone has in another system.
      external_id text unique check (external_id <> ''),
      first_name text check (first_name <> ''),
      last_name text check (last_name <> ''),
      phone text check (phone <> ''),
      -- The colleague who looks after this person.
      owner_id uuid references users on delete set null,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      changed_at timestamptz not null default now(),
      -- When this person last did something themselves. Empty until the first time.
      active_at timestamptz,
      -- Without an email address or an external ID, it is an anonymous visitor of a website.
      known boolean not null generated always as (
        email is not null or external_id is not null
      ) stored,
      -- What people see as the name, in small letters to sort by.
      sort_name text generated always as (
        lower(coalesce(
          nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), ''),
          email,
          external_id
        ))
      ) stored,
      -- The digits of the phone number are in it once more, for a search without the spaces.
      search text not null generated always as (
        lower(
          coalesce(first_name, '') || ' ' || coalesce(last_name, '') || ' ' ||
          coalesce(email, '') || ' ' || coalesce(external_id, '') || ' ' ||
          coalesce(phone, '') || ' ' || regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')
        )
      ) stored
    )`.execute(db);
  await sql`create index on contacts (email)`.execute(db);
  await sql`create index on contacts (owner_id)`.execute(db);
  await sql`create index on contacts (created_by)`.execute(db);
  await sql`create index on contacts (sort_name, id) where known`.execute(db);
  await sql`create index on contacts (id) where known`.execute(db);
  await sql`
    create index on contacts (active_at desc nulls last, id desc) where known`.execute(db);
  await sql`create index on contacts using gin (search gin_trgm_ops)`.execute(db);

  // Activity can come in late or in another order, so this date only goes forward. A date in the future
  // from a clock that is wrong would otherwise stay the newest forever.
  await sql`
    create function keep_newest_activity() returns trigger language plpgsql as $$
    begin
      new.active_at := case
        when new.active_at is null then old.active_at
        else greatest(old.active_at, least(new.active_at, clock_timestamp()))
      end;
      return new;
    end $$`.execute(db);
  await sql`
    create trigger contacts_newest_activity
      before insert or update of active_at on contacts
      for each row execute function keep_newest_activity()`.execute(db);

  // Contacts can share an email address, but only if each has an external ID. The lock makes two
  // transactions with the same address wait for each other, so they cannot both miss the other. There
  // are 256 locks for all addresses, because PostgreSQL has no room for one for each in an import.
  await sql`
    create function check_shared_email() returns trigger language plpgsql as $$
    begin
      perform pg_advisory_xact_lock(hashtext('contacts.email'), hashtext(new.email) & 255);
      if exists (
        select from contacts where email = new.email and id <> new.id
          and (external_id is null or new.external_id is null)
      ) then
        raise unique_violation using
          message = 'Contacts can only share an email address if each has an external ID.',
          constraint = 'contacts_shared_email';
      end if;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger contacts_shared_email
      after insert or update of email, external_id on contacts
      for each row when (new.email is not null)
      execute function check_shared_email()`.execute(db);

  await sql`
    create table tags (
      id uuid primary key default uuidv7(),
      name text not null check (name <> '')
    )`.execute(db);
  await sql`create unique index on tags (lower(name))`.execute(db);
  await sql`
    create table contact_tags (
      contact_id uuid not null references contacts on delete cascade,
      tag_id uuid not null references tags on delete cascade,
      primary key (contact_id, tag_id)
    )`.execute(db);
  await sql`create index on contact_tags (tag_id)`.execute(db);

  // Which columns someone sees in the list.
  await sql`
    create table contact_columns (
      user_id uuid primary key references users on delete cascade,
      columns text[] not null
    )`.execute(db);
}
