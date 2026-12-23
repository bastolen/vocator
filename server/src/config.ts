import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')

// Docker Compose passes the settings on. Without Docker they come straight from the file.
const file = resolve(root, '.env')
if (existsSync(file)) process.loadEnvFile(file)

const port = Number(process.env.PORT || 4000)

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port,
  // The address people open Vocator at. Links in emails start with it.
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
  // Whose Vocator this is, for the login screen and the emails.
  organisation: process.env.ORGANISATION || undefined,
  // Signs the login cookies. Not in the database, so a copy of the database is not enough to log in.
  // Can be several, see secrets.ts.
  secret: process.env.SECRET ?? '',
  // Where to send emails, such as smtp://name:password@smtp.example.com:587
  smtpUrl: process.env.SMTP_URL,
  mailFrom: process.env.MAIL_FROM,
  // After how many days an entry of the activity log is deleted. Only a setting here, because an
  // administrator could otherwise use it to hide something.
  activityDays: Number(process.env.ACTIVITY_DAYS || 31),
  // Docker Compose sets this. Without Docker it has to be in the file.
  databaseUrl: process.env.DATABASE_URL,
  pluginsDir: resolve(process.env.PLUGINS_DIR ?? `${root}/plugins`),
  webDir: `${root}/web/dist`,
}
