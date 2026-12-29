import { sql, type Kysely } from 'kysely';

export async function emails(db: Kysely<unknown>) {
  await sql`
    create table emails (
      id uuid primary key default uuidv7(),
      -- For the people who work with it. Readers never see it.
      name text not null,
      -- What people work on, see email-content.ts.
      draft jsonb not null,
      -- Another one after every save, so nobody saves over the work of someone else.
      revision text not null,
      -- The revision that became the newest version, to know whether there is something new since.
      published_revision text,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      changed_by uuid references users on delete set null,
      changed_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on emails (created_by)`.execute(db);
  await sql`create index on emails (changed_by)`.execute(db);

  // What was sent to someone later points to a row here, which also keeps the email from being
  // deleted. The name of the maker is copied, so it stays when that person is deleted.
  await sql`
    create table email_versions (
      id uuid primary key default uuidv7(),
      email_id uuid not null references emails on delete cascade,
      number integer not null,
      content jsonb not null,
      html jsonb not null,
      plain jsonb not null,
      note text not null default '',
      maker_id uuid,
      maker_name text not null,
      created_at timestamptz not null default now(),
      unique (email_id, number)
    )`.execute(db);

  // Also for whoever works in the database by hand. Deleting the whole email is possible.
  await sql`
    create function keep_email_version() returns trigger language plpgsql as $$
    begin
      if tg_op = 'DELETE' and not exists (select from emails where id = old.email_id) then
        return old;
      end if;
      raise exception 'A published version of an email never changes.';
    end $$`.execute(db);
  await sql`
    create trigger keep_email_version before update or delete on email_versions
    for each row execute function keep_email_version()`.execute(db);
}
