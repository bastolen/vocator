import { parseArgs } from 'node:util';

import { readAddressesEnv, switchOff } from './addresses.ts';
import { describe } from './commands.ts';
import { config } from './config.ts';
import { openDatabase } from './start.ts';

const help = `${describe('ip-list:disable')}
With IP_LIST in .env, change it there. People still have to sign in. The list itself stays, so an administrator can correct it and switch it on again.

Options:
  -h, --help  Show this text

Example:
  ip-list:disable`;

/** The command `ip-list:disable`. */
export async function allowAllAddresses(args: string[]) {
  const { values } = parseArgs({ args, options: { help: { type: 'boolean', short: 'h' } } });
  if (values.help) {
    return console.log(help);
  }
  const db = await openDatabase();
  try {
    const wasOn = await switchOff(db);
    if (readAddressesEnv(config.env).on) {
      throw new Error(
        'The list of IP addresses is on in .env, which always wins. Take IP_LIST out of it or set it to off, and start Vocator again.',
      );
    }
    console.log(
      wasOn
        ? `Every IP address can open Vocator within a few seconds, at ${config.publicUrl}`
        : 'The list of IP addresses was already off, so every address can open Vocator.',
    );
  } finally {
    await db.destroy();
  }
}
