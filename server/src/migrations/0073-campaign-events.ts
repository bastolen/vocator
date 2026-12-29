import { sql, type Kysely } from 'kysely';

export async function campaignEvents(db: Kysely<unknown>) {
  // What other systems send with the start of a campaign, so the editor knows what there is to use.
  await sql`
    create table campaign_event_fields (
      campaign_id uuid not null references campaigns on delete cascade,
      -- Such as order.number.
      name text not null,
      type text not null,
      primary key (campaign_id, name)
    )`.execute(db);
  // Only of the last request. It says something about a person, so it goes away with them.
  await sql`
    create table campaign_events (
      campaign_id uuid primary key references campaigns on delete cascade,
      contact_id uuid references contacts on delete cascade,
      values jsonb not null,
      at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on campaign_events (contact_id)`.execute(db);
}
