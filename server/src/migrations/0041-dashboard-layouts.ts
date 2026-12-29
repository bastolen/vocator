import { sql, type Kysely } from 'kysely';

export async function dashboardLayouts(db: Kysely<unknown>) {
  // Only for people who arranged their dashboard. The others follow the default one.
  await sql`
    create table dashboard_layouts (
      user_id uuid primary key references users on delete cascade,
      -- The ids of the parts in each column. One that is not there now keeps its place, for example
      -- of a plugin that is off.
      columns jsonb not null,
      -- The parts that this person could choose from before. Others are new.
      known text[] not null
    )`.execute(db);
}
