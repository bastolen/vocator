import type { RequestHandler } from 'express';
import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { checkActivityDays } from './activity.ts';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { compareTables, connect, migrate } from './database.ts';
import { checkFilesDir } from './files.ts';
import { forgetReading } from './import-work.ts';
import type { MailSender, SendMail } from './mail.ts';
import { migrations } from './migrations/index.ts';
import type { Env } from './settings.ts';

const migrateCommand = `\n  ${config.terminal.startStopped}database:migrate`;

const problems = {
  empty: `The database has no tables yet. Make them with:\n${migrateCommand}`,
  older: `The tables in the database are older than this version of Vocator. Make a backup, and then update them with:\n${migrateCommand}`,
  newer: `The tables in the database are of a newer version of Vocator. Use that version, or put back the backup from before the update.`,
};

/** Connects to the database, whatever is in it. */
export function connectDatabase() {
  if (!config.databaseUrl) {
    throw new Error(
      'Set DATABASE_URL to the address of a PostgreSQL database, such as postgres://name:password@localhost:5432/vocator\nTo use the development database, put dev: in front of the command, such as pnpm dev:admin:create',
    );
  }
  return connect(config.databaseUrl);
}

/** Brings the tables of Vocator itself up to date, and gives how many changes that took. */
export async function updateTables(db: Kysely<Database>) {
  const { rows } = await sql<{ version: number; name: string }>`
    select current_setting('server_version_num')::int as version, current_setting('server_version') as name`.execute(
    db,
  );
  const [server] = rows;
  if (server && server.version < 180_000) {
    throw new Error(`Vocator needs PostgreSQL 18 or newer, and this is ${server.name}.`);
  }
  if ((await compareTables(db, 'migrations', migrations)) === 'newer') {
    throw new Error(problems.newer);
  }
  return migrate(db, 'migrations', migrations);
}

/** Connects to the database, and stops when its tables are not the ones of this version. */
export async function openDatabase() {
  const db = connectDatabase();
  try {
    if (config.updateTables) {
      await updateTables(db);
    }
    const tables = await compareTables(db, 'migrations', migrations);
    if (tables !== 'same') {
      throw new Error(problems[tables]);
    }
    return db;
  } catch (error) {
    await db.destroy();
    throw error;
  }
}

interface Options {
  env?: Env;
  /** For when no mail server is set. */
  sendMail?: SendMail;
  /** Who the emails of `sendMail` come from. */
  sender?: MailSender;
  /** Sees every request first. */
  log?: RequestHandler;
  /** The folder with the screens. */
  webDir?: string;
  /** What the names of the cookies start with. */
  cookiePrefix?: string;
}

export async function start(options: Options = {}) {
  const { env, sendMail, sender, log, webDir = config.webDir, cookiePrefix } = options;
  const { activityDays } = config;
  checkActivityDays(activityDays);
  await checkFilesDir();
  const db = await openDatabase();
  await forgetReading(db);

  const given = { ...config, ...(env && { env }), db, sendMail, sender, log, webDir, cookiePrefix };
  const app = await createApp(given);
  const server = app.listen(config.port, config.host, (error) => {
    if (error) {
      throw error;
    }
    console.log(`Vocator is running. Open ${config.publicUrl}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server.close(() => void db.destroy());
    });
  }
}
