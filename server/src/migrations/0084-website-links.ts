import { sql, type Kysely } from 'kysely';

export async function websiteLinks(db: Kysely<unknown>) {
  await sql`
    -- A link from one website to another has a code too. It belongs to the browser that clicked on it.
    alter table visitor_codes
      add column browser_id uuid references website_browsers on delete cascade`.execute(db);
  await sql`
    create index on visitor_codes (browser_id) where browser_id is not null`.execute(db);
}
