import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');

// Docker Compose passes the settings on. Without Docker they come straight from the file.
const file = resolve(root, '.env');
if (existsSync(file)) {
  process.loadEnvFile(file);
}

/** How people run commands, which Vocator shows them. */
export interface Terminal {
  /** What goes in front of the name of a command. */
  start: string;
  /** The same for a Vocator that does not run. */
  startStopped: string;
  /** Starts Vocator again with what is in .env now, which a restart in Docker does not do. */
  applyEnv: string | null;
  /** Restarts Vocator. Nothing when that depends on the server. */
  restart: string | null;
  /** The same as `start`, for a crontab. */
  scheduled: string;
  /** Where Vocator is on the server. Nothing in Docker, where it cannot see that. */
  folder: string | null;
}

const terminal: Terminal = process.env.IN_DOCKER
  ? {
      start: 'docker compose exec app vocator ',
      startStopped: 'docker compose run --rm app vocator ',
      restart: 'docker compose restart app',
      applyEnv: 'docker compose up --detach',
      scheduled: 'docker compose exec -T app vocator ',
      folder: null,
    }
  : {
      ...{ start: 'pnpm ', startStopped: 'pnpm ', scheduled: 'pnpm ' },
      ...{ restart: null, applyEnv: null, folder: root },
    };

const port = Number(process.env.PORT || 4000);

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port,
  // The address people open Vocator at. Links in emails start with it.
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
  // Signs the login cookies. Not in the database, so a copy of the database is not enough to log in.
  // Can be several, see secrets.ts.
  secret: process.env.SECRET ?? '',
  // For what administrators can also set in Vocator itself, see settings.ts.
  env: process.env,
  // After how many days an entry of the activity log is deleted. Only a setting here, because an
  // administrator could otherwise use it to hide something.
  activityDays: Number(process.env.ACTIVITY_DAYS || 31),
  // Docker Compose sets this. Without Docker it has to be in the file.
  databaseUrl: process.env.DATABASE_URL,
  // Only while someone works on Vocator, see development-database.ts. An installation has the command
  // `database:migrate` for it, so a restart never changes the database.
  updateTables: false,
  // The Dockerfile sets IN_DOCKER.
  terminal,
  pluginsDir: resolve(process.env.PLUGINS_DIR ?? `${root}/plugins`),
  webDir: `${root}/web/dist`,
};
