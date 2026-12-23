#!/usr/bin/env node
import type { Database } from '@vocator/plugin-kit/server'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { createApp } from './app.ts'
import { config } from './config.ts'
import { addPlugin, listPlugins, removePlugin } from './plugins.ts'

const help = `Usage:
  vocator start
  vocator plugin list
  vocator plugin add <npm package, .tgz file, folder or URL>
  vocator plugin remove <package name>`

async function start() {
  const pool = new pg.Pool({ connectionString: config.databaseUrl })
  pool.on('error', (error) => console.error('Lost a database connection:', error.message))
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) })

  const app = await createApp({ ...config, db })
  const server = app.listen(config.port, config.host, (error) => {
    if (error) throw error
    console.log(`Vocator is running on http://${config.host}:${config.port}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server.close(() => db.destroy()))
  }
}

async function run([command, action, target]: string[]) {
  if (command === 'start') return start()
  if (command === 'plugin' && action === 'list') {
    for (const { packageName, version, title } of listPlugins(config.pluginsDir)) {
      console.log(`${packageName} ${version} (${title})`)
    }
    return
  }
  if (command === 'plugin' && action === 'add' && target) {
    addPlugin(config.pluginsDir, target)
    return console.log('Installed. Restart Vocator to use it.')
  }
  if (command === 'plugin' && action === 'remove' && target) {
    removePlugin(config.pluginsDir, target)
    return console.log('Removed. Restart Vocator to finish.')
  }
  throw new Error(help)
}

run(process.argv.slice(2)).catch((error) => {
  console.error(error.message)
  process.exit(1)
})
