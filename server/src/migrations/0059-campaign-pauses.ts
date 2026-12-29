import { sql, type Kysely } from 'kysely';

export async function campaignPauses(db: Kysely<unknown>) {
  await sql`
    alter table campaigns
      add paused_at timestamptz,
      -- Nobody when Vocator did it, and then this says at which step too many runs failed.
      add paused_by uuid references users on delete set null,
      add pause_reason jsonb,
      -- Whoever put it live still has to get the email about that.
      add pause_untold boolean not null default false,
      add continued_at timestamptz,
      -- A version that goes live by itself, and whether the runs of older ones end then.
      add planned_version uuid references campaign_versions on delete set null,
      add planned_for timestamptz,
      add planned_end_older boolean not null default false`.execute(db);
  await sql`create index on campaigns (paused_by)`.execute(db);
  await sql`create index on campaigns (planned_version)`.execute(db);
  await sql`
    alter table campaign_versions
      -- After this, nobody new starts.
      add ends_at timestamptz,
      -- Of the browser of whoever put it live, for an email.
      add language text`.execute(db);
  await sql`
    alter table campaign_runs
      -- The last time that the step where it is now did not work.
      add failed_at timestamptz,
      -- Someone said that it has to go on without this step.
      add skip boolean not null default false`.execute(db);
  await sql`
    create index on campaign_runs (version_id, step, failed_at)
    where failed_at is not null and ended_at is null`.execute(db);
  await sql`create index on campaign_run_steps (step, at)`.execute(db);
  // What would have started a run during a pause.
  await sql`
    create table campaign_kept_starts (
      id uuid primary key default uuidv7(),
      campaign_id uuid not null references campaigns on delete cascade,
      contact_id uuid not null references contacts on delete cascade,
      context jsonb not null,
      once text not null,
      at timestamptz not null default clock_timestamp(),
      unique (campaign_id, once)
    )`.execute(db);
  await sql`create index on campaign_kept_starts (contact_id)`.execute(db);
}
