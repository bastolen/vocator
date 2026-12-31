import { parseArgs } from 'node:util';

import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { checkActivityDays, forgetActivity } from './activity.ts';
import { createApp } from './app.ts';
import { forgetBulkChanges } from './bulk-changes.ts';
import { describe } from './commands.ts';
import { config } from './config.ts';
import { eraseOldFields } from './contact-fields.ts';
import { forgetResults } from './dashboard.ts';
import { forgetOpenCodes } from './email-clicks.ts';
import { removeDeletedFiles } from './files.ts';
import { cleanUpEntries } from './form-entries.ts';
import { forgetOldImports } from './import-work.ts';
import { forgetTokens } from './oauth.ts';
import { forgetRequests } from './public-api.ts';
import { runOnce } from './run-once.ts';
import { forgetDays } from './score-points.ts';
import { openDatabase } from './start.ts';

type Log = Pick<Console, 'log' | 'error'>;
type App = Awaited<ReturnType<typeof createApp>>;

interface Tools {
  db: Kysely<Database>;
  /** Starts the plugins, because a part of the work can be theirs. */
  openApp: () => Promise<App>;
  /** Someone wants to stop. What is left waits for the next time. */
  signal: AbortSignal;
  log: Log;
  activityDays: number;
}

interface BackgroundCommand {
  /** What else `--help` says about it. */
  more?: string;
  /** Gives whether everything went well. */
  work: (tools: Tools) => Promise<boolean>;
}

/** Work that Vocator never starts by itself. Each has a lock, so it can run as often as someone likes. */
const commands = {
  'email:send': {
    more: `It also starts the broadcasts whose moment came. An email that the mail service does not take for now waits longer after each try, for a day at most.
When a server stopped in the middle of sending one, nobody knows whether it went out. The timeline of the
contact then says so, and Vocator never sends it twice.`,
    work: async ({ openApp, signal, log }) => (await openApp()).broadcasts.run(signal, log),
  },
  'campaign:run': {
    more: `Nobody waits for a campaign when they send a form, so the first step also happens here. Run it every
minute. A step that does not work is tried again after longer and longer pauses, for a day at most.`,
    work: async ({ openApp, signal, log }) => (await openApp()).campaigns.run(signal, log),
  },
  'bulk-change:run': {
    work: async ({ openApp, signal, log }) => (await openApp()).bulk.run(signal, log),
  },
  'import:run': {
    work: async ({ openApp, signal, log }) => (await openApp()).imports.run(signal, log),
  },
  'duplicate:find': {
    async work({ openApp, signal, log }) {
      const { checkContacts } = await openApp();
      let some = false;
      while (!signal.aborted && (await checkContacts())) {
        some = true;
        await pause();
      }
      if (signal.aborted) {
        log.log('Stopped. The next time goes on from here.');
      } else {
        log.log(some ? 'All contacts are compared.' : 'There was nothing to compare.');
      }
      return true;
    },
  },
  'api:app:notify': {
    more: 'When the person who made the app is gone, the administrators get the email.',
    async work({ openApp, signal, log }) {
      const { told, failed } = await (await openApp()).tellAboutApps(signal);
      if (failed) {
        log.error(`Could not send emails about ${failed} apps. The next time tries again.`);
      } else {
        log.log(told ? `Sent emails about ${told} apps.` : 'No app stops soon.');
      }
      return !failed;
    },
  },
  'form:entry:retry': {
    more: `It tries for 7 days: giving the answers to a contact, and the actions of the form. What went well
never happens twice.`,
    work: async ({ openApp, signal, log }) => (await openApp()).retryEntries(signal, log),
  },
  'form:entry:clean-up': {
    more: `How long entries stay is a setting of each form. Without it, they stay. An anonymous contact goes with its
last entry, unless it has a note, an owner or website visits.`,
    async work({ db, signal, log }) {
      await cleanUpEntries(db, signal, log);
      return true;
    },
  },
  'visit:clean-up': {
    more: `How long visits and anonymous contacts stay is under Settings, Website tracking. A contact with a form
entry, a note or an owner stays. The views per page stay too, because nothing in them is about a person. The devices of clicks
and opens in emails go after the same number of days as visits.`,
    async work({ openApp, signal, log }) {
      await (await openApp()).cleanUpVisits(signal, log);
      return true;
    },
  },
  'bin:clean-up': {
    more: `It deletes one thing after another, with everything that belongs to it. Contact fields go with
cleanup:run. What a plugin put in the bin stays while that plugin does not work.`,
    work: async ({ openApp, signal, log }) => (await openApp()).cleanUpBin(signal, log),
  },
  'bounce:read': {
    more: `Vocator then stops sending to addresses that do not work. It only looks at emails that came in since the
last time, and never changes or deletes anything in the mailbox.`,
    work: async ({ openApp, signal, log }) => (await openApp()).mailboxes.run(signal, log),
  },
  'domain:check': {
    more: 'The dashboard and the page about email then show what is wrong. It never stops an email.',
    async work({ openApp, log }) {
      const found = await (await openApp()).domains.run();
      if (!found.length) {
        log.log('There is no domain to check. Look under Settings, Email who the senders are.');
      }
      for (const { domain, wrong } of found) {
        if (!wrong.length) {
          log.log(`Nothing is wrong with ${domain}.`);
        } else {
          log.log(`Look at ${wrong.join(', ')} of ${domain}, under Settings, Email.`);
        }
      }
      return true;
    },
  },
  'cleanup:run': {
    more: `These are sign-ins that ended, entries of the activity log that are too old, the values of contact
fields that were deleted 30 days ago, changes of many contacts that ended a day ago, the rows of old
imports, files that nothing needs any more, requests of apps that are older than 7 days, old numbers of the dashboard, tokens of OAuth that
ended, codes of emails that nobody opened in 90 days, and the days in the graphs of scores that are
older than two years.`,
    async work({ db, signal, log, activityDays }) {
      checkActivityDays(activityDays);
      const steps = {
        'sign-ins that ended': () =>
          db.deleteFrom('userSessions').where('expiresAt', '<', new Date()).execute(),
        'old entries of the activity log': () => forgetActivity(db, activityDays),
        'values of deleted contact fields': () => eraseOldFields(db),
        'old changes of many contacts': () => forgetBulkChanges(db),
        'rows of old imports': () => forgetOldImports(db),
        'files of deleted pictures and imports': () => removeDeletedFiles(db),
        'old requests and keys of apps': () => forgetRequests(db),
        'old numbers of the dashboard': () => forgetResults(db),
        'tokens of OAuth that ended': () => forgetTokens(db),
        'codes of emails that nobody opened': () => forgetOpenCodes(db),
        'old days of scores': () => forgetDays(db),
      };
      let good = true;
      for (const [what, step] of Object.entries(steps)) {
        if (signal.aborted) {
          break;
        }
        try {
          await step();
          log.log(`Done: ${what}`);
        } catch (error) {
          // One problem does not keep the rest.
          good = false;
          log.error(`Could not delete the ${what}.`, error);
        }
      }
      return good;
    },
  },
} satisfies Record<string, BackgroundCommand>;

