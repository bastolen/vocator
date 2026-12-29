import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { CommandName } from './commands.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    commandRuns: { command: string; startedAt: Date; endedAt: Date | null; failed: boolean };
  }
}

const group = sql`hashtext('vocator.command')`;

/**
 * Does the work of a command, unless the same command is busy already, also on another server with
 * this database. The lock belongs to a connection, so PostgreSQL frees it when that ends, also after a crash.
 * It also saves when the command ran. The work gives whether everything went well.
 */
export const runOnce = (
  db: Kysely<Database>,
  command: CommandName,
  work: () => Promise<boolean>,
): Promise<boolean | 'busy'> =>
  db.connection().execute(async (connection) => {
    const { rows } = await sql<{ free: boolean }>`
      select pg_try_advisory_lock(${group}, hashtext(${command})) as free`.execute(connection);
    if (!sure(rows[0]).free) {
      return 'busy';
    }
    let good = false;
    try {
      await sql`
        insert into command_runs (command, started_at) values (${command}, clock_timestamp())
        on conflict (command) do update
        set started_at = excluded.started_at, ended_at = null, failed = false`.execute(connection);
      good = await work();
      return good;
    } finally {
      await sql`
        update command_runs set ended_at = clock_timestamp(), failed = ${!good}
        where command = ${command}`.execute(connection);
      await sql`select pg_advisory_unlock(${group}, hashtext(${command}))`.execute(connection);
    }
  });

/** The commands that are busy now, to show it in the app. */
export async function runningCommands(db: Kysely<Database>, commands: readonly CommandName[]) {
  const { rows } = await sql<{ command: CommandName }>`
    select command from unnest(${commands}::text[]) command where exists (
      select from pg_locks where locktype = 'advisory' and granted and objsubid = 2
        and database = (select oid from pg_database where datname = current_database())
        and classid = ${group}::oid and objid = hashtext(command)::oid
    )`.execute(db);
  return rows.map(({ command }) => command);
}

export const isRunning = async (db: Kysely<Database>, command: CommandName) =>
  (await runningCommands(db, [command])).length > 0;
