import { sql, type Kysely } from 'kysely';

export async function emailResults(db: Kysely<unknown>) {
  await sql`
    alter table sent_emails
      -- Whether its links go through Vocator, and how opens count. Empty is not at all.
      add follows_clicks boolean not null default false,
      add opens text check (opens in ('person', 'totals')),
      -- Only when opens count per person.
      add opened_at timestamptz,
      -- When this person unsubscribed with the link in this email.
      add unsubscribed_at timestamptz`.execute(db);
  await sql`
    update sent_emails set unsubscribed_at = events.at
    from (
      select details #>> '{email,sent}' as sent, max(at) as at from contact_events
      where kind = 'contact.unsubscribed' and details #>> '{email,sent}' is not null
      group by 1
    ) events, contacts
    where sent_emails.id::text = events.sent and contacts.id = contact_id
      and contacts.unsubscribed_at is not null`.execute(db);
  await sql`
    create table email_clicks (
      id uuid primary key default uuidv7(),
      sent_id uuid not null references sent_emails on delete cascade,
      -- The place of the link in the email, and its address with the merge tags still in it.
      number integer not null,
      link text not null,
      at timestamptz not null default now(),
      -- A program that checks links did it, so it is in none of the numbers.
      automatic boolean not null default false
    )`.execute(db);
  await sql`create index on email_clicks (sent_id, at)`.execute(db);
  // How many people opened an email for the first time in an hour. There is nothing in it about who.
  await sql`
    create table email_opens (
      email_id uuid not null references emails on delete cascade,
      broadcast_id uuid references broadcasts on delete cascade,
      hour timestamptz not null,
      opens integer not null,
      unique nulls not distinct (email_id, broadcast_id, hour)
    )`.execute(db);
  // One for each email whose opens only count in the totals. It goes away with the first open, and
  // nothing says whose it was.
  await sql`
    create table email_open_codes (
      code text primary key,
      email_id uuid not null references emails on delete cascade,
      broadcast_id uuid references broadcasts on delete cascade,
      day date not null default current_date
    )`.execute(db);
  await sql`create index on email_open_codes (day)`.execute(db);
}
