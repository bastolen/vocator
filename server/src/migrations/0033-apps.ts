import { sql, type Kysely } from 'kysely';

export async function apps(db: Kysely<unknown>) {
  await sql`
    create table apps (
      id uuid primary key default uuidv7(),
      name text not null constraint apps_name_unique unique,
      permissions jsonb not null default '{}',
      per_minute int not null default 6000 check (per_minute > 0),
      -- Empty is any address.
      addresses text[] not null default '{}',
      expires_at timestamptz,
      -- How many days before the end the last email about it went out.
      warned_days int,
      made_by uuid references users on delete set null,
      -- Stays when the user is gone.
      maker_name text not null,
      -- For the emails about the end.
      language text,
      created_at timestamptz not null default now(),
      last_used_at timestamptz
    )`.execute(db);
  await sql`create index apps_made_by on apps (made_by)`.execute(db);

  // Only a hash, so whoever reads the database cannot use a key.
  await sql`
    create table app_keys (
      hash text primary key,
      app_id uuid not null references apps on delete cascade,
      -- To recognise the key, such as voc_abc…wxyz.
      short text not null,
      created_at timestamptz not null default now(),
      -- For an old key that still works for a while after a new one was made.
      stops_at timestamptz
    )`.execute(db);
  await sql`create index app_keys_app on app_keys (app_id)`.execute(db);

  // Unlogged tables are fast, and only lose what they hold after a crash of PostgreSQL.
  await sql`
    create unlogged table app_counts (
      app_id uuid primary key references apps on delete cascade,
      minute timestamptz not null,
      requests int not null
    )`.execute(db);
  await sql`
    create unlogged table wrong_keys (
      address text primary key,
      since timestamptz not null,
      tries int not null,
      blocked_until timestamptz
    )`.execute(db);

  // Never what was in a request or an answer. The address is only for administrators.
  await sql`
    create table app_requests (
      id bigint generated always as identity primary key,
      app_id uuid not null,
      at timestamptz not null default now(),
      -- Nothing when there is no such request.
      request text,
      status smallint not null,
      code text,
      milliseconds int not null,
      address text
    )`.execute(db);
  await sql`create index app_requests_app on app_requests (app_id, id desc)`.execute(db);
  // Few requests go wrong, so finding those would otherwise read all of the others.
  await sql`
    create index app_requests_errors on app_requests (app_id, id desc) where status >= 400`.execute(
    db,
  );
  await sql`create index app_requests_at on app_requests using brin (at)`.execute(db);

  // So a change that an app sends twice only happens once.
  await sql`
    create table app_answers (
      app_id uuid not null references apps on delete cascade,
      code text not null,
      request text not null,
      content text not null,
      status smallint,
      answer jsonb,
      created_at timestamptz not null default now(),
      primary key (app_id, code)
    )`.execute(db);
  await sql`create index app_answers_created on app_answers (created_at)`.execute(db);
}
