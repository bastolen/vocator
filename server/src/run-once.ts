import type { Database } from '@vocator/plugin-kit/server'
import { sql, type Kysely } from 'kysely'

const group = sql`hashtext('vocator.command')`

/**
 * Does the work of a command, unless the same command is busy already, also on another server with
 * this database. The lock belongs to a connection, so PostgreSQL frees it when that ends, also after a crash.
 * Gives whether it did the work.
 */
export const runOnce = (db: Kysely<Database>, command: string, work: () => Promise<void>) =>
  db.connection().execute(async (connection) => {
    const { rows } = await sql<{ free: boolean }>`
      select pg_try_advisory_lock(${group}, hashtext(${command})) as free`.execute(connection)
    if (!rows[0]!.free) return false
    try {
      await work()
    } finally {
      await sql`select pg_advisory_unlock(${group}, hashtext(${command}))`.execute(connection)
    }
    return true
  })

/** Whether this command is busy now, to show it in the app. */
export async function isRunning(db: Kysely<Database>, command: string) {
  const { rows } = await sql<{ running: boolean }>`
    select exists (
      select from pg_locks where locktype = 'advisory' and granted and objsubid = 2
        and database = (select oid from pg_database where datname = current_database())
        and classid = ${group}::oid and objid = hashtext(${command})::oid
    ) as running`.execute(db)
  return rows[0]!.running
}
