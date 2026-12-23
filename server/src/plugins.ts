import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ServerPlugin } from '@vocator/plugin-kit/server'
import type { Permission } from './permissions.ts'

export interface ActivityKind {
  /** For example `hello:greeted`. */
  kind: string
  label: string
  labels: Record<string, string>
  sentence: string
  sentences: Record<string, string>
}

/**
 * A plugin is an npm package with this in its package.json:
 *
 *   "vocator": { "id": "hello", "title": "Hello", "titles": { "nl": "Hallo" } }
 *
 * where `titles` has the title in other languages. It can add permissions, which administrators then
 * give to roles. An `owned` one can be limited to someone's own items. This one is called
 * "hello.greet" in the code:
 *
 *   "permissions": [{ "key": "greet", "label": "Say hello", "labels": { "nl": "Hallo zeggen" } }]
 *
 * Keys that end in `view`, `edit`, `delete` or `send` share a row under Roles, with a column each.
 *
 * It can also write entries in the activity log. A sentence can have a place for `{who}` did it and
 * for `{what}` it was about. The label is for the filter:
 *
 *   "activity": [{
 *     "key": "greeted",
 *     "label": "Greeting", "labels": { "nl": "Begroeting" },
 *     "sentence": "{who} greeted {what}", "sentences": { "nl": "{who} begroette {what}" }
 *   }]
 *
 * It has one or both of these files:
 *
 *   dist/server.js         adds API routes, loaded when Vocator starts
 *   dist/screen/index.js   adds a screen, loaded by the browser when someone opens it
 *
 * The plugins folder is an ordinary npm project. Its dependencies are the installed plugins.
 */
export interface Plugin {
  packageName: string
  version: string
  id: string
  title: string
  titles: Record<string, string>
  /** From the package.json of the plugin. */
  description: string
  permissions: Permission[]
  activity: ActivityKind[]
  serverFile?: string
  screenDir?: string
}

export function listPlugins(pluginsDir: string): Plugin[] {
  return installedPackages(pluginsDir).flatMap((name) => readPlugin(pluginsDir, name) ?? [])
}

export function addPlugin(pluginsDir: string, source: string) {
  mkdirSync(pluginsDir, { recursive: true })
  const manifest = join(pluginsDir, 'package.json')
  if (!existsSync(manifest)) writeFileSync(manifest, '{ "private": true }\n')

  const before = installedPackages(pluginsDir)
  // npm runs in the plugins folder, so a path such as ./my-plugin has to be made complete first.
  npm(pluginsDir, 'install', /^\.\.?\//.test(source) ? resolve(source) : source)

  const problem = findProblem(pluginsDir, before)
  if (!problem) return
  npm(pluginsDir, 'uninstall', problem.packageName)
  throw new Error(`Not installed. ${problem.message}`)
}

function findProblem(pluginsDir: string, before: string[]) {
  const plugins = listPlugins(pluginsDir)
  for (const packageName of installedPackages(pluginsDir)) {
    if (before.includes(packageName)) continue
    const added = plugins.find((plugin) => plugin.packageName === packageName)
    if (!added) return { packageName, message: `${packageName} is not a Vocator plugin.` }
    const twin = plugins.find((plugin) => plugin.id === added.id && plugin !== added)
    if (twin) {
      return { packageName, message: `${twin.packageName} already uses the id "${added.id}".` }
    }
  }
}

export function removePlugin(pluginsDir: string, packageName: string) {
  if (!installedPackages(pluginsDir).includes(packageName)) {
    throw new Error(`${packageName} is not installed.`)
  }
  npm(pluginsDir, 'uninstall', packageName)
}

export async function importServerPart(file: string): Promise<ServerPlugin> {
  const module = await import(pathToFileURL(file).href)
  if (typeof module.default !== 'function') throw new Error(`${file} has no default export`)
  return module.default
}

function installedPackages(pluginsDir: string): string[] {
  const manifest = join(pluginsDir, 'package.json')
  return existsSync(manifest) ? Object.keys(readJson(manifest).dependencies ?? {}) : []
}

function readPlugin(pluginsDir: string, packageName: string): Plugin | undefined {
  const dir = join(pluginsDir, 'node_modules', packageName)
  if (!existsSync(join(dir, 'package.json'))) return
  const { version, description = '', vocator } = readJson(join(dir, 'package.json'))
  if (!vocator?.title || !/^[a-z][a-z0-9-]*$/.test(vocator.id)) return

  const serverFile = join(dir, 'dist/server.js')
  const screenDir = join(dir, 'dist/screen')
  return {
    packageName,
    version,
    id: vocator.id,
    title: vocator.title,
    titles: vocator.titles ?? {},
    description,
    permissions: (vocator.permissions ?? []).map((permission: Partial<Permission>) => ({
      key: `${vocator.id}.${permission.key}`,
      label: permission.label ?? permission.key,
      labels: permission.labels ?? {},
      owned: permission.owned ?? false,
    })),
    activity: (vocator.activity ?? []).map(
      ({ key, label = key, labels = {}, sentence, sentences = {} }: Record<string, any>) => ({
        kind: `${vocator.id}:${key}`,
        label,
        labels,
        sentence: sentence ?? `{who}: ${label}`,
        sentences,
      }),
    ),
    serverFile: existsSync(serverFile) ? serverFile : undefined,
    screenDir: existsSync(join(screenDir, 'index.js')) ? screenDir : undefined,
  }
}

const npmOptions = [
  '--omit=dev',
  '--omit=peer', // Vocator itself provides React and the plugin kit.
  '--ignore-scripts',
  '--install-links', // Copies a plugin that is installed from a folder, instead of linking to it.
  '--no-audit',
  '--no-fund',
]

function npm(cwd: string, command: 'install' | 'uninstall', target: string) {
  const { status, error } = spawnSync('npm', [command, ...npmOptions, '--', target], {
    cwd,
    stdio: 'inherit',
  })
  if (error) throw error
  if (status !== 0) throw new Error('npm could not finish. See the message above.')
}

function readJson(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'))
}
