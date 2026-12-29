import { sql, type Kysely } from 'kysely';

export async function contactEvents(db: Kysely<unknown>) {
  await sql`
    create table contact_events (
      id uuid primary key default uuidv7(),
      -- Nothing about a person stays after someone deletes the contact.
      contact_id uuid not null references contacts on delete cascade,
      at timestamptz not null default now(),
      -- Such as contact.changed, note, or hello:greeted for one of a plugin.
      kind text not null,
      -- The colleague who did it. The name is a copy, for when their account is gone.
      user_id uuid references users on delete set null,
      user_name text,
      details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
      note text check (note <> ''),
      -- When someone last changed the note.
      changed_at timestamptz,
      check ((kind = 'note') = (note is not null))
    )`.execute(db);
  await sql`create index on contact_events (contact_id, at desc, id desc)`.execute(db);
  await sql`create index on contact_events (user_id)`.execute(db);

  // The timeline of a contact that is there already starts with who added it.
  await sql`
    insert into contact_events (contact_id, at, kind, user_id, user_name)
    select contacts.id, contacts.created_at, 'contact.added', users.id, users.name
    from contacts left join users on users.id = created_by`.execute(db);
}
