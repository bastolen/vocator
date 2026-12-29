import { sql, type Kysely } from 'kysely';

export async function bulkChanges(db: Kysely<unknown>) {
  // One change of many contacts. It goes on in the background, also after a restart.
  await sql`
    create table bulk_changes (
      id uuid primary key default uuidv7(),
      -- Without this colleague, nobody has the right to go on, so it stops.
      user_id uuid references users on delete set null,
      -- What to do, such as which tags to add.
      change jsonb not null,
      total int not null default 0,
      -- How many contacts are different now. The others were like that already, or went away.
      changed int not null default 0,
      address text,
      made_at timestamptz not null default now(),
      ended_at timestamptz,
      -- Why it ended early: stopped by hand, or something went wrong.
      problem text
    )`.execute(db);
  await sql`create index on bulk_changes (user_id)`.execute(db);

  // Who still has to be changed. They were chosen at the start, so someone who only fits the filter
  // later does not come in.
  await sql`
    create table bulk_change_contacts (
      change_id uuid not null references bulk_changes on delete cascade,
      contact_id uuid not null references contacts on delete cascade,
      primary key (change_id, contact_id)
    )`.execute(db);
  await sql`create index on bulk_change_contacts (contact_id)`.execute(db);
}
