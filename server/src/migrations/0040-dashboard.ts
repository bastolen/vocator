import { sql, type Kysely } from 'kysely';

export async function dashboard(db: Kysely<unknown>) {
  // The import that added a contact, so the dashboard can leave those out. An import does not know its
  // contacts, and looking for each of them in the timeline takes too long. Contacts that are here already
  // only get it when they are in the graph of the last 30 days, because changing millions of them would
  // keep Vocator from starting for minutes.
  await sql`alter table contacts add column import_id uuid`.execute(db);
  await sql`
    update contacts set import_id = (details #>> '{import,id}')::uuid
    from contact_events
    where contact_events.contact_id = contacts.id and kind = 'contact.added'
      and details #>> '{import,id}' is not null
      and contacts.created_at > now() - interval '32 days'`.execute(db);
  // The owner is in it for people who only see their own contacts.
  await sql`
    create index contacts_new on contacts (created_at) include (owner_id)
    where known and import_id is null`.execute(db);

  // What each part of the dashboard counted last, so opening it does not count everything again.
  await sql`
    create table dashboard_results (
      -- Such as segments, or hello:latest for one of a plugin.
      part text not null,
      -- Whose numbers these are: everyone's, those of a role, or those of one person.
      scope text not null,
      -- Another version of Vocator or of a plugin can write the data in another way.
      version text not null,
      data jsonb,
      counted_at timestamptz,
      -- When counting last went wrong. Empty after it went well.
      failed_at timestamptz,
      primary key (part, scope)
    )`.execute(db);
}
