import { sql, type Kysely } from 'kysely';

export async function duplicateRules(db: Kysely<unknown>) {
  await sql`
    create table duplicate_rules (
      id uuid primary key default uuidv7(),
      -- The first rule that matches counts.
      position integer not null,
      -- A list of { name, match, emptyIsSame }. All of them have to be the same.
      fields jsonb not null check (jsonb_array_length(fields) > 0),
      action text not null check (action in ('show', 'update')),
      -- A new rule goes through all contacts, in the order of their ids. This is how far it is.
      checked_until uuid,
      checked boolean not null default false,
      -- The country for phone numbers without one, when the rule went through the contacts.
      country text
    )`.execute(db);

  // Contacts with a key in common can be the same by a rule. It is a hash, so nobody can read the
  // values in it, also not of a sensitive field.
  await sql`
    create table contact_match_keys (
      rule_id uuid not null references duplicate_rules on delete cascade,
      key bytea not null,
      contact_id uuid not null references contacts on delete cascade,
      primary key (rule_id, key, contact_id)
    )`.execute(db);
  await sql`create index on contact_match_keys (contact_id)`.execute(db);

  await sql`
    create table possible_duplicates (
      contact_id uuid not null references contacts on delete cascade,
      other_id uuid not null references contacts on delete cascade,
      -- "email", "unique:" with the name of a field, "rule:" with the id of a rule, or "received" when
      -- new details had the external ID of one and the email address of the other.
      reasons text[] not null,
      -- Someone said that they are different. They stay here, so nobody has to say it twice.
      different boolean not null default false,
      found_at timestamptz not null default now(),
      primary key (contact_id, other_id),
      -- Each pair is in it once.
      check (contact_id < other_id)
    )`.execute(db);
  await sql`create index on possible_duplicates (other_id)`.execute(db);
  await sql`create index on possible_duplicates (found_at desc) where not different`.execute(db);
  await sql`
    create index on possible_duplicates (contact_id)
    where reasons = '{}' and not different`.execute(db);

  // Contacts that changed, also when a plugin did it. Vocator looks for their duplicates soon after.
  await sql`
    create table contacts_to_check (
      contact_id uuid primary key references contacts on delete cascade,
      since timestamptz not null default now()
    )`.execute(db);
  await sql`
    create function check_contact_later() returns trigger language plpgsql as $$
    begin
      -- The update locks the row, so a check that runs now cannot take it before this change is done.
      insert into contacts_to_check (contact_id) values (new.id)
      on conflict (contact_id) do update set since = now();
      return null;
    end $$`.execute(db);
  await sql`
    create trigger contacts_check_later
      after insert or update of email, external_id, first_name, last_name, phone, fields on contacts
      for each row execute function check_contact_later()`.execute(db);
  // Of a key that more than 21 contacts share, nobody is shown. When it drops to 21, that is 20 others
  // for each of them, so Vocator looks at them again.
  await sql`
    create function check_smaller_groups() returns trigger language plpgsql as $$
    begin
      insert into contacts_to_check (contact_id)
      select id from contacts where id in (
        select unnest(ids) from (
          select rule_id, key, count(*) as gone from gone group by rule_id, key
        ) lost
        cross join lateral (
          select array_agg(contact_id) as ids, count(*) as left_over from (
            select contact_id from contact_match_keys kept
            where kept.rule_id = lost.rule_id and kept.key = lost.key limit 22
          ) sharing
        ) others
        where left_over between 2 and 21 and left_over + gone > 21
      )
      -- Someone else can delete one of them right now.
      for key share skip locked
      on conflict (contact_id) do nothing;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger contact_match_keys_check_smaller_groups after delete on contact_match_keys
      referencing old table as gone
      for each statement execute function check_smaller_groups()`.execute(db);
  // A field that becomes unique makes new duplicates, and one that stops being unique takes them away.
  await sql`
    create function check_field_later() returns trigger language plpgsql as $$
    begin
      insert into contacts_to_check (contact_id)
      select id from contacts where fields ? new.name order by id
      on conflict (contact_id) do update set since = now();
      return null;
    end $$`.execute(db);
  await sql`
    create trigger contact_fields_check_later after update on contact_fields
      for each row when (
        old.is_unique <> new.is_unique
        or (new.is_unique and old.deleted_at is distinct from new.deleted_at)
      )
      execute function check_field_later()`.execute(db);
  await sql`
    insert into contacts_to_check (contact_id)
    select id from contacts where exists (
      select from contact_fields where is_unique and deleted_at is null and contacts.fields ? name
    )`.execute(db);

  // When it is not clear who new details are about, Vocator adds a contact that can share the email
  // address without an external ID. That only counts for the contact that was added last of the two, and
  // as long as it keeps the address.
  await sql`
    alter table contacts add column shares_email boolean not null default false`.execute(db);
  await sql`
    create function forget_shared_email() returns trigger language plpgsql as $$
    begin
      new.shares_email := false;
      return new;
    end $$`.execute(db);
  await sql`
    create trigger contacts_forget_shared_email before update of email on contacts
      for each row when (old.email is distinct from new.email)
      execute function forget_shared_email()`.execute(db);
  await sql`
    create or replace function check_shared_email() returns trigger language plpgsql as $$
    begin
      perform pg_advisory_xact_lock(hashtext('contacts.email'), hashtext(new.email) & 255);
      if exists (
        select from contacts where email = new.email and id <> new.id
          and (external_id is null or new.external_id is null)
          and not case when id > new.id then shares_email else new.shares_email end
      ) then
        raise unique_violation using
          message = 'Contacts can only share an email address if each has an external ID.',
          constraint = 'contacts_shared_email';
      end if;
      return null;
    end $$`.execute(db);

  // The rules to begin with. People can change and delete them.
  await sql`
    insert into duplicate_rules (position, action, fields) values
      (1, 'show', '[{ "name": "phone", "match": "phone", "emptyIsSame": false }]')`.execute(db);
  await sql`
    insert into duplicate_rules (position, action, fields)
    select 2, 'show', '[
      { "name": "first_name", "match": "text", "emptyIsSame": false },
      { "name": "last_name", "match": "text", "emptyIsSame": false },
      { "name": "birthdate", "match": "exact", "emptyIsSame": false }
    ]'
    from contact_fields where name = 'birthdate' and type = 'date' and deleted_at is null`.execute(
    db,
  );
}
