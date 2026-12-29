import { sql, type Kysely } from 'kysely';

export async function visitDevices(db: Kysely<unknown>) {
  await sql`
    -- With what someone visited a website, or opened or clicked in an email. One for each time.
    create table contact_devices (
      id uuid primary key default uuidv7(),
      contact_id uuid not null references contacts on delete cascade,
      at timestamptz not null default now(),
      kind text not null check (kind in ('computer', 'phone', 'tablet')),
      -- Such as Firefox and Windows. Empty when nobody knows.
      browser text,
      system text,
      user_agent text not null,
      -- What the browser asks for, such as nl-NL,nl;q=0.9.
      languages text not null,
      -- Without the last part, such as 203.0.113.0.
      short_address text,
      -- Of the whole address, made with SECRET, to see that two are the same.
      address_hash bytea
    )`.execute(db);
  await sql`create index on contact_devices (contact_id)`.execute(db);
  await sql`create index on contact_devices (at)`.execute(db);
  await sql`
    alter table website_visits
      add column device_id uuid references contact_devices on delete set null`.execute(db);
  await sql`create index on website_visits (device_id)`.execute(db);
  await sql`
    alter table email_clicks
      add column device_id uuid references contact_devices on delete set null`.execute(db);
  await sql`create index on email_clicks (device_id) where device_id is not null`.execute(db);
  // Someone can come back from another website or campaign during the same visit.
  await sql`
    alter table website_visit_pages
      -- The website that someone came from, such as google.com.
      add column source text,
      -- What was in the address of utm_source and the others.
      add column utm jsonb not null default '{}'`.execute(db);
}
