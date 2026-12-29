import { sql, type Kysely } from 'kysely';

export async function emailChangeRequests(db: Kysely<unknown>) {
  // Only open requests are in here. The activity log says what happened to the others.
  await sql`
    create table email_change_requests (
      id uuid primary key default uuidv7(),
      -- Everyone has one open request at most.
      user_id uuid not null unique references users on delete cascade,
      -- The address that they want.
      email text not null check (email = lower(email)),
      requested_at timestamptz not null default now()
    )`.execute(db);

  // A request is of no use any more once someone has another address or is switched off, whatever did
  // that. Approving one changes the address, so that ends here too.
  await sql`
    create function end_email_change_request() returns trigger language plpgsql as $$
    begin
      delete from email_change_requests where user_id = new.id;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger users_end_email_change_request after update of email, active on users
      for each row when (old.email <> new.email or not new.active)
      execute function end_email_change_request()`.execute(db);
}
