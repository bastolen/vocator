import { sql, type Kysely } from 'kysely';

export async function binContent(db: Kysely<unknown>) {
  for (const table of ['forms', 'pages', 'campaigns', 'segments']) {
    await sql`alter table ${sql.table(table)} add deleted_at timestamptz`.execute(db);
  }
  // A name and an address are free as soon as what had them is in the bin.
  await sql`drop index segments_lower_idx`.execute(db);
  await sql`
    create unique index on segments (lower(name)) where deleted_at is null`.execute(db);
  await sql`alter table pages drop constraint pages_address_key`.execute(db);
  await sql`create unique index on pages (address) where deleted_at is null`.execute(db);
}
