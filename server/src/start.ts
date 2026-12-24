import type { RequestHandler } from 'express'
import { checkActivityDays, forgetActivity } from './activity.ts'
import { createApp } from './app.ts'
import { keepWorking } from './background.ts'
import { forgetBulkChanges } from './bulk-changes.ts'
import { config } from './config.ts'
import { eraseOldFields } from './contact-fields.ts'
import { connect, migrate } from './database.ts'
import { forgetOldImports } from './imports.ts'
import type { SendMail } from './mail.ts'
import { migrations } from './migrations/index.ts'
import type { Env } from './settings.ts'

/** Connects to the database and brings its tables up to date. */
export async function openDatabase() {
  if (!config.databaseUrl) {
    throw new Error(
      'Set DATABASE_URL to the address of a PostgreSQL database, such as postgres://name:password@localhost:5432/vocator',
    )
  }
  const db = connect(config.databaseUrl)
  await migrate(db, 'migrations', migrations)
  return db
}

interface Options {
  env?: Env
  /** For when no mail server is set. */
  sendMail?: SendMail
  /** Sees every request first. */
  log?: RequestHandler
  /** The folder with the screens. */
  webDir?: string
  /** What the names of the cookies start with. */
  cookiePrefix?: string
}

export async function start(options: Options = {}) {
  const { env, sendMail, log, webDir = config.webDir, cookiePrefix } = options
  const { activityDays } = config
  checkActivityDays(activityDays)
  const db = await openDatabase()
  await db.deleteFrom('userSessions').where('expiresAt', '<', new Date()).execute()
  await forgetActivity(db, activityDays)
  await eraseOldFields(db)
  await forgetBulkChanges(db)
  await forgetOldImports(db)
  const cleaning = setInterval(
    () => {
      forgetActivity(db, activityDays).catch((error) =>
        console.error('Could not delete old entries of the activity log.', error),
      )
      eraseOldFields(db).catch((error) =>
        console.error('Could not erase the values of deleted contact fields.', error),
      )
      forgetBulkChanges(db).catch((error) =>
        console.error('Could not delete old changes of many contacts.', error),
      )
      forgetOldImports(db).catch((error) =>
        console.error('Could not delete the rows of old imports.', error),
      )
    },
    60 * 60 * 1000,
  )

  const given = { ...config, ...(env && { env }), db, sendMail, log, webDir, cookiePrefix }
  const app = await createApp(given)
  await app.bulk.resume()
  const working = [
    keepWorking(app.checkContacts, 'Could not look for duplicate contacts.'),
    // Someone looks at the screen of an import, so it starts soon.
    keepWorking(app.importContacts, 'Could not go on with an import.', 1000),
  ]
  const server = app.listen(config.port, config.host, (error) => {
    if (error) throw error
    console.log(`Vocator is running. Open ${config.publicUrl}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      clearInterval(cleaning)
      const stopped = Promise.all([...working.map((one) => one.stop()), app.bulk.stop()])
      server.close(() => void stopped.then(() => db.destroy()))
    })
  }
}
