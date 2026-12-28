import { sql, type Kysely } from 'kysely'

export async function broadcasts(db: Kysely<unknown>) {
  // When the next email may go out, for all servers and commands together.
  await sql`
    create table email_pace (
      one boolean primary key default true check (one),
      next_at timestamptz not null default now()
    )`.execute(db)
  await sql`insert into email_pace default values`.execute(db)
}
