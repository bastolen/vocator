import { parseArgs } from 'node:util';

import { createApp } from './app.ts';
import { describe } from './commands.ts';
import { config } from './config.ts';
import { sayChanges } from './database.ts';
import { connectDatabase, updateTables } from './start.ts';

const help = `${describe('database:migrate')}
Run it before the first start, after an update and after adding a plugin. Make a backup of the database
before an update, because an older version cannot use the new tables.

Options:
  -h, --help  Show this text

A change that does not work leaves nothing behind. When there is nothing to change, it changes nothing.`;

/** The command `database:migrate`. Gives whether everything is up to date. */
export async function migrateDatabase(args: string[]) {
  const { values } = parseArgs({ args, options: { help: { type: 'boolean', short: 'h' } } });
  if (values.help) {
    console.log(help);
    return true;
  }
  const db = connectDatabase();
  try {
    const changes = await updateTables(db);
    console.log(
      changes
        ? `Updated the tables of Vocator: ${sayChanges(changes)}.`
        : 'The tables of Vocator were already up to date.',
    );
    // Plugins bring their own changes when they start.
    const { brokenPlugins } = await createApp({ ...config, db, updateTables: true });
    if (brokenPlugins.length) {
      console.error(
        `Vocator can start, but not these plugins: ${brokenPlugins.join(', ')}. See above for the reason.`,
      );
    }
    return !brokenPlugins.length;
  } finally {
    await db.destroy();
  }
}
