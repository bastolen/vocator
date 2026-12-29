import { sql, type Kysely } from 'kysely';

export async function campaignExits(db: Kysely<unknown>) {
  // The place in the list of the rule that ended the run, when one of them is enough.
  await sql`alter table campaign_runs add exit_rule smallint`.execute(db);
}
