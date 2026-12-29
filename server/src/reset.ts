/** Deletes the database of this folder, for `pnpm dev:reset`. Those of other folders stay. */
import { sql } from 'kysely';

import { connect } from './database.ts';
import { name, server } from './development.ts';

// Never one on another computer, which someone could have in DATABASE_URL for something else.
if (!['127.0.0.1', 'localhost'].includes(new URL(server).hostname)) {
  throw new Error('This only deletes a database on your own computer.');
}
const main = connect(server);
await sql`drop database if exists ${sql.id(name)}`.execute(main).catch((error) => {
  // Vocator still uses it.
  if (error.code !== '55006') {
    throw error;
  }
  console.error(`Stop \`pnpm dev\` first, because it still uses the database ${name}.`);
  process.exitCode = 1;
});
if (!process.exitCode) {
  console.log(`Deleted the database ${name}. \`pnpm dev\` makes a new one.`);
}
await main.destroy();
