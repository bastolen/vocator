import { Router } from 'express';
import type { Kysely } from 'kysely';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { commands } from './commands.ts';
import { runningCommands } from './run-once.ts';

/** The commands and when they ran last, at `/auth/api/commands`. Nobody can start one here. */
export function commandsRouter(db: Kysely<Database>, allow: PluginContext['allow']) {
  const router = Router();

  router.get('/', allow('general.view'), async (_request, response) => {
    response.json(await readCommands(db));
  });

  return router;
}

/** Every command, with how it went the last time. */
export async function readCommands(db: Kysely<Database>) {
  // First, so a command that ends in between never looks like it crashed.
  const running = await runningCommands(
    db,
    commands.map(({ name }) => name),
  );
  const runs = await db.selectFrom('commandRuns').selectAll().execute();
  return commands.map((command) => {
    const run = runs.find((run) => run.command === command.name);
    if (!run) {
      return { ...command, last: null };
    }
    const { startedAt, endedAt } = run;
    const isRunning = !endedAt && running.includes(command.name);
    return {
      ...command,
      last: {
        ...{ startedAt, running: isRunning },
        /** In milliseconds. Nobody knows it of a command that crashed. */
        took: endedAt && endedAt.getTime() - startedAt.getTime(),
        failed: run.failed || (!endedAt && !isRunning),
      },
    };
  });
}
