import { sql, type Kysely } from 'kysely';

export async function scores(db: Kysely<unknown>) {
  await sql`
    create table scores (
      id uuid primary key default uuidv7(),
      -- For other systems. It never changes.
      name text not null unique,
      title text not null,
      description text not null default '',
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create unique index on scores (lower(title))`.execute(db);
  await sql`create index on scores (created_by)`.execute(db);

  await sql`
    create table score_levels (
      id uuid primary key default uuidv7(),
      score_id uuid not null references scores on delete cascade,
      title text not null,
      -- From how many points. Empty for the lowest, which has everything below the next one.
      least integer check (least > 0),
      unique nulls not distinct (score_id, least)
    )`.execute(db);

  // Someone without a row has zero points.
  await sql`
    create table contact_scores (
      contact_id uuid not null references contacts on delete cascade,
      score_id uuid not null references scores on delete cascade,
      points integer not null,
      primary key (contact_id, score_id)
    )`.execute(db);
  await sql`create index on contact_scores (score_id, points)`.execute(db);

  // The points at the end of each day on which they changed.
  await sql`
    create table contact_score_days (
      contact_id uuid not null,
      score_id uuid not null,
      day date not null,
      points integer not null,
      primary key (contact_id, score_id, day),
      foreign key (contact_id, score_id) references contact_scores on delete cascade
    )`.execute(db);
  await sql`create index on contact_score_days (day)`.execute(db);

  await sql`alter table contacts add left_out_of_scores_at timestamptz`.execute(db);

  await sql`
    with score as (
      insert into scores (name, title) values ('engagement', 'Engagement') returning id
    )
    insert into score_levels (score_id, title, least)
    select id, title, least
    from score, (values ('Low', null), ('Medium', 20), ('High', 50)) level (title, least)`.execute(
    db,
  );
}
