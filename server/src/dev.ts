/**
 * Vocator for working on it, which `pnpm dev` starts: with its own database, a line for every
 * request, and emails that stay on this computer. Node.js starts it again after a change.
 */
import { join } from 'node:path'
import { styleText } from 'node:util'
import type { RequestHandler } from 'express'
import { inbox } from './development.ts'
import './development-database.ts'
import { config } from './config.ts'
import type { SendMail } from './mail.ts'
import { check } from './settings.ts'
import { smtp } from './smtp.ts'
import { start } from './start.ts'

const time = () => styleText('dim', new Date().toLocaleTimeString('en-GB'))

/** Writes a line such as "10:31:02 POST /auth/api/users 200 in 34 ms, Noor Bakker". */
const log: RequestHandler = (request, response, next) => {
  const began = performance.now()
  const { method, path } = request
  response.on('finish', () => {
    const { statusCode, locals } = response
    // Vite serves the screens, and only asks for each one whether to redirect.
    if (statusCode < 300 && !/^\/(auth\/(api|plugin-files)|api)\//.test(path)) return
    const status = styleText(statusCode < 400 ? 'green' : 'red', String(statusCode))
    const took = Math.round(performance.now() - began)
    const details = [`in ${took} ms`, request.user?.name, locals.problem].filter(Boolean)
    console.log(`${time()} ${method} ${path} ${status} ${details.join(', ')}`)
  })
  next()
}

// Not as a setting from .env, so the page about email can be tried too.
const { SMTP_URL, MAIL_FROM, ...env } = config.env
const mailpit = check(smtp.settings, { url: SMTP_URL! })
const sendMail: SendMail = async (mail) => {
  await smtp.send(mailpit, { ...mail, from: { name: 'Vocator', address: 'vocator@localhost' } })
  console.log(`${time()} Email to ${mail.to}: "${mail.subject}". Read it at ${inbox}`)
}

// The page as it is before a build, because Vite makes the real one.
await start({ log, env, sendMail, webDir: join(import.meta.dirname, '../../web') })
