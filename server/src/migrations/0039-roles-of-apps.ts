import { sql, type Kysely } from 'kysely';

/** Which roles an app can give to users. An app without any only sees them. */
export async function rolesOfApps(db: Kysely<unknown>) {
  await sql`
    create table app_roles (
      app_id uuid not null references apps on delete cascade,
      role_id uuid not null references roles on delete cascade,
      primary key (app_id, role_id)
    )`.execute(db);
  await sql`create index app_roles_role on app_roles (role_id)`.execute(db);
}
