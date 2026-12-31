import { sql, type Kysely } from 'kysely';

export async function entryReasons(db: Kysely<unknown>) {
  await sql`
    alter table form_entries
      -- By the name of the question: 'unknown', 'shared' or 'other-contact'. Without one, the contact
      -- field could not take the answer.
      add column why_not_kept jsonb not null default '{}'`.execute(db);
}
