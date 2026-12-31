import { sql, type Kysely } from 'kysely';

export async function linkFixes(db: Kysely<unknown>) {
  // Finished HTML never changes and emails can share it, so a new address for a link stands beside it.
  await sql`
    create table email_link_fixes (
      email_id uuid not null references emails on delete cascade,
      html_id uuid not null references email_html on delete cascade,
      -- The place of the link in the HTML.
      number integer not null,
      -- The address in the email and the new one, with the merge tags still in them.
      link text not null,
      address text not null,
      user_id uuid references users on delete set null,
      -- Who fixed it. The name of a plugin when nobody did it by hand.
      name text not null,
      at timestamptz not null default now(),
      primary key (email_id, html_id, number)
    )`.execute(db);
  await sql`create index on email_link_fixes (html_id)`.execute(db);
  await sql`create index on email_link_fixes (user_id)`.execute(db);
  // The address that a click really opened. Empty when it was the one in the email.
  await sql`alter table email_clicks add opened text`.execute(db);
}
