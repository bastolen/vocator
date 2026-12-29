import { sql, type Kysely } from 'kysely';

export async function emailReports(db: Kysely<unknown>) {
  await sql`
    alter table contacts
      -- Vocator unsubscribed them by itself, because the address does not work or they marked an
      -- email as spam. Empty for everyone else.
      add unsubscribed_cause text check (unsubscribed_cause in ('bounce', 'spam')),
      -- The address that does not work. It gets nothing at all, until the contact has another one.
      add bounced_address text,
      add bounced_at timestamptz,
      add bounced_reason text,
      add check (unsubscribed_at is not null or unsubscribed_cause is null),
      add check ((bounced_address is null) = (bounced_at is null)),
      add check (bounced_address is not null or bounced_reason is null)`.execute(db);
  await sql`
    alter table sent_emails
      -- What the mail service calls it, after the name of the service.
      add service_id text,
      add arrived_at timestamptz,
      add bounced_at timestamptz,
      add bounce jsonb,
      add spam_at timestamptz`.execute(db);
  await sql`
    create index sent_emails_service_id on sent_emails (service_id)
    where service_id is not null`.execute(db);
  await sql`
    alter table broadcasts
      -- Someone saw the numbers and continued it, so it does not pause for them again.
      add ignores_reports boolean not null default false,
      -- For the email that says that it paused.
      add language text`.execute(db);
  await sql`
    -- When Vocator told each mail service where its reports go, and when one last came in.
    create table mail_reports (
      service text primary key,
      turned_on_at timestamptz,
      heard_at timestamptz
    )`.execute(db);
}
