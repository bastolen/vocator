import { readFileSync } from 'node:fs';

import { Router } from 'express';
import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { readCommands } from './commands-routes.ts';
import type { Env, Settings } from './settings.ts';

/**
 * What is in .env that administrators may read here, with the page of the settings where it belongs.
 * Every other name counts as a secret, also of a plugin. Never add a name whose value can have a
 * password or a key in it.
 */
const readable: Record<string, string | null> = {
  PUBLIC_URL: null,
  PORT: null,
  FILES_DIR: null,
  VOCATOR_VERSION: null,
  ACTIVITY_DAYS: 'activity',
  TIME_ZONE: 'general',
  DEFAULT_COUNTRY: 'general',
  SHOW_DOT: 'general',
  MAIL_FROM: 'email',
  SES_REGION: 'email',
  MAIL_DKIM_RECORD: 'email',
  MAIL_BOUNCE_ADDRESS: 'email',
  MAIL_PER_SECOND: 'email/defaults',
  MAIL_LIMIT_EMAILS: 'email/defaults',
  MAIL_LIMIT_DAYS: 'email/defaults',
  MAIL_OPENS: 'email/defaults',
  MAIL_CLICKS: 'email/defaults',
  UNSUBSCRIBE_LINE: 'email/defaults',
  TEST_MODE: 'email/test-mode',
  TEST_MODE_ADDRESSES: 'email/test-mode',
  TEST_MODE_SEND_DATA: 'email/test-mode',
  FORM_WEBSITES: 'websites/forms',
  ALLOWED_HOSTS: 'server/network',
  IP_LIST: 'server/network',
  IP_LIST_ADDRESSES: 'server/network',
  IP_ADDRESS_HEADER: 'server/network',
  TRACKING: 'websites',
  TRACKING_WEBSITES: 'websites',
  TRACKING_OWN_VIEWS: 'websites',
  TRACKING_MODE: 'websites',
  TRACKING_IGNORED_ADDRESSES: 'websites',
  TRACKING_PER_ADDRESS: 'websites',
  TRACKING_PER_VISITOR: 'websites',
  TRACKING_VISIT_DAYS: 'websites',
  TRACKING_VISITOR_DAYS: 'websites',
  TRACKING_BOTTOM: 'websites',
  TRACKING_LINKS: 'websites',
  TRACKING_DOWNLOADS: 'websites',
  TRACKING_SEARCHES: 'websites',
  TRACKING_SEARCH_WORDS: 'websites',
  PAGES_URL: 'websites',
  // Every visitor of a landing page can read it too.
  PAGES_TAG_MANAGER: 'websites',
};

/** They are not settings that something opens, so nothing else knows their names. */
const essential = ['SECRET', 'DATABASE_PASSWORD', 'DATABASE_URL'];

/** Whether compose.yaml sets it itself, so with Docker it says nothing about .env. */
const isFromCompose = (env: Env, name: string) =>
  Boolean(env.IN_DOCKER) &&
  (['PORT', 'FILES_DIR'].includes(name) ||
    // Your own PostgreSQL has its address in .env, and the one in Docker only its password.
    (name === 'DATABASE_URL' && Boolean(env.DATABASE_PASSWORD)));

export const { version } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };
const startedAt = new Date(Date.now() - process.uptime() * 1000);

/** What is in .env. The value of a secret is left out, and only its name says that it is set. */
export function describeEnv(env: Env, opened: Iterable<string>) {
  return [...new Set([...essential, ...Object.keys(readable), ...opened])]
    .filter((name) => env[name]?.trim() && !isFromCompose(env, name))
    .map((name) =>
      Object.hasOwn(readable, name)
        ? { name, secret: false, value: env[name]?.trim(), page: readable[name] }
        : { name, secret: true, value: null, page: null },
    );
}

/** How the server is doing, at `/auth/api/server`. Only for administrators. */
export function serverRouter(
  db: Kysely<Database>,
  env: Env,
  settings: Settings,
  applyEnv: string | null,
) {
  const router = Router();

  router.get('/', async (_request, response) => {
    const [commands, { rows }] = await Promise.all([
      readCommands(db),
      sql<{ version: string; size: string }>`
        select current_setting('server_version') as version,
          pg_database_size(current_database())::text as size`.execute(db),
    ]);
    const scheduled = commands.filter((command) => command.scheduled);
    const named = (which: typeof scheduled) => which.map(({ name }) => name);
    response.json({
      version,
      startedAt,
      commands: {
        all: scheduled.length,
        never: named(scheduled.filter(({ last }) => !last)),
        failed: named(scheduled.filter(({ last }) => last?.failed)),
      },
      database: {
        // Without what Linux adds, as in "18.1 (Debian 18.1-1)".
        version: rows[0]?.version.split(' ')[0],
        size: Number(rows[0]?.size),
      },
      env: describeEnv(env, settings.names),
      applyEnv,
    });
  });

  return router;
}
