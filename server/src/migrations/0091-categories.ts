import { sql, type Kysely } from 'kysely';

export async function categories(db: Kysely<unknown>) {
  await sql`
    create table categories (
      id uuid primary key default uuidv7(),
      name text not null check (name <> ''),
      description text not null default '',
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create unique index on categories (lower(name))`.execute(db);
  await sql`create index on categories (created_by)`.execute(db);

  await sql`
    create table category_items (
      category_id uuid not null references categories on delete cascade,
      -- Such as emails, or webshop:products for a plugin.
      kind text not null,
      -- Text, because plugins choose their own ids.
      item_id text not null,
      added_at timestamptz not null default now(),
      primary key (kind, item_id, category_id)
    )`.execute(db);
  await sql`create index on category_items (category_id)`.execute(db);

  // An item can be of any table, so there is no reference that does this.
  await sql`
    create function forget_category_items() returns trigger language plpgsql as $$
      begin
        delete from category_items where kind = tg_table_name and item_id = old.id::text;
        return null;
      end $$`.execute(db);
  for (const table of ['segments', 'campaigns', 'emails', 'forms', 'pages']) {
    await sql`
      create trigger forget_category_items after delete on ${sql.table(table)}
      for each row execute function forget_category_items()`.execute(db);
  }
}
