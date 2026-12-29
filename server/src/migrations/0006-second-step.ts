import { sql, type Kysely } from 'kysely';

export async function secondStep(db: Kysely<unknown>) {
  // Whether a password alone is not enough. It follows from the two tables below.
  await sql`alter table users add column two_factor_enabled boolean not null default false`.execute(
    db,
  );
  // What someone gave besides their password: app, email, backup or passkey.
  await sql`alter table user_sessions add column second_step text`.execute(db);

  // Codes, one row for each person who has a second step. Better Auth reads and writes it too.
  await sql`
    create table second_steps (
      id uuid primary key default uuidv7(),
      user_id uuid not null unique references users on delete cascade,
      secret text,
      -- Whether the app gave a right code for the secret.
      verified boolean not null default false,
      -- The secret of an app that is being set up.
      new_secret text,
      by_email boolean not null default false,
      backup_codes text not null default '',
      failed_verification_count integer not null default 0,
      locked_until timestamptz
    )`.execute(db);

  await sql`
    create table passkeys (
      id uuid primary key default uuidv7(),
      user_id uuid not null references users on delete cascade,
      name text,
      public_key text not null,
      credential_id text not null unique,
      counter bigint not null,
      device_type text not null,
      backed_up boolean not null,
      transports text,
      aaguid text,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on passkeys (user_id)`.execute(db);

  // The codes of an app from the last minutes, because each one works only once.
  await sql`
    create table used_codes (
      user_id uuid not null references users on delete cascade,
      code text not null,
      at timestamptz not null default now(),
      primary key (user_id, code)
    )`.execute(db);

  // How many emails someone got since a moment, see email-limits.ts.
  await sql`
    create table email_limits (
      user_id uuid not null references users on delete cascade,
      kind text not null,
      sent integer not null default 1,
      since timestamptz not null default now(),
      primary key (user_id, kind)
    )`.execute(db);
}
