import { sql, type Kysely } from 'kysely';

export async function pluginThemes(db: Kysely<unknown>) {
  await sql`
    -- The plugin that brought it and its folder there, such as hello:harbor. Empty for an upload.
    alter table themes add column plugin text`.execute(db);
  await sql`create unique index on themes (plugin)`.execute(db);
}
