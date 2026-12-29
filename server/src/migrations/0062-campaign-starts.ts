import { sql, type Kysely } from 'kysely';

export async function campaignStarts(db: Kysely<unknown>) {
  // Someone who joins a segment or is added by hand also waits here for the command.
  await sql`
    alter table campaign_kept_starts
      -- The colleague who added this person by hand.
      add user_id uuid references users on delete set null`.execute(db);
  await sql`create index on campaign_kept_starts (user_id)`.execute(db);
  // An update of a segment looks for the campaigns that start with it.
  await sql`create index on campaign_versions ((content #>> '{start,segment}'))`.execute(db);
}
