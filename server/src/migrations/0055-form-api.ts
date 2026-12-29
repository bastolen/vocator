import { sql, type Kysely } from 'kysely';

export async function formApi(db: Kysely<unknown>) {
  // The app that sent the entry through the API. Its name stays when someone deletes the app.
  await sql`alter table form_entries add app jsonb`.execute(db);
}
