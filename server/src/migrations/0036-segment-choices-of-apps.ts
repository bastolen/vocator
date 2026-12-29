import { sql, type Kysely } from 'kysely';

/** An app can add people to a segment too. Its name stays here when someone deletes the app. */
export async function segmentChoicesOfApps(db: Kysely<unknown>) {
  await sql`alter table segment_choices add column chosen_app jsonb`.execute(db);
}
