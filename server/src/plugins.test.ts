import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest'
import { addPlugin, listPlugins, removePlugin } from './plugins.ts'
import { createTestDatabase, startVocator } from './testing.ts'

const helloDir = resolve(import.meta.dirname, '../../examples/hello')
const dir = mkdtempSync(join(tmpdir(), 'vocator-'))
const pluginsDir = join(dir, 'plugins')
const { db, drop } = await createTestDatabase()

beforeAll(() => {
  const build = spawnSync('pnpm', ['build'], { cwd: helloDir, encoding: 'utf8' })
  expect(build.status, build.stdout + build.stderr).toBe(0)
  // As in the documentation: a path from the folder you are in.
  addPlugin(pluginsDir, `./${relative('.', helloDir)}`)
}, 120_000)

afterAll(async () => {
  await drop()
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

/** Starts Vocator and returns a function that sends it requests as an administrator. */
async function startApp() {
  const vocator = await startVocator({ db, pluginsDir })
  onTestFinished(vocator.stop)
  return vocator.logInAsAdmin()
}

test('a plugin adds an API route with its own table', async () => {
  const send = await startApp()
  const greet = (json: object) => send('/auth/api/plugins/hello/greetings', { json })
  expect(await (await greet({ name: 'Ada' })).json()).toEqual({
    from: 'Admin',
    to: 'Ada',
    count: 1,
  })
  const list = await (await send('/auth/api/plugins/hello/greetings')).json()
  expect(list).toEqual([{ id: expect.any(String), name: 'Ada' }])
  expect((await greet({})).status).toBe(400)

  // The table and what is in it stay when Vocator starts again.
  const restarted = await startApp()
  const response = await restarted('/auth/api/plugins/hello/greetings', { json: { name: 'Bob' } })
  expect((await response.json()).count).toBe(2)
})

test('a plugin is only for people who are logged in and have its permission', async () => {
  const vocator = await startVocator({ db, pluginsDir })
  onTestFinished(vocator.stop)
  const greet = (send: typeof vocator.visitor) =>
    send('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } }).then(
      ({ status }) => status,
    )

  expect(await greet(vocator.visitor)).toBe(401)
  expect((await vocator.visitor('/auth/plugin-files/hello/index.js')).status).toBe(401)
  expect(await greet(await vocator.logInWithRole({}))).toBe(403)
  expect(await greet(await vocator.logInWithRole({ 'hello.greet': 'all' }))).toBe(200)

  const mine = await vocator.logInWithRole({ 'hello.greet': 'all', 'hello.view': 'own' })
  await mine('/auth/api/plugins/hello/greetings', { json: { name: 'Mine' } })
  const list = await (await mine('/auth/api/plugins/hello/greetings')).json()
  expect(list).toEqual([{ id: expect.any(String), name: 'Mine' }])
})

test('a plugin writes in the activity log, together with its own change', async () => {
  const send = await startApp()
  const greet = (name: string) => send('/auth/api/plugins/hello/greetings', { json: { name } })
  await greet('Zoe')
  const { entries } = await (await send('/auth/api/activity?kind=hello:greeted')).json()
  expect(entries[0]).toMatchObject({ kind: 'hello:greeted', userName: 'Admin', subjectName: 'Zoe' })
  const { plugins } = await (await send('/auth/api/activity/about')).json()
  expect(plugins).toEqual([
    {
      title: 'Hello',
      titles: { nl: 'Hallo' },
      kinds: [
        {
          kind: 'hello:greeted',
          label: 'Greeting',
          labels: { nl: 'Begroeting' },
          sentence: '{who} greeted {what}',
          sentences: { nl: '{who} heeft {what} begroet' },
        },
      ],
    },
  ])
})

test('a plugin can only write the kinds in its package.json', async () => {
  const server = `export default ({ db, record }) => record(db, { kind: 'typo' })`
  const activity = [{ key: 'made', label: 'Made' }]
  const vocator = { id: 'log-typo', title: 'Typo', activity }
  addPlugin(pluginsDir, makePackage('log-typo', { vocator }, server))
  const get = await startApp()
  const plugins = await (await get('/auth/api/plugins')).json()
  expect(plugins).toContainEqual(
    expect.objectContaining({ id: 'log-typo', error: expect.stringContaining('"typo"') }),
  )
  removePlugin(pluginsDir, 'log-typo')
})

test('a plugin adds a screen that uses the React of Vocator', async () => {
  const get = await startApp()
  const [plugin] = await (await get('/auth/api/plugins')).json()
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
  expect((await get('/auth/plugin-files/hello/index.js')).status).toBe(200)
  expect((await get('/auth/plugin-files/hello/..%2fserver.js')).ok).toBe(false)
})

test.each([
  [
    'broken-start',
    'fails while starting',
    'export default () => { throw new Error("Oh no") }',
    'Oh no',
  ],
  [
    'broken-later',
    'fails a moment after starting',
    'export default async () => { await null; throw new Error("Oh no") }',
    'Oh no',
  ],
  ['broken-import', 'cannot be loaded', 'import "missing-package"', 'missing-package'],
  [
    'broken-permission',
    'asks for an unknown permission',
    'export default ({ allow }) => { allow("broken.typo") }',
    'broken.typo',
  ],
  [
    'broken-open',
    'does not say who may use a route',
    'export default ({ router }) => { router.get("/list", (_, response) => response.json([1])) }',
    'GET /list',
  ],
])('%s: a plugin that %s does not stop Vocator', async (id, _name, server, message) => {
  addPlugin(pluginsDir, makePackage(id, { vocator: { id, title: 'Broken' } }, server))
  const get = await startApp()
  const plugins = await (await get('/auth/api/plugins')).json()
  expect(plugins).toContainEqual(
    expect.objectContaining({ id, error: expect.stringContaining(message) }),
  )
  expect((await get('/auth/api/plugins/hello/greetings', { json: { name: 'Ada' } })).status).toBe(
    200,
  )

  removePlugin(pluginsDir, id)
  expect(
    existsSync(join(pluginsDir, 'node_modules/kysely')),
    'packages of other plugins stay',
  ).toBe(true)
  expect(listPlugins(pluginsDir).map(({ id }) => id)).toEqual(['hello'])
})

test('refuses packages that are not plugins and ids that are taken', () => {
  expect(() => addPlugin(pluginsDir, makePackage('other', {}))).toThrow('not a Vocator plugin')
  const twin = makePackage('twin', { vocator: { id: 'hello', title: 'Twin' } })
  expect(() => addPlugin(pluginsDir, twin)).toThrow('already uses the id')
  expect(listPlugins(pluginsDir).map(({ packageName }) => packageName)).toEqual([
    'vocator-plugin-hello',
  ])
})
