import { sql, type Kysely } from 'kysely';

export async function showDot(db: Kysely<unknown>) {
  // Whether someone wants to see Dot in the setup and in empty lists.
  await sql`alter table users add show_dot boolean not null default true`.execute(db);
}
