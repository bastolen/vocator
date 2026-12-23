import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from '@vocator/plugin-kit/server'
import express, { type ErrorRequestHandler } from 'express'
import { sql, type Kysely } from 'kysely'
import { importServerPart, listPlugins } from './plugins.ts'

interface Options {
  db: Kysely<Database>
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
  error: string | null
  screen: string | null
  style: string | null
}

export async function createApp({ db, pluginsDir, webDir }: Options) {
  const app = express()
  app.disable('x-powered-by')
  app.use('/api', express.json())

  app.get('/api/health', async (_request, response) => {
    await sql`select 1`.execute(db)
    response.json({ status: 'ok' })
  })

  const plugins: PluginInfo[] = []
  for (const { packageName, version, id, title, titles, serverFile, screenDir } of listPlugins(pluginsDir)) {
    let error: string | null = null
    if (serverFile) {
      try {
        const start = await importServerPart(serverFile)
        const router = express.Router()
        await start({ router, db })
        app.use(`/api/plugins/${id}`, router)
      } catch (cause) {
        // One broken plugin must not stop Vocator, so its error is kept and shown instead.
        error = cause instanceof Error ? cause.message : String(cause)
        console.error(`Plugin ${packageName} did not start.`, cause)
      }
    }
    const files = `/plugin-files/${id}`
    if (screenDir) app.use(files, express.static(screenDir))
    plugins.push({
      packageName,
      version,
      id,
      title,
      titles,
      error,
      screen: screenDir ? `${files}/index.js` : null,
      style: screenDir && existsSync(join(screenDir, 'style.css')) ? `${files}/style.css` : null,
    })
  }
  app.get('/api/plugins', (_request, response) => {
    response.json(plugins)
  })

  // Files in assets have a hash in their name, so they never change.
  app.use('/assets', express.static(join(webDir, 'assets'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(webDir))

  app.use((request, response) => {
    // Every other address is a screen, and the browser decides which one to show.
    if (request.method === 'GET' && request.headers.accept?.includes('text/html')) {
      return response.sendFile(join(webDir, 'index.html'))
    }
    response.status(404).json({ message: 'Not found' })
  })
  app.use(handleError)

  return app
}

const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) return next(error)
  // Input that does not match its Zod schema. Plugins bring their own Zod, so look at the name.
  if (error.name === 'ZodError') {
    return response.status(400).json({ message: 'Check your input.', issues: error.issues })
  }
  if (error.status >= 400 && error.status < 500) {
    return response.status(error.status).json({ message: error.message })
  }
  console.error(error)
  response.status(500).json({ message: 'Something went wrong. The log of Vocator says more.' })
}
