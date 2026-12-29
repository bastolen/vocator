import { sql, type Kysely } from 'kysely';

export async function campaignTurns(db: Kysely<unknown>) {
  // A step that divides contacts over a few colleagues, each in turn.
  await sql`
    create table campaign_turns (
      campaign_id uuid not null references campaigns on delete cascade,
      -- The id of the step, which stays the same in the next version.
      step text not null,
      -- Who had the last turn. No reference, because the next one also has to be known without them.
      user_id uuid not null,
      primary key (campaign_id, step)
    )`.execute(db);
}
