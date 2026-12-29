import { sql, type Kysely } from 'kysely';

/** Empty until someone chooses. */
export async function mode(db: Kysely<unknown>) {
  await sql`
    alter table users add column mode text check (mode in ('device', 'light', 'dark'))`.execute(db);
}
