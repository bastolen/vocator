import { sql, type Kysely } from 'kysely';

export async function liveLinkFixes(db: Kysely<unknown>) {
  // Whether the draft kept the old address. The next version of it then opens the new one too. When it
  // did not, and the old address comes back later, someone wrote it there again.
  await sql`alter table email_link_fixes add in_draft boolean not null default true`.execute(db);
}
