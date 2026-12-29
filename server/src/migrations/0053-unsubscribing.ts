import { sql, type Kysely } from 'kysely';

export async function unsubscribing(db: Kysely<unknown>) {
  // What was there already is marketing, so nobody who unsubscribes gets it by mistake.
  await sql`
    alter table emails add kind text not null default 'marketing'
      check (kind in ('marketing', 'service'))`.execute(db);
  await sql`
    alter table contacts
      -- Gets no marketing any more, only service emails.
      add unsubscribed_at timestamptz,
      add unsubscribed_reason text,
      -- Gets nothing at all.
      add blocked_at timestamptz,
      add blocked_reason text,
      add check (unsubscribed_at is not null or unsubscribed_reason is null),
      add check (blocked_at is not null or blocked_reason is null)`.execute(db);
  await sql`
    alter table sent_emails
      -- A copy, for when someone deletes the email.
      add kind text check (kind in ('marketing', 'service')),
      -- The line to unsubscribe that Vocator added, if it did, with its language.
      add line jsonb`.execute(db);
}