export type BackgroundName = keyof typeof commands;

export const isBackground = (name = ''): name is BackgroundName => Object.hasOwn(commands, name);

/** Between two parts, others can change a contact. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 10));

/** Runs a command, or says that it is busy already. Gives whether everything went well. */
export async function runBackground(
  name: BackgroundName,
  { log = console, ...tools }: Omit<Tools, 'log'> & { log?: Log },
) {
  const good = await runOnce(tools.db, name, () => commands[name].work({ ...tools, log }));
  if (good !== 'busy') {
    return good;
  }
  log.log(`${name} is busy already, so this one stops.`);
  return true;
}

/** What the commands in the terminal do. */
export async function backgroundCommand(name: BackgroundName, args: string[]) {
  const { values } = parseArgs({ args, options: { help: { type: 'boolean', short: 'h' } } });
  if (values.help) {
    const { more }: BackgroundCommand = commands[name];
    console.log(`${[describe(name), more].filter(Boolean).join('\n')}

Vocator never does this by itself, so run it as often as you like, for example with a cron job.

Usage:
  ${name}

Options:
  -h, --help  Show this text

When it is busy already, a second one stops right away. After an interruption, the next one goes on
where it was.`);
    return true;
  }
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => stop.abort());
  }
  const db = await openDatabase();
  const good = await runBackground(name, {
    ...{ db, signal: stop.signal, activityDays: config.activityDays },
    openApp: () => createApp({ ...config, db }),
  });
  await db.destroy();
  return good;
}
