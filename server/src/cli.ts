#!/usr/bin/env node
import { allowAllAddresses } from './allow-all-addresses.ts'
import { backgroundCommand, isBackground } from './background-commands.ts'
import { config } from './config.ts'
import { createAdmin } from './create-admin.ts'
import { addPlugin, listPlugins, removePlugin } from './plugins.ts'
import { resetTwoStep } from './reset-two-step.ts'
import { start } from './start.ts'
import { updateSegments } from './update-segments.ts'

const startHelp = `Starts Vocator, and keeps running until you stop it. In Docker this happens by itself.

First it makes everything ready:
  - It brings the tables in the database up to date, so an update needs nothing else.
  - It loads the plugins.
  - It deletes sign-ins and entries of the activity log that are too old.
  - It goes on with changes to many contacts that were interrupted.

Options:
  -h, --help  Show this text`

const help = `Usage:
  vocator start
  vocator admin:create [--email <address>] [--name <name>] [--password | --link]
  vocator user:two-step:reset --email <address>
  vocator ip-list:disable
  vocator segment:update [name or ID]
  vocator import:run
  vocator plugin:list
  vocator plugin:add <npm package, .tgz file, folder or URL>
  vocator plugin:remove <package name>

Add --help to a command to read more about it.`

async function run([command, ...args]: string[]) {
  const [target] = args
  const wantsHelp = args.some((option) => option === '--help' || option === '-h')
  if (command === 'start') return wantsHelp ? console.log(startHelp) : start()
  if (command === 'admin:create') return createAdmin(args)
  if (command === 'user:two-step:reset') return resetTwoStep(args)
  if (command === 'ip-list:disable') return allowAllAddresses(args)
  if (command === 'segment:update') return updateSegments(args)
  if (isBackground(command)) return backgroundCommand(command, args)
  if (wantsHelp || command === '--help' || command === '-h') return console.log(help)
  if (command === 'plugin:list') {
    for (const { packageName, version, title } of listPlugins(config.pluginsDir)) {
      console.log(`${packageName} ${version} (${title})`)
    }
    return
  }
  if (command === 'plugin:add' && target) {
    addPlugin(config.pluginsDir, target)
    return console.log('Installed. Restart Vocator to use it.')
  }
  if (command === 'plugin:remove' && target) {
    removePlugin(config.pluginsDir, target)
    return console.log('Removed. Restart Vocator to finish.')
  }
  throw new Error(help)
}

run(process.argv.slice(2)).catch((error) => {
  console.error(error.message)
  process.exit(1)
})
