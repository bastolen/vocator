import { sql, type Kysely } from 'kysely';

export async function campaignWaits(db: Kysely<unknown>) {
  // What happened in a plugin during a run that has a step for it. Vocator finds everything else that
  // people wait for in its own tables, such as a click or an entry.
  await sql`
    create table campaign_run_events (
      run_id uuid not null references campaign_runs on delete cascade,
      -- Such as shop:ordered.
      start text not null,
      once text not null,
      values jsonb not null default '{}',
      at timestamptz not null default clock_timestamp(),
      primary key (run_id, start, once)
    )`.execute(db);
}
