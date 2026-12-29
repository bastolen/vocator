import { sql, type Kysely } from 'kysely';

export async function setup(db: Kysely<unknown>) {
  await sql`
    create table setup (
      -- There is one setup for everyone, so one row.
      id boolean primary key default true check (id),
      -- Empty while administrators still have to go through the steps.
      finished_at timestamptz
    )`.execute(db);
  // Who already uses Vocator does not get the steps after an update.
  await sql`
    insert into setup (finished_at)
    select case when exists (select from users) then now() end`.execute(db);
}
