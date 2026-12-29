import { sql, type Kysely } from 'kysely';

export async function activity(db: Kysely<unknown>) {
  // No links to other tables: an entry stays as it was, also after the person or role is deleted.
  await sql`
    create table activity (
      id uuid primary key default uuidv7(),
      at timestamptz not null default now(),
      kind text not null,
      user_id uuid,
      user_name text,
      subject_id uuid,
      subject_name text,
      details jsonb not null default '{}',
      address text
    )`.execute(db);
  await sql`create index on activity (at, id)`.execute(db);
  await sql`create index on activity (kind, at, id)`.execute(db);
  await sql`create index on activity (user_id, at, id)`.execute(db);
  await sql`create index on activity (subject_id, at, id)`.execute(db);

  // The wrong passwords of the last 15 minutes, see failures.ts.
  await sql`alter table login_attempts add column failures jsonb not null default '{}'`.execute(db);

  // Which plugins were there at the last start. One row, or none before the first start.
  await sql`
    create table known_plugins (
      only_one boolean primary key default true check (only_one),
      plugins jsonb not null
    )`.execute(db);
}
