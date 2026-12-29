import { sql, type Kysely } from 'kysely';

export async function broadcasts(db: Kysely<unknown>) {
  await sql`
    create table broadcasts (
      -- Made by the screen, so an answer that got lost never means a second broadcast.
      id uuid primary key,
      -- What was sent stays when someone deletes the email. The names are copies.
      email_id uuid references emails on delete set null,
      name text not null,
      -- Lists of segments, each with its id and its name.
      segments jsonb not null check (jsonb_typeof(segments) = 'array'),
      without jsonb not null default '[]' check (jsonb_typeof(without) = 'array'),
      -- Whether people who already got this email get it once more.
      again boolean not null default false,
      -- Whether the command sends it, or the page that someone keeps open.
      way text not null check (way in ('background', 'browser')),
      status text not null default 'planned'
        check (status in ('planned', 'sending', 'paused', 'sent', 'stopped')),
      -- Why Vocator paused it by itself.
      problem text,
      start_at timestamptz not null default now(),
      started_at timestamptz,
      ended_at timestamptz,
      -- When a browser last sent a part of it.
      seen_at timestamptz,
      -- How many people it was for when it started.
      total integer,
      user_id uuid references users on delete set null,
      user_name text not null,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on broadcasts (email_id)`.execute(db);
  await sql`create index on broadcasts (status) where status in ('planned', 'sending', 'paused')`.execute(
    db,
  );
  await sql`
    alter table sent_emails add broadcast_id uuid references broadcasts on delete set null`.execute(
    db,
  );
  await sql`create index on sent_emails (broadcast_id, status)`.execute(db);
  // When the next email may go out, for all servers and commands together.
  await sql`
    create table email_pace (
      one boolean primary key default true check (one),
      next_at timestamptz not null default now()
    )`.execute(db);
  await sql`insert into email_pace default values`.execute(db);
}
