import { sql, type Kysely } from 'kysely';

export async function themes(db: Kysely<unknown>) {
  await sql`
    create table themes (
      id uuid primary key default uuidv7(),
      name text not null,
      -- What is in theme.json, see theme-file.ts.
      theme jsonb not null,
      css text not null,
      -- As it was uploaded, to download it again.
      file bytea not null,
      -- For new emails. When no theme has it, that is the look of Vocator itself.
      is_default boolean not null default false,
      created_at timestamptz not null default now(),
      changed_by uuid references users on delete set null,
      changed_at timestamptz not null default now(),
      -- Nobody can choose it any more, but the emails that have it keep their look.
      deleted_at timestamptz
    )`.execute(db);
  await sql`create index on themes (changed_by)`.execute(db);
  await sql`create unique index on themes (lower(name)) where deleted_at is null`.execute(db);
  await sql`create unique index on themes (is_default) where is_default`.execute(db);

  await sql`
    create table email_templates (
      id uuid primary key default uuidv7(),
      -- The theme that brought it. Without one, someone saved it from an email.
      theme_id uuid references themes on delete cascade,
      name text not null,
      -- The same as the draft of an email.
      content jsonb not null,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on email_templates (theme_id)`.execute(db);
  await sql`create index on email_templates (created_by)`.execute(db);

  // The theme and its CSS as they were when the version was published. Empty without a theme.
  await sql`alter table email_versions add column theme jsonb`.execute(db);
}
