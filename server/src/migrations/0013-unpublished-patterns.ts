import { sql, type Kysely } from 'kysely';

/** A synced pattern can start empty now, and nothing shows it until someone publishes it. */
export async function unpublishedPatterns(db: Kysely<unknown>) {
  await sql`
    alter table patterns
      drop constraint patterns_check,
      add constraint patterns_check check (synced or published is null)`.execute(db);
}
