import { sql, type Kysely } from 'kysely';

export async function people(db: Kysely<unknown>) {
  await sql`alter table roles add column description text not null default ''`.execute(db);
  await sql`
    alter table users
      add column invited_by uuid references users on delete set null,
      add column invited_at timestamptz,
      add column last_seen_at timestamptz`.execute(db);
  await sql`create index on users (invited_by)`.execute(db);
}
