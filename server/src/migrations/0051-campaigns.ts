import { sql, type Kysely } from 'kysely';

export async function campaigns(db: Kysely<unknown>) {
  await sql`
    create table campaigns (
      id uuid primary key default uuidv7(),
      name text not null,
      -- What people work on, see campaign-content.ts.
      draft jsonb not null,
      revision text not null,
      created_by uuid references users on delete set null,
      created_at timestamptz not null default now(),
      changed_by uuid references users on delete set null,
      changed_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on campaigns (created_by)`.execute(db);
  await sql`create index on campaigns (changed_by)`.execute(db);
}
