import { parseArgs } from 'node:util'
import { switchOff } from './addresses.ts'
import { config } from './config.ts'
import { openDatabase } from './start.ts'

const help = `Lets every IP address open Vocator again, for when nobody on the list can get in. People still have
to sign in. The list itself stays, so an administrator can correct it and switch it on again.

Options:
  -h, --help  Show this text

Example:
  allow:all-addresses`

/** The command `allow:all-addresses`. */
export async function allowAllAddresses(args: string[]) {
  const { values } = parseArgs({ args, options: { help: { type: 'boolean', short: 'h' } } })
  if (values.help) return console.log(help)
  const db = await openDatabase()
  try {
    console.log(
      (await switchOff(db))
        ? `Every IP address can open Vocator within a few seconds, at ${config.publicUrl}`
        : 'The list of IP addresses was already off, so every address can open Vocator.',
    )
  } finally {
    await db.destroy()
  }
}
