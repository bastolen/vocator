import { sql, type Kysely } from 'kysely';

/** What a form is for, what happens after someone sent it, how long entries stay, and who saw it. */
export async function formActions(db: Kysely<unknown>) {
  await sql`
    alter table forms
      -- For colleagues. Visitors never see it.
      add description text not null default '',
      -- After how many days its entries are deleted. Empty keeps them.
      add keep_days integer check (keep_days > 0)`.execute(db);
  await sql`
    create table form_entry_actions (
      entry_id uuid not null references form_entries on delete cascade,
      -- The ID of the action in the form.
      action_id text not null,
      position integer not null,
      -- As it was when someone sent the form, so publishing something else changes nothing here.
      action jsonb not null,
      status text not null default 'waiting'
        check (status in ('waiting', 'running', 'done', 'failed', 'skipped')),
      problem text,
      added_at timestamptz not null default now(),
      ran_at timestamptz,
      primary key (entry_id, action_id)
    )`.execute(db);
  // What still has to happen, for the command and for the dashboard.
  await sql`
    create index on form_entry_actions (added_at)
    where status in ('waiting', 'running', 'failed')`.execute(db);
  await sql`
    create table form_counts (
      form_id uuid not null references forms on delete cascade,
      -- In the time zone of Vocator. There is nothing in it about who it was.
      day date not null,
      seen integer not null default 0,
      started integer not null default 0,
      sent integer not null default 0,
      spam integer not null default 0,
      primary key (form_id, day)
    )`.execute(db);
}
