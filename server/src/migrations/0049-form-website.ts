import { sql, type Kysely } from 'kysely';

/** Whether a form takes entries from other HTML, and its look. */
export async function formWebsite(db: Kysely<unknown>) {
  await sql`
    alter table forms
      add own_html boolean not null default false,
      -- From the theme as it was then, so visitors keep it when someone replaces the theme.
      add published_look jsonb`.execute(db);
}
