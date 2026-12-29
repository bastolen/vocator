import { sql, type Kysely } from 'kysely';

export async function patterns(db: Kysely<unknown>) {
  await finishedHtml(db);

  await sql`
    create table patterns (
      id uuid primary key default uuidv7(),
      name text not null,
      -- An email points to a synced pattern. Of a normal one, it gets the blocks themselves.
      synced boolean not null,
      -- What people work on, see PatternContent in email-content.ts.
      draft jsonb not null,
      revision text not null,
      -- What emails show, and the revision that it came from. Only a synced pattern has it.
      published jsonb,
      published_revision text,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      changed_by uuid references users on delete set null,
      changed_at timestamptz not null default now(),
      -- Nobody can choose it any more, but what pointed to it still finds its blocks.
      deleted_at timestamptz,
      check (synced = (published is not null))
    )`.execute(db);
  await sql`create index on patterns (created_by)`.execute(db);
  await sql`create index on patterns (changed_by)`.execute(db);

  // Which pictures a published pattern needs. PostgreSQL refuses to delete those.
  await sql`
    create table pattern_pictures (
      pattern_id uuid not null references patterns on delete cascade,
      picture_id uuid not null references pictures on delete restrict,
      primary key (pattern_id, picture_id)
    )`.execute(db);
  await sql`create index on pattern_pictures (picture_id)`.execute(db);
}

/** Takes the finished HTML out of the versions, because one version can get newer HTML later. */
async function finishedHtml(db: Kysely<unknown>) {
  await sql`
    create table email_html (
      id uuid primary key default uuidv7(),
      -- Of both the HTML and the plain text, so the same is never stored twice.
      hash bytea not null unique,
      html jsonb not null,
      plain jsonb not null,
      created_at timestamptz not null default now()
    )`.execute(db);
  // All the HTML that a version had. The newest one is what people get now.
  await sql`
    create table email_version_html (
      id bigint generated always as identity primary key,
      version_id uuid not null references email_versions on delete cascade,
      html_id uuid not null references email_html on delete restrict,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on email_version_html (version_id, id)`.execute(db);
  await sql`create index on email_version_html (html_id)`.execute(db);

  // The same hash as in finished-html.ts.
  await sql`
    insert into email_html (hash, html, plain, created_at)
    select distinct on (hash) sha256(convert_to(jsonb_build_array(html, plain)::text, 'UTF8')) as hash,
      html, plain, created_at
    from email_versions order by hash, created_at`.execute(db);
  await sql`
    insert into email_version_html (version_id, html_id, created_at)
    select version.id, made.id, version.created_at from email_versions version
    join email_html made
      on made.hash = sha256(convert_to(jsonb_build_array(version.html, version.plain)::text, 'UTF8'))
    order by version.id`.execute(db);
  await sql`alter table email_versions drop column html, drop column plain`.execute(db);

  // Every email that someone got points to its HTML later, so that always shows what they got.
  await sql`
    create function keep_email_html() returns trigger language plpgsql as $$
    begin
      raise exception 'Finished HTML never changes. Add another one.';
    end $$`.execute(db);
  for (const table of ['email_html', 'email_version_html']) {
    await sql`
      create trigger keep_email_html before update on ${sql.id(table)}
      for each row execute function keep_email_html()`.execute(db);
  }
}
