#!/usr/bin/env node
import { allowAllAddresses } from './allow-all-addresses.ts'
import { config } from './config.ts'
import { createAdmin } from './create-admin.ts'
import { addPlugin, listPlugins, removePlugin } from './plugins.ts'
import { resetTwoStep } from './reset-two-step.ts'
import { start } from './start.ts'
import { updateSegments } from './update-segments.ts'

const help = `Usage:
  vocator start
  vocator create:admin [--email <address>] [--name <name>] [--password | --link]
  vocator reset:two-step --email <address>
  vocator allow:all-addresses
  vocator segments:update [name or ID]
  vocator plugin list
  vocator plugin add <npm package, .tgz file, folder or URL>
  vocator plugin remove <package name>`

async function run([command, ...args]: string[]) {
  const [action, target] = args
  if (command === 'start') return start()
  if (command === 'create:admin') return createAdmin(args)
  if (command === 'reset:two-step') return resetTwoStep(args)
  if (command === 'allow:all-addresses') return allowAllAddresses(args)
  if (command === 'segments:update') return updateSegments(args)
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
