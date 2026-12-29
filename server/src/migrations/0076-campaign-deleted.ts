import { sql, type Kysely } from 'kysely';

export async function campaignDeleted(db: Kysely<unknown>) {
  // How many runs did each step before a step of the campaign deleted the contact. Their runs are gone
  // with the contact, so nobody can see who it was.
  await sql`
    create table campaign_deleted_steps (
      version_id uuid not null references campaign_versions on delete cascade,
      step text not null,
      -- Empty for a step without paths.
      path text not null default '',
      runs integer not null,
      primary key (version_id, step, path)
    )`.execute(db);
}
