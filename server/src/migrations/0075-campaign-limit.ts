import { sql, type Kysely } from 'kysely';

export async function campaignLimit(db: Kysely<unknown>) {
  // Until when someone waits at an email because they got enough marketing emails. It is apart from
  // due_at, because a run looks more often than that whether the limit changed.
  await sql`alter table campaign_runs add column full_until timestamptz`.execute(db);
}
