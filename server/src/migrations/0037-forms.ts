import { sql, type Kysely } from 'kysely';

export async function forms(db: Kysely<unknown>) {
  await sql`
    create table forms (
      id uuid primary key default uuidv7(),
      name text not null,
      -- What people work on, see form-content.ts.
      draft jsonb not null,
      revision text not null,
      -- What visitors get, and the revision that it came from.
      published jsonb,
      published_revision text,
      published_at timestamptz,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      changed_by uuid references users on delete set null,
      changed_at timestamptz not null default now(),
      check ((published is null) = (published_revision is null)),
      check ((published is null) = (published_at is null))
    )`.execute(db);
  await sql`create index on forms (created_by)`.execute(db);
  await sql`create index on forms (changed_by)`.execute(db);

  // Which pictures a published form needs. PostgreSQL refuses to delete those.
  await sql`
    create table form_pictures (
      form_id uuid not null references forms on delete cascade,
      picture_id uuid not null references pictures on delete restrict,
      primary key (form_id, picture_id)
    )`.execute(db);
  await sql`create index on form_pictures (picture_id)`.execute(db);
}
