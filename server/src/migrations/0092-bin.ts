import { sql, type Kysely } from 'kysely';

export async function bin(db: Kysely<unknown>) {
  // What people deleted and can still restore. The thing itself stays in its own table, with a
  // `deleted_at` there, so a query about it never has to look here.
  await sql`
    create table bin_items (
      -- Such as email, or hello:list for a plugin.
      kind text not null,
      item_id text not null,
      name text not null,
      deleted_at timestamptz not null default now(),
      -- The names are copied, so they stay when that person or that app is deleted.
      user_id uuid references users on delete set null,
      user_name text,
      app text,
      -- Who made it, for a kind that some people may only delete when it is their own.
      owner_id uuid references users on delete set null,
      primary key (kind, item_id)
    )`.execute(db);
  await sql`create index on bin_items (deleted_at)`.execute(db);
  await sql`create index on bin_items (user_id)`.execute(db);
  await sql`create index on bin_items (owner_id)`.execute(db);

  await sql`alter table emails add deleted_at timestamptz`.execute(db);
  await sql`alter table email_templates add deleted_at timestamptz`.execute(db);
  // A name is free as soon as its template is in the bin.
  await sql`drop index email_templates_lower_idx`.execute(db);
  await sql`
    create unique index on email_templates (lower(name))
    where theme_id is null and deleted_at is null`.execute(db);

  // Contact fields that were deleted before there was a bin. The activity log can still know by whom.
  await sql`
    insert into bin_items (kind, item_id, name, deleted_at, user_id, user_name, app)
    select 'field', field.id::text, title, deleted_at, users.id, last.user_name, last.app
    from contact_fields field
    left join lateral (
      select user_id, user_name, details ->> 'app' as app from activity
      where kind = 'field.deleted' and subject_id = field.id
      order by at desc limit 1
    ) last on true
    left join users on users.id = last.user_id
    where deleted_at is not null`.execute(db);
}
