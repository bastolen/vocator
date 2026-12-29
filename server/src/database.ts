import { CamelCasePlugin, Kysely, PostgresDialect } from 'kysely';
import { Migrator } from 'kysely/migration';
import pg from 'pg';

import type { Database, Migrations } from '@vocator/plugin-kit/server';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    userLogins: {
      userId: string;
      password: string | null;
      providerId: string;
      accountId: string;
    };
    userSessions: {
      id: string;
      userId: string;
      expiresAt: Date;
      confirmedAt: Date;
      createdAt: Date;
      ipAddress: string | null;
      userAgent: string | null;
      secondStep: string | null;
    };
    userLinks: { value: string };
  }
}

/** Names are `role_id` in PostgreSQL and `roleId` in the code. Kysely translates between them. */
export function connect(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  pool.on('error', (error) => console.error('Lost a database connection:', error.message));
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    plugins: [new CamelCasePlugin({ maintainNestedObjectKeys: true })],
  });
}

/**
 * Runs the migrations that this database has not had yet, all or nothing. The names of the ones
 * it had are kept in `table`. Two copies of Vocator that start together wait for each other.
 */
export async function migrate(db: Kysely<Database>, table: string, migrations: Migrations) {
  const steps = Object.entries(migrations).map(([name, up]) => [name, { up }] as const);
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => Object.fromEntries(steps) },
    migrationTableName: table,
    migrationLockTableName: `${table}_lock`,
  });
  const { error } = await migrator.migrateToLatest();
  if (error) {
    throw error instanceof Error ? error : new Error('The migrations failed.', { cause: error });
  }
}
