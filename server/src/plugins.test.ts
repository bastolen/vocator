import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import type { Database } from '@vocator/plugin-kit/server'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest'
import { createApp } from './app.ts'
import { config } from './config.ts'
import { addPlugin, listPlugins, removePlugin } from './plugins.ts'

const helloDir = resolve(import.meta.dirname, '../../examples/hello')
const dir = mkdtempSync(join(tmpdir(), 'vocator-'))
const pluginsDir = join(dir, 'plugins')
const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: config.databaseUrl }) }),
})

beforeAll(() => {
  const build = spawnSync('pnpm', ['build'], { cwd: helloDir, encoding: 'utf8' })
  expect(build.status, build.stdout + build.stderr).toBe(0)
  // As in the README: a path from the folder you are in.
  addPlugin(pluginsDir, `./${relative('.', helloDir)}`)
}, 120_000)

afterAll(async () => {
  await db.destroy()
  rmSync(dir, { recursive: true })
})

/** Writes a small package to disk, to install as if someone else made it. */
function makePackage(name: string, manifest: object, server = 'export default () => {}') {
  const source = join(dir, name)
  mkdirSync(join(source, 'dist'), { recursive: true })
  writeFileSync(
    join(source, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', type: 'module', ...manifest }),
  )
  writeFileSync(join(source, 'dist/server.js'), server)
  return source
}

/** Starts Vocator on a free port and returns a function that sends it requests. */
async function startApp() {
  const app = await createApp({ db, pluginsDir, webDir: config.webDir })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  onTestFinished(() => void server.close())
  const { port } = server.address() as AddressInfo
  return (path: string) => fetch(`http://127.0.0.1:${port}${path}`)
}

test('a plugin adds an API route that can use the database', async () => {
  const get = await startApp()
  const response = await get('/api/plugins/hello/greeting?name=Bas')
  expect(await response.json()).toEqual({ name: 'Bas', databaseTime: expect.any(String) })
  expect((await get('/api/plugins/hello/greeting')).status).toBe(400)
})

test('a plugin adds a screen that uses the React of Vocator', async () => {
  const get = await startApp()
  const [plugin] = await (await get('/api/plugins')).json()
  const body = await (await get(plugin.screen)).text()
  const imports = [...body.matchAll(/from\s*"([^"]+)"/g)].map((match) => match[1])
  expect(imports.sort()).toEqual([
    '@vocator/plugin-kit/screen',
    '@vocator/ui-kit',
    'react',
    'react/jsx-runtime',
  ])
})

test('the server part of a plugin is not public', async () => {
  const get = await startApp()
  expect((await get('/plugin-files/hello/index.js')).status).toBe(200)
  expect((await get('/plugin-files/hello/..%2fserver.js')).ok).toBe(false)
})

test.each([
  ['broken-start', 'fails while starting', 'export default () => { throw new Error("Oh no") }', 'Oh no'],
  ['broken-later', 'fails a moment after starting', 'export default async () => { await null; throw new Error("Oh no") }', 'Oh no'],
  ['broken-import', 'cannot be loaded', 'import "missing-package"', 'missing-package'],
])('%s: a plugin that %s does not stop Vocator', async (id, _name, server, message) => {
  addPlugin(pluginsDir, makePackage(id, { vocator: { id, title: 'Broken' } }, server))
  const get = await startApp()
  const plugins = await (await get('/api/plugins')).json()
  expect(plugins).toContainEqual(
    expect.objectContaining({ id, error: expect.stringContaining(message) }),
  )
  expect((await get('/api/plugins/hello/greeting?name=Bas')).status).toBe(200)

  removePlugin(pluginsDir, id)
  expect(existsSync(join(pluginsDir, 'node_modules/kysely')), 'packages of other plugins stay').toBe(true)
  expect(listPlugins(pluginsDir).map(({ id }) => id)).toEqual(['hello'])
})

test('refuses packages that are not plugins and ids that are taken', () => {
  expect(() => addPlugin(pluginsDir, makePackage('other', {}))).toThrow('not a Vocator plugin')
  const twin = makePackage('twin', { vocator: { id: 'hello', title: 'Twin' } })
  expect(() => addPlugin(pluginsDir, twin)).toThrow('already uses the id')
  expect(listPlugins(pluginsDir).map(({ packageName }) => packageName)).toEqual(['vocator-plugin-hello'])
})
