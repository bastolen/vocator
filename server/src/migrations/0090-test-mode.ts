import { sql, type Kysely } from 'kysely';

export async function testMode(db: Kysely<unknown>) {
  // Who could get email when a broadcast started in test mode. It stays a test until its end.
  await sql`alter table broadcasts add test_addresses text[]`.execute(db);
}
