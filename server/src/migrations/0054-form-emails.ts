import { sql, type Kysely } from 'kysely';

export async function formEmails(db: Kysely<unknown>) {
  // To count how many replies to forms one address got today.
  await sql`create index on sent_emails (lower(address), created_at)
    where source ->> 'type' = 'form'`.execute(db);
}
