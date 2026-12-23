import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from '@vocator/plugin-kit/server'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { sql, type Kysely } from 'kysely'
import { createAuth } from './auth.ts'
import { createRedirects, isPage } from './redirects.ts'
import { migrate } from './database.ts'
import { fail } from './errors.ts'
import { securityHeaders } from './headers.ts'
import type { SendMail } from './mail.ts'
import { adminOnly, corePermissions, createAllow } from './permissions.ts'
import { importServerPart, listPlugins } from './plugins.ts'
import { rolesRouter } from './roles.ts'
import { usersRouter } from './users.ts'

interface Options {
  db: Kysely<Database>
  /** The address people open Vocator at. */
  publicUrl: string
  /** Whose Vocator this is, for the login screen and the emails. */
  organisation?: string
  /** Signs the login cookies. */
  secret: string
  sendMail?: SendMail
  /** Sees every request first. */
  log?: RequestHandler
  pluginsDir: string
  webDir: string
}

/** What the browser gets to know about a plugin. */
interface PluginInfo {
  packageName: string
  version: string
  id: string
  title: string
  titles: Record<string, string>
  description: string
  permissions: string[]
  error: string | null
  screen: string | null
  style: string | null
}

export async function createApp({
  db,
  publicUrl,
  organisation,
  secret,
  sendMail,
  log,
  pluginsDir,
  webDir,
}: Options) {
  const auth = createAuth({ db, publicUrl, secret, sendMail })
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 'loopback, linklocal, uniquelocal')
  if (log) app.use(log)
  app.use(securityHeaders(publicUrl, webDir))

  // Browsers say which site a change comes from. Refuse other sites, which could abuse a login.
  const { origin } = new URL(publicUrl)
  app.use('/auth/api', (request, _response, next) => {
    const from = request.headers.origin
    if (from && from !== origin && !['GET', 'HEAD'].includes(request.method)) {
      throw fail(403, `Open Vocator at ${publicUrl}. To use another address, set PUBLIC_URL.`)
    }
    next()
  })

  // Only these parts of Better Auth are open. There is no way to sign up.
  app.post(
    [
      '/auth/api/auth/sign-in/email',
      '/auth/api/auth/sign-out',
      '/auth/api/auth/request-password-reset',
    ],
    auth.handler,
  )
  app.post('/auth/api/auth/change-password', auth.requireLogin, auth.handler)
  app.use('/auth/api', express.json())

  app.get('/api/health', async (_request, response) => {
    await sql`select 1`.execute(db)
    response.json({ status: 'ok' })
  })

  // The first thing a browser asks: who am I?
  app.get('/auth/api/session', async (request, response) => {
    const { user, mode = null } = await auth.findUser(request, response)
    const needsSetup = !user && !(await auth.hasUsers())
    response.json({ user, mode, organisation, needsSetup, canEmail: Boolean(sendMail) })
  })

  // For the first visitor of a new Vocator. It refuses everyone after the first user.
  app.post('/auth/api/setup', auth.setUp)

  // For people with a link to choose a password. They are not logged in yet.
  app.post('/auth/api/link', auth.showLink)
  app.post('/auth/api/link/use', auth.usePasswordLink)

  // Everything below is only for people who are logged in.
  app.use(['/auth/api', '/auth/plugin-files'], auth.requireLogin)
  app.post('/auth/api/session/confirm', auth.confirmPassword)
  app.put('/auth/api/account', auth.changeAccount)
  app.put('/auth/api/account/mode', auth.changeMode)

  const installed = listPlugins(pluginsDir)
  const groups = [
    ...corePermissions,
    ...installed.flatMap(({ title, titles, permissions }) =>
      permissions.length ? [{ title, titles, plugin: true, permissions }] : [],
    ),
  ]
  const allow = createAllow(groups)
  app.use(
    '/auth/api/users',
    adminOnly,
    auth.confirmChanges,
    usersRouter({ db, auth, organisation, sendMail }),
  )
  app.use('/auth/api/roles', adminOnly, auth.confirmChanges, rolesRouter(db, groups))

  const plugins: PluginInfo[] = []
  for (const {
    packageName,
    version,
    id,
    title,
    titles,
    description,
    permissions,
    serverFile,
    screenDir,
  } of installed) {
    let error: string | null = null
    if (serverFile) {
      try {
        const start = await importServerPart(serverFile)
        const router = express.Router()
        await start({
          router,
          db,
          allow,
          migrate: (migrations) =>
            migrate(db, `plugin_${id.replaceAll('-', '_')}_migrations`, migrations),
        })
        app.use(`/auth/api/plugins/${id}`, router)
      } catch (cause) {
        // One broken plugin must not stop Vocator, so its error is kept and shown instead.
        error = cause instanceof Error ? cause.message : String(cause)
        console.error(`Plugin ${packageName} did not start.`, cause)
      }
    }
    const files = `/auth/plugin-files/${id}`
    if (screenDir) app.use(files, express.static(screenDir))
    plugins.push({
      packageName,
      version,
      id,
      title,
      titles,
      description,
      permissions: permissions.map(({ key }) => key),
      error,
      screen: screenDir ? `${files}/index.js` : null,
      style: screenDir && existsSync(join(screenDir, 'style.css')) ? `${files}/style.css` : null,
    })
  }
  app.get('/auth/api/plugins', (_request, response) => {
    response.json(plugins)
  })

  // Everyone may load what is in /assets. Files of a build have a hash in their name, so they never
  // change.
  app.use(
    '/assets/build',
    express.static(join(webDir, 'assets/build'), { immutable: true, maxAge: '1y' }),
  )
  app.use(express.static(webDir, { index: false }))
  // What is left after this is a screen, and the browser decides which one to show.
  app.use(createRedirects(auth))

  app.use((request, response) => {
    if (isPage(request)) {
      return response.sendFile(join(webDir, 'index.html'))
    }
    response.status(404).json({ message: 'Not found' })
  })
  app.use(handleError)

  return app
}

const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) return next(error)
  response.locals.problem = error.message
  // Input that does not match its Zod schema. Plugins bring their own Zod, so look at the name.
  if (error.name === 'ZodError') {
    return response
      .status(400)
      .json({ message: 'Check your input.', code: 'check-input', issues: error.issues })
  }
  if (error.status >= 400 && error.status < 500) {
    return response
      .status(error.status)
      .json({ message: error.message, code: error.code, wait: error.wait })
  }
  console.error(error)
  response
    .status(500)
    .json({ message: 'Something went wrong. The log of Vocator says more.', code: 'server-error' })
}
