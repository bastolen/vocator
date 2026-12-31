import { CamelCasePlugin, Kysely, PostgresDialect, sql } from 'kysely';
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
function open(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  pool.on('error', (error) => console.error('Lost a database connection:', error.message));
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    plugins: [new CamelCasePlugin({ maintainNestedObjectKeys: true })],
  });
}

/**
 * Transactions have connections of their own. Otherwise they can use all of them, and wait forever when
 * each needs one more for a query outside the transaction. A transaction inside another one can still do
 * that, so never start one there.
 */
export function connect(connectionString: string) {
  const db = open(connectionString);
  const transactions = open(connectionString);
  const destroy = db.destroy.bind(db);
  return Object.assign(db, {
    transaction: () => transactions.transaction(),
    destroy: async () => {
      await Promise.all([destroy(), transactions.destroy()]);
    },
  });
}

export const sayChanges = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

/** What is different between the tables in the database and what this version of the code needs. */
export async function compareTables(
  db: Kysely<Database>,
  table: string,
  migrations: Migrations,
): Promise<'same' | 'empty' | 'older' | 'newer'> {
  const { rows } = await sql<{ found: boolean }>`
    select to_regclass(${table}) is not null as found`.execute(db);
  const had = rows[0]?.found
    ? (await sql<{ name: string }>`select name from ${sql.table(table)}`.execute(db)).rows
    : [];
  const names = Object.keys(migrations);
  if (had.some(({ name }) => !names.includes(name))) {
    return 'newer';
  }
  if (had.length === names.length) {
    return 'same';
  }
  return had.length ? 'older' : 'empty';
}

/**
 * Runs the migrations that this database has not had yet, all or nothing, and gives how many. The names of
 * the ones it had are kept in `table`. When it runs twice at the same time, the second waits for the first.
 */
export async function migrate(db: Kysely<Database>, table: string, migrations: Migrations) {
  const steps = Object.entries(migrations).map(([name, up]) => [name, { up }] as const);
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => Object.fromEntries(steps) },
    migrationTableName: table,
    migrationLockTableName: `${table}_lock`,
  });
  const { error, results = [] } = await migrator.migrateToLatest();
  if (error) {
    throw error instanceof Error ? error : new Error('The migrations failed.', { cause: error });
  }
  return results.length;
}
