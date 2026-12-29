import { sql, type Kysely } from 'kysely';

/** Two templates with the same name would look the same in a list. Those of a theme have its name. */
export async function templateNames(db: Kysely<unknown>) {
  await sql`create unique index on email_templates (lower(name)) where theme_id is null`.execute(
    db,
  );
}
