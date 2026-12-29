import { sql, type Kysely } from 'kysely';

export async function setupSkipped(db: Kysely<unknown>) {
  // The keys of the steps that someone skipped. One of a plugin has its id in front, like `hello:first`.
  await sql`alter table setup add skipped text[] not null default '{}'`.execute(db);
}
