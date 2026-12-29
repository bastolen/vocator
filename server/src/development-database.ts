/** Makes the database of this folder when it is not there yet. Load it before the database is used. */
import { sql } from 'kysely';

import { connect } from './database.ts';
import { developmentDatabase, name, server } from './development.ts';

const main = connect(server);
const { rows } = await sql`select 1 from pg_database where datname = ${name}`.execute(main);
if (!rows.length) {
  await sql`create database ${sql.id(name)}`.execute(main);
  console.log(`Made the database ${name}.`);
}
await main.destroy();

export { developmentDatabase };
