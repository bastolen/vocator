import { sql, type Kysely } from 'kysely';

export async function saferLogin(db: Kysely<unknown>) {
  // It only held the key that signs the cookies, which is now the setting SECRET.
  await sql`drop table settings`.execute(db);

  // When someone last gave their password in this session.
  await sql`alter table user_sessions add column confirmed_at timestamptz not null default now()`.execute(
    db,
  );

  // Wrong passwords per account, see attempts.ts.
  await sql`
    create table login_attempts (
      email text primary key,
      attempts integer not null default 1,
      next_at timestamptz not null default now()
    )`.execute(db);

  // Requests per visitor address. This table belongs to Better Auth.
  await sql`
    create table rate_limits (
      id uuid primary key default uuidv7(),
      key text not null unique,
      count integer not null,
      last_request bigint not null
    )`.execute(db);
}
