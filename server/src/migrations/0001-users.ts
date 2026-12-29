import { sql, type Kysely } from 'kysely';

export async function users(db: Kysely<unknown>) {
  await sql`
    create table settings (
      key text primary key,
      value jsonb not null
    )`.execute(db);

  await sql`
    create table roles (
      id uuid primary key default uuidv7(),
      name text not null unique,
      admin boolean not null default false,
      permissions jsonb not null default '{}'
    )`.execute(db);
  await sql`insert into roles (name, admin) values ('Administrator', true)`.execute(db);

  await sql`
    create table users (
      id uuid primary key default uuidv7(),
      name text not null,
      email text not null unique check (email = lower(email)),
      role_id uuid not null references roles,
      active boolean not null default true,
      email_verified boolean not null default false,
      image text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on users (role_id)`.execute(db);

  // The three tables below belong to Better Auth, which reads and writes them.
  await sql`
    create table user_sessions (
      id uuid primary key default uuidv7(),
      user_id uuid not null references users on delete cascade,
      token text not null unique,
      expires_at timestamptz not null,
      ip_address text,
      user_agent text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on user_sessions (user_id)`.execute(db);

  // How someone logs in. Now always a password, later perhaps also a company account.
  await sql`
    create table user_logins (
      id uuid primary key default uuidv7(),
      user_id uuid not null references users on delete cascade,
      provider_id text not null,
      account_id text not null,
      password text,
      access_token text,
      refresh_token text,
      id_token text,
      access_token_expires_at timestamptz,
      refresh_token_expires_at timestamptz,
      scope text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (provider_id, account_id)
    )`.execute(db);
  await sql`create index on user_logins (user_id)`.execute(db);

  // Links to choose a password. Only a hash of each link is kept.
  await sql`
    create table user_links (
      id uuid primary key default uuidv7(),
      identifier text not null,
      value text not null,
      expires_at timestamptz not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on user_links (identifier)`.execute(db);
}
