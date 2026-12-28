import { parseArgs } from 'node:util'
import type { Database } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import { createApp } from './app.ts'
import { config } from './config.ts'
import { runOnce } from './run-once.ts'
import { openDatabase } from './start.ts'

type Log = Pick<Console, 'log' | 'error'>
type App = Awaited<ReturnType<typeof createApp>>

interface Tools {
  db: Kysely<Database>
  /** Starts the plugins, because a part of the work can be theirs. */
  openApp: () => Promise<App>
  /** Someone wants to stop. What is left waits for the next time. */
  signal: AbortSignal
  log: Log
}

interface BackgroundCommand {
  help: string
  /** Gives whether everything went well. */
  work: (tools: Tools) => Promise<boolean>
}

/** Work that Vocator never starts by itself. Each has a lock, so it can run as often as someone likes. */
const commands = {
  'import:run': {
    help: `Checks and imports files with more than 500 rows, and sends an email to who started an import when it
is done.`,
    work: async ({ openApp, signal, log }) => (await openApp()).imports.run(signal, log),
  },
} satisfies Record<string, BackgroundCommand>

export type BackgroundName = keyof typeof commands

export const isBackground = (name = ''): name is BackgroundName => Object.hasOwn(commands, name)

/** Runs a command, or says that it is busy already. Gives whether everything went well. */
export async function runBackground(
  name: BackgroundName,
  { log = console, ...tools }: Omit<Tools, 'log'> & { log?: Log },
) {
  let good = true
  const did = await runOnce(tools.db, name, async () => {
    good = await commands[name].work({ ...tools, log })
  })
  if (!did) log.log(`${name} is busy already, so this one stops.`)
  return good
}

/** What the commands in the terminal do. */
export async function backgroundCommand(name: BackgroundName, args: string[]) {
  const { values } = parseArgs({ args, options: { help: { type: 'boolean', short: 'h' } } })
  if (values.help) {
    return console.log(`${commands[name].help}
Vocator never does this by itself, so run it as often as you like, for example with a cron job.

Usage:
  ${name}

Options:
  -h, --help  Show this text

When it is busy already, a second one stops right away. After an interruption, the next one goes on
where it was.`)
  }
  const stop = new AbortController()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort())
  const db = await openDatabase()
  const good = await runBackground(name, {
    ...{ db, signal: stop.signal },
    openApp: () => createApp({ ...config, db }),
  })
  await db.destroy()
  // A plugin that starts here can keep running, so nothing waits for it to stop.
  process.exit(good ? 0 : 1)
}
