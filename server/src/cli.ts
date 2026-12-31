#!/usr/bin/env node
import { readFileSync } from 'node:fs';

import { allowAllAddresses } from './allow-all-addresses.ts';
import { backgroundCommand, isBackground } from './background-commands.ts';
import { isCommand, type CommandName } from './commands.ts';
import { config } from './config.ts';
import { createAdmin } from './create-admin.ts';
import { connect } from './database.ts';
import { migrateDatabase } from './migrate-database.ts';
import { addPlugin, listPlugins, removePlugin } from './plugins.ts';
import { resetTwoStep } from './reset-two-step.ts';
import { runOnce } from './run-once.ts';
import { start } from './start.ts';
import { updateSegments } from './update-segments.ts';

const startHelp = `Starts Vocator, and keeps running until you stop it. In Docker this happens by itself.

It never changes the tables in the database. When those are of another version, it stops and says what
to do.

It only shows the app. For work that takes long, there are commands to run on a schedule, such as
bulk-change:run and cleanup:run.

Options:
  -h, --help  Show this text`;

const help = `Usage:
  vocator start
  vocator admin:create [--email <address>] [--name <name>] [--password | --link]
  vocator user:two-step:reset --email <address>
  vocator ip-list:disable
  vocator email:send
  vocator campaign:run
  vocator segment:update [name or ID]
  vocator bulk-change:run
  vocator import:run
  vocator duplicate:find
  vocator api:app:notify
  vocator form:entry:retry
  vocator form:entry:clean-up
  vocator visit:clean-up
  vocator bin:clean-up
  vocator bounce:read
  vocator domain:check
  vocator cleanup:run
  vocator database:migrate
  vocator plugin:list
  vocator plugin:add <npm package, .tgz file, folder or URL>
  vocator plugin:remove <package name>

Add --help to a command to read more about it, and use vocator --version to see which version this is.`;

/** Release Please raises it in the package.json of the whole repository. */
const readVersion = (): string =>
  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

/** Runs the command that someone typed, or shows the help. */
async function run([command, ...args]: string[]) {
  const wantsHelp = args.some((option) => option === '--help' || option === '-h');
  if (command === 'start') {
    return wantsHelp ? console.log(startHelp) : start();
  }
  if (command === '--help' || command === '-h') {
    return console.log(help);
  }
  if (command === '--version' || command === '-v') {
    return console.log(readVersion());
  }
  if (!isCommand(command) || (command.startsWith('plugin:') && wantsHelp)) {
    if (wantsHelp) {
      return console.log(help);
    }
    throw new Error(help);
  }
  const good =
    wantsHelp || isBackground(command)
      ? await runCommand(command, args)
      : await runAndSave(command, () => runCommand(command, args));
  // A plugin can keep running after a command that started it, so nothing waits for it to stop.
  if (isBackground(command) || ['segment:update', 'database:migrate'].includes(command)) {
    process.exit(good ? 0 : 1);
  }
}

/**
 * Saves when it ran, but never with which options, because an email address can be in there. It works without a
 * database too, such as `plugin:add`, and at the same time as another one.
 */
async function runAndSave(command: CommandName, work: () => Promise<boolean>) {
  if (!config.databaseUrl) {
    return work();
  }
  const db = connect(config.databaseUrl);
  let started = false;
  const start = () => {
    started = true;
    return work();
  };
  try {
    const good = await runOnce(db, command, start);
    return good === 'busy' ? await work() : good;
  } catch (error) {
    if (started) {
      throw error;
    }
    return await work();
  } finally {
    await db.destroy();
  }
}

/** Gives whether everything went well. */
async function runCommand(command: CommandName, args: string[]): Promise<boolean> {
  const [target] = args;
  if (command === 'segment:update') {
    return updateSegments(args);
  }
  if (command === 'database:migrate') {
    return migrateDatabase(args);
  }
  if (isBackground(command)) {
    return backgroundCommand(command, args);
  }
  if (command === 'admin:create') {
    await createAdmin(args);
  } else if (command === 'user:two-step:reset') {
    await resetTwoStep(args);
  } else if (command === 'ip-list:disable') {
    await allowAllAddresses(args);
  } else if (command === 'plugin:list') {
    for (const { packageName, version, title } of listPlugins(config.pluginsDir)) {
      console.log(`${packageName} ${version} (${title})`);
    }
  } else if (!target) {
    throw new Error(help);
  } else if (command === 'plugin:add') {
    addPlugin(config.pluginsDir, target);
    console.log(
      `Installed. To use it, run this command and then restart Vocator: ${config.terminal.start}database:migrate`,
    );
  } else {
    removePlugin(config.pluginsDir, target);
    console.log('Removed. Restart Vocator to finish.');
  }
  return true;
}

run(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
