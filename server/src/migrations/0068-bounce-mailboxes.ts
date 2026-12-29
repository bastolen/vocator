import { sql, type Kysely } from 'kysely';

export async function bounceMailboxes(db: Kysely<unknown>) {
  await sql`
    -- How far Vocator read the mailbox where the emails of a mail service come back. How to log in there
    -- is in settings.
    create table bounce_mailboxes (
      service text primary key,
      since timestamptz not null default now(),
      checked_at timestamptz,
      -- Why it did not work the last time.
      problem text,
      -- What the mail server says about its numbers. With another one, they start again.
      validity text,
      last_uid bigint not null default 0
    )`.execute(db);
}
