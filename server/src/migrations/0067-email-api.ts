import { sql, type Kysely } from 'kysely';

export async function emailApi(db: Kysely<unknown>): Promise<void> {
  // What an app sent along for the merge tags. It is only here until the email went out.
  await sql`alter table sent_emails add data jsonb not null default '{}'`.execute(db);
  // The app that started it, with its name of that time.
  await sql`alter table broadcasts add app jsonb`.execute(db);
  // Broadcasts were a part of sending, and have a permission of their own now. Nobody loses anything.
  await sql`
    update roles
    set permissions = permissions || jsonb_build_object('emails.broadcast', permissions -> 'emails.send')
    where permissions ? 'emails.send'`.execute(db);
}
