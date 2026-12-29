import { sql, type Kysely } from 'kysely';

export async function segments(db: Kysely<unknown>) {
  await sql`
    create table segments (
      id uuid primary key default uuidv7(),
      name text not null check (name <> ''),
      description text not null default '',
      -- A group with rules and other groups. One without rules only has people who were added by hand.
      rules jsonb not null default '{"match": "all", "rules": []}'
        check (jsonb_typeof(rules) = 'object'),
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      -- When the rules last changed. The people only follow with the next update.
      rules_changed_at timestamptz not null default clock_timestamp(),
      -- When the command last went through everyone. Empty until the first time.
      updated_at timestamptz,
      -- What it counted then, so nobody has to wait for that when they open the list.
      people int not null default 0,
      with_email int not null default 0,
      with_phone int not null default 0,
      joined int not null default 0,
      "left" int not null default 0
    )`.execute(db);
  // The command also takes a name, so it has to mean one segment.
  await sql`create unique index on segments (lower(name))`.execute(db);

  // Who is in it now.
  await sql`
    create table segment_members (
      segment_id uuid not null references segments on delete cascade,
      contact_id uuid not null references contacts on delete cascade,
      joined_at timestamptz not null default clock_timestamp(),
      primary key (segment_id, contact_id)
    )`.execute(db);
  await sql`create index on segment_members (contact_id)`.execute(db);

  // Who someone added or removed by hand. That counts more than the rules.
  await sql`
    create table segment_choices (
      segment_id uuid not null references segments on delete cascade,
      contact_id uuid not null references contacts on delete cascade,
      included boolean not null,
      chosen_by uuid references users on delete set null,
      chosen_at timestamptz not null default clock_timestamp(),
      primary key (segment_id, contact_id)
    )`.execute(db);
  await sql`create index on segment_choices (contact_id)`.execute(db);
  await sql`create index on segment_choices (chosen_by)`.execute(db);

  // How many people were in it, every time that this changed. It does not say who.
  await sql`
    create table segment_counts (
      segment_id uuid not null references segments on delete cascade,
      at timestamptz not null default clock_timestamp(),
      people int not null,
      joined int not null,
      "left" int not null,
      primary key (segment_id, at)
    )`.execute(db);
}
