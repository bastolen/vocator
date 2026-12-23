import type { RequestHandler } from 'express'
import { checkActivityDays, forgetActivity } from './activity.ts'
import { createApp } from './app.ts'
import { config } from './config.ts'
import { connect, migrate } from './database.ts'
import { createMailer, type SendMail } from './mail.ts'
import { migrations } from './migrations/index.ts'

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
  /** Instead of the mail server from the settings. */
  sendMail?: SendMail
  /** Sees every request first. */
  log?: RequestHandler
  /** The folder with the screens. */
  webDir?: string
}

export async function start({ sendMail, log, webDir = config.webDir }: Options = {}) {
  const { activityDays } = config
  checkActivityDays(activityDays)
  const db = await openDatabase()
  await db.deleteFrom('userSessions').where('expiresAt', '<', new Date()).execute()
  await forgetActivity(db, activityDays)
  const cleaning = setInterval(
    () =>
      forgetActivity(db, activityDays).catch((error) =>
        console.error('Could not delete old entries of the activity log.', error),
      ),
    60 * 60 * 1000,
  )

  sendMail ??= createMailer(config.smtpUrl, config.mailFrom)
  const app = await createApp({ ...config, db, sendMail, log, webDir })
  const server = app.listen(config.port, config.host, (error) => {
    if (error) throw error
    console.log(`Vocator is running. Open ${config.publicUrl}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      clearInterval(cleaning)
      server.close(() => db.destroy())
    })
  }
}
