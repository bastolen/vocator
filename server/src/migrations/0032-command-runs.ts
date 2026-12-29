import { sql, type Kysely } from 'kysely';

export async function commandRuns(db: Kysely<unknown>) {
  // The last run of each command. Never what someone typed after its name, because that can be an email
  // address.
  await sql`
    create table command_runs (
      command text primary key,
      started_at timestamptz not null,
      -- Nothing as long as it runs, and also when it crashed.
      ended_at timestamptz,
      failed boolean not null default false
    )`.execute(db);
}
