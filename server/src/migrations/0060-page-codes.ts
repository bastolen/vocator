import { sql, type Kysely } from 'kysely';

export async function pageCodes(db: Kysely<unknown>) {
  // For the links to landing pages in one email. It is not the code of the email itself, because
  // with that one someone can also unsubscribe this person.
  await sql`alter table sent_emails add page_code text unique`.execute(db);
}
