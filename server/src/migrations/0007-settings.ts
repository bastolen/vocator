import { sql, type Kysely } from 'kysely';

export async function settings(db: Kysely<unknown>) {
  // What administrators set in Vocator itself: one row for each page of the settings.
  await sql`
    create table settings (
      name text primary key,
      value jsonb not null,
      -- Goes up with every change, so nobody overwrites the change of someone else.
      version integer not null default 1
    )`.execute(db);
  // See addresses.ts. Without this row nobody gets in, so it has to be there from the start.
  await sql`
    insert into settings (name, value)
    values ('addresses', '{"on": false, "source": "x-forwarded-for", "allowed": []}')`.execute(db);
}
