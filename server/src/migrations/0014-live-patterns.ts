import { sql, type Kysely } from 'kysely';

/** A normal pattern has a draft and a live version too. What there is now, is live. */
export async function livePatterns(db: Kysely<unknown>) {
  await sql`alter table patterns drop constraint patterns_check`.execute(db);
  await sql`
    update patterns set published = draft, published_revision = revision where not synced`.execute(
    db,
  );
  await sql`
    insert into pattern_pictures (pattern_id, picture_id)
    select patterns.id, pictures.id from patterns
    join pictures on published::text like '%' || pictures.id || '%'
    where not synced and deleted_at is null`.execute(db);
}
