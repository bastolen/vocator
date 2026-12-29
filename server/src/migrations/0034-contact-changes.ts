import { sql, type Kysely } from 'kysely';

/** For other systems, which ask who changed since a moment, in this order. */
export async function contactChanges(db: Kysely<unknown>) {
  await sql`create index contacts_changed on contacts (changed_at, id) where known`.execute(db);
}
