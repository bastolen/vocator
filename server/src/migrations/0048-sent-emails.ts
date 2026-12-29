import { sql, type Kysely } from 'kysely';

export async function sentEmails(db: Kysely<unknown>) {
  await sql`
    create table sent_emails (
      id uuid primary key default uuidv7(),
      -- Nothing about a person stays after someone deletes the contact.
      contact_id uuid not null references contacts on delete cascade,
      -- What was sent stays when someone deletes the email. The name and the number are copies.
      email_id uuid references emails on delete set null,
      name text not null,
      version integer,
      -- What this person got: the finished HTML, the subject, and the values that were filled in.
      html_id uuid references email_html,
      subject jsonb,
      filled jsonb not null default '{}' check (jsonb_typeof(filled) = 'object'),
      address text,
      -- For the link to the email in a browser. Nobody can guess it.
      code text not null unique,
      -- What sent it, such as a person or a plugin.
      source jsonb not null check (source ? 'type'),
      -- The same request twice sends one email.
      once text unique,
      status text not null default 'waiting'
        check (status in ('waiting', 'sending', 'sent', 'failed', 'held', 'unclear')),
      problem text,
      created_at timestamptz not null default now(),
      tries integer not null default 0,
      -- When it is the turn of an email that waits.
      try_at timestamptz not null default now(),
      -- When the last try began, so a server that stopped halfway is noticed.
      started_at timestamptz,
      ended_at timestamptz
    )`.execute(db);
  await sql`create index on sent_emails (contact_id)`.execute(db);
  await sql`create index on sent_emails (email_id)`.execute(db);
  await sql`create index on sent_emails (html_id)`.execute(db);
  await sql`create index on sent_emails (try_at) where status = 'waiting'`.execute(db);
  await sql`create index on sent_emails (started_at) where status = 'sending'`.execute(db);
}
