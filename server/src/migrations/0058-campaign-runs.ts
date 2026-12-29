import { sql, type Kysely } from 'kysely';

export async function campaignRuns(db: Kysely<unknown>) {
  await sql`
    create table campaign_versions (
      id uuid primary key default uuidv7(),
      campaign_id uuid not null references campaigns on delete cascade,
      number integer not null,
      -- What was live, see campaign-content.ts. It never changes.
      content jsonb not null,
      -- The emails, forms, segments and fields that it needs. Nobody can delete those meanwhile.
      uses jsonb not null default '[]',
      -- The name stays when someone deletes the account.
      live_by uuid references users on delete set null,
      live_by_name text,
      live_at timestamptz not null default now(),
      -- Runs of contacts that are gone. Only how many there were stays.
      gone integer not null default 0,
      unique (campaign_id, number)
    )`.execute(db);
  await sql`create index on campaign_versions (live_by)`.execute(db);
  // The version that new runs get. Without it, nobody starts.
  await sql`
    alter table campaigns
      add live_version uuid references campaign_versions on delete set null,
      add live_revision text,
      add stopped_at timestamptz`.execute(db);
  await sql`create index on campaigns (live_version)`.execute(db);
  await sql`
    create table campaign_runs (
      id uuid primary key default uuidv7(),
      campaign_id uuid not null references campaigns on delete cascade,
      version_id uuid not null references campaign_versions on delete cascade,
      contact_id uuid not null references contacts on delete cascade,
      -- What came with the start. It never changes, also when the entry does or is deleted.
      context jsonb not null default '{}' check (jsonb_typeof(context) = 'object'),
      -- The same start twice gives one run.
      once text,
      started_at timestamptz not null default clock_timestamp(),
      -- The step that comes next, and when. Without a step, it stays at the end of its path.
      step text,
      due_at timestamptz,
      -- For a step that did not work: how often it was tried, since when, and the last reason.
      tries integer not null default 0,
      failing_since timestamptz,
      problem text,
      -- It stays at this step until someone does something.
      failed boolean not null default false,
      ended_at timestamptz,
      reason text,
      unique (campaign_id, once),
      check ((ended_at is null) = (reason is null))
    )`.execute(db);
  await sql`create index on campaign_runs (version_id)`.execute(db);
  await sql`create index on campaign_runs (contact_id)`.execute(db);
  await sql`create index on campaign_runs (campaign_id, contact_id)`.execute(db);
  await sql`
    create index on campaign_runs (due_at)
    where ended_at is null and not failed and step is not null`.execute(db);
  // What a run did. Each step is in it once, so nothing is done twice.
  await sql`
    create table campaign_run_steps (
      run_id uuid not null references campaign_runs on delete cascade,
      step text not null,
      at timestamptz not null default clock_timestamp(),
      -- The path that it took, and what else there is to say, such as why an email was not sent.
      path text,
      details jsonb not null default '{}',
      primary key (run_id, step)
    )`.execute(db);
  // Without a time zone, a contact has that of Vocator. Someone can have a field with this name already.
  await sql`
    insert into contact_fields (name, title, type, description, group_id, position)
    select 'time_zone', 'Time zone', 'text', 'Such as Europe/Amsterdam.', group_id, position + 1
    from contact_fields where name = 'language'
    on conflict do nothing`.execute(db);
  await sql`
    create function count_gone_runs() returns trigger language plpgsql as $$
    begin
      update campaign_versions set gone = gone + 1 where id = old.version_id;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger count_gone after delete on campaign_runs
    for each row execute function count_gone_runs()`.execute(db);
}
