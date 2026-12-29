import { sql, type Kysely } from 'kysely';

/** Apps that sign in with OAuth, next to those with a key. */
export async function oauth(db: Kysely<unknown>) {
  await sql`
    alter table apps
      -- With an API key, or with OAuth: for a user, or as a system without one.
      add column access text not null default 'key' check (access in ('key', 'user', 'system')),
      -- Where a user goes back to, with OAuth.
      add column return_addresses text[] not null default '{}',
      -- An app on a phone or in a browser cannot keep one safe.
      add column has_secret boolean not null default true,
      add check (has_secret or access = 'user')`.execute(db);

  // Better Auth reads the apps from here, so they are only in one place. The secrets are in app_keys.
  await sql`
    create view oauth_clients as
    select id, id::text as client_id, name,
      case when has_secret then id::text end as client_secret,
      coalesce(expires_at <= now(), false) as disabled,
      case when has_secret then 'client_secret_basic' else 'none' end as token_endpoint_auth_method,
      to_jsonb(return_addresses) as redirect_uris,
      case access when 'user' then '["authorization_code", "refresh_token"]'::jsonb
        else '["client_credentials"]' end as grant_types,
      case access when 'user' then '["api", "offline_access"]'::jsonb else '["api"]' end as scopes,
      case access when 'system' then '["api"]'::jsonb end as client_credentials_scopes
    from apps where access <> 'key'`.execute(db);

  // Who allowed which app. Without it, no token of that user works.
  await sql`
    create table oauth_consents (
      id uuid primary key default uuidv7(),
      client_id uuid not null references apps on delete cascade,
      user_id uuid not null references users on delete cascade,
      reference_id text,
      scopes jsonb not null,
      resources jsonb,
      requested_user_info_claims jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      last_used_at timestamptz,
      unique (client_id, user_id)
    )`.execute(db);
  await sql`create index oauth_consents_user on oauth_consents (user_id)`.execute(db);

  // Only hashes, as with keys.
  await sql`
    create table oauth_refresh_tokens (
      id uuid primary key default uuidv7(),
      token text not null unique,
      client_id uuid not null references apps on delete cascade,
      user_id uuid not null references users on delete cascade,
      session_id uuid references user_sessions on delete set null,
      reference_id text,
      authorization_code_id text,
      scopes jsonb not null,
      resources jsonb,
      requested_user_info_claims jsonb,
      confirmation jsonb,
      auth_time timestamptz,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      revoked timestamptz,
      rotated_at timestamptz,
      rotation_replay_response text,
      rotation_replay_expires_at timestamptz
    )`.execute(db);
  await sql`
    create table oauth_access_tokens (
      id uuid primary key default uuidv7(),
      token text not null unique,
      client_id uuid not null references apps on delete cascade,
      user_id uuid references users on delete cascade,
      session_id uuid references user_sessions on delete set null,
      refresh_id uuid references oauth_refresh_tokens on delete cascade,
      reference_id text,
      authorization_code_id text,
      scopes jsonb not null,
      resources jsonb,
      requested_user_info_claims jsonb,
      confirmation jsonb,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      revoked timestamptz
    )`.execute(db);
  for (const table of ['oauth_refresh_tokens', 'oauth_access_tokens']) {
    for (const column of ['client_id', 'user_id', 'session_id', 'authorization_code_id']) {
      await sql`create index on ${sql.ref(table)} (${sql.ref(column)})`.execute(db);
    }
  }
  await sql`create index on oauth_access_tokens (refresh_id)`.execute(db);
}
