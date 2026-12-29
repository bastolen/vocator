import { Router, type Request, type Response } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type {
  Database,
  ServerCheck,
  ServerCheckLine,
  SetupStep as StepOfPlugin,
  User,
} from '@vocator/plugin-kit/server';

import type { Terminal } from './config.ts';
import type { openCountry } from './default-country.ts';
import { fail } from './errors.ts';
import type { Mail } from './mail.ts';
import { notAllowed } from './permissions.ts';
import { findSteps, isStrong } from './second-step.ts';
import type { openTimeZone } from './time-zone.ts';
import type { TrackingSettings } from './tracking-settings.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    setup: {
      id: boolean;
      finishedAt: Date | null;
      /** The keys of the steps. */
      skipped: Generated<string[]>;
    };
  }
}

/** The steps of Vocator itself. The key of one that a plugin adds is like `hello:first`. */
export type OwnStep =
  'account' | 'two-step' | 'basics' | 'email' | 'website' | 'colleagues' | 'server';

export interface SetupStep {
  key: string;
  done: boolean;
  /** Whether someone may go on without it, and whether they did. */
  optional: boolean;
  skipped: boolean;
  /** Only for a step of a plugin. Vocator translates its own. */
  title?: string;
  titles?: Record<string, string>;
}

/** What each step is made of, also one of Vocator. */
interface Step extends Pick<SetupStep, 'key' | 'title' | 'titles'> {
  optional?: boolean;
  done(about: { db: Kysely<Database>; userId?: string }): Promise<boolean>;
}

/** A line that a plugin adds to the server check. */
export interface AddedCheck extends ServerCheckLine {
  /** Of the plugin and the line, like `hello:greetings`. */
  id: string;
}

export type Setup = ReturnType<typeof createSetup>;

const Skipped = z.object({ step: z.string().max(200) });

interface Options {
  db: Kysely<Database>;
  timeZone: ReturnType<typeof openTimeZone>;
  country: ReturnType<typeof openCountry>;
  mail: Mail;
  /** Whether a mail service and a sender are set, so not only the one of `pnpm dev`. */
  hasMail: () => Promise<boolean>;
  tracking: Pick<TrackingSettings, 'groups' | 'read'>;
  publicUrl: string;
  terminal: Pick<Terminal, 'scheduled' | 'folder'>;
  cookiePrefix?: string;
}

/**
 * The steps after installing Vocator. A step has no settings of its own: it is done when what it asks is
 * set, in Vocator or in .env. So administrators share the progress, and can stop halfway.
 */
export function createSetup({
  db,
  timeZone,
  country,
  mail,
  hasMail,
  tracking,
  publicUrl,
  terminal,
  cookiePrefix = 'vocator',
}: Options) {
  // Only for the screen: what the steps show and save has its own checks.
  const cookie = `${cookiePrefix}-setup`;
  const cookieOptions = {
    path: '/auth',
    httpOnly: true,
    sameSite: 'lax',
    secure: publicUrl.startsWith('https:'),
  } as const;

  /** Whether an administrator opened the finished setup again, in this browser. */
  const isReopened = ({ headers }: Request) =>
    Boolean(headers.cookie?.split('; ').includes(`${cookie}=open`));
  const close = (response: Response) => response.clearCookie(cookie, cookieOptions);

  const isFinished = async () => {
    const { finishedAt } = await db
      .selectFrom('setup')
      .select('finishedAt')
      .executeTakeFirstOrThrow();
    return Boolean(finishedAt);
  };

  /** Whether this person still has to go through the steps. */
  const isFor = async (person?: User | null): Promise<boolean> =>
    Boolean(person?.admin) && !(await isFinished());

  const isSet = async (group: { env?: unknown; saved: () => Promise<{ version: number }> }) =>
    Boolean(group.env) || (await group.saved()).version > 0;

  const steps: Step[] = [
    { key: 'account', done: async ({ userId }) => Boolean(userId) },
    {
      key: 'two-step',
      // Everyone has their own second step.
      done: async ({ userId }) => Boolean(userId && isStrong(await findSteps(db, userId))),
    },
    { key: 'basics', done: async () => (await isSet(timeZone)) && (await isSet(country)) },
    { key: 'email', optional: true, done: hasMail },
    {
      key: 'website',
      optional: true,
      // Also when someone chose to leave it off.
      done: async () => {
        const { on, websites } = await tracking.read();
        return on ? websites.length > 0 : isSet(tracking.groups.on);
      },
    },
    {
      key: 'colleagues',
      optional: true,
      done: async () => (await db.selectFrom('users').select('id').limit(2).execute()).length > 1,
    },
  ];
  // Only checks, so it is done once someone finishes. It stays the last one, also after those of plugins.
  const last: Step = { key: 'server', done: isFinished };
  const checks: { id: string; check: ServerCheck }[] = [];

  const findAll = async (userId?: string): Promise<SetupStep[]> => {
    const { skipped } = await db.selectFrom('setup').select('skipped').executeTakeFirstOrThrow();
    return Promise.all(
      [...steps, last].map(async ({ key, title, titles, optional = false, done }) => {
        const isDone = await done({ db, userId });
        return {
          ...{ key, title, titles, optional, done: isDone },
          skipped: optional && !isDone && skipped.includes(key),
        };
      }),
    );
  };

  const stepsFor = async (person: User | null | undefined, reopened: boolean) =>
    person && ((reopened && person.admin) || (await isFor(person))) ? findAll(person.id) : null;

  const router = Router();
  router.use(({ user }, _response, next) => {
    if (!user.admin) {
      throw notAllowed();
    }
    next();
  });

  /** Closes the setup for every administrator. */
  router.post('/finish', async ({ user }, response) => {
    if (
      (await findAll(user.id)).some(
        ({ key, done, optional }) => !done && !optional && key !== 'server',
      )
    ) {
      throw fail(409, 'Not every step of the setup is done yet.', 'setup-not-done');
    }
    await db
      .updateTable('setup')
      .set({ finishedAt: new Date() })
      .where('finishedAt', 'is', null)
      .execute();
    close(response);
    response.json({});
  });

  router.post('/skip', async (request, response) => {
    const { step } = Skipped.parse(request.body);
    if (!steps.some(({ key, optional }) => optional && key === step)) {
      throw fail(400, 'This step cannot be skipped.', 'setup-not-optional');
    }
    await db
      .updateTable('setup')
      .set({ skipped: sql`array_append(array_remove(skipped, ${step}), ${step})` })
      .execute();
    response.json({});
  });

  router.post('/open', (_request, response) => {
    response.cookie(cookie, 'open', cookieOptions).json({});
  });

  /** What the server check shows. */
  router.get('/check', async (request, response) => {
    const { all, service } = await mail.senders();
    const sender = all.find(({ id }) => id === service) ?? all[0];
    response.json({
      publicUrl,
      address: request.ip ?? null,
      sender: sender ? { address: sender.address, service: sender.service } : null,
      scheduled: terminal.scheduled,
      folder: terminal.folder,
      added: await runChecks(),
    });
  });

  const runChecks = async (): Promise<AddedCheck[]> => {
    const lines = await Promise.all(
      checks.map(async ({ id, check }) => {
        const line = await quietly(id, () => check({ db }), undefined);
        return line && { ...line, id };
      }),
    );
    return lines.filter((line) => line !== undefined);
  };

  return {
    /** Adds a step of a plugin. Those can always be skipped. */
    addStep: (
      { key, title, titles }: Required<Pick<SetupStep, 'key' | 'title' | 'titles'>>,
      { done }: StepOfPlugin,
    ) =>
      steps.push({
        ...{ key, title, titles, optional: true },
        done: () => quietly(key, () => done({ db }), false),
      }),
    addCheck: (id: string, check: ServerCheck) => checks.push({ id, check }),
    isFor,
    stepsFor,
    /** For the first visitor, who has no account yet. */
    firstSteps: () => findAll(),
    isReopened,
    close,
    router,
  };
}

/** Asks a plugin, without letting a mistake or a slow answer keep an administrator from the setup. */
async function quietly<Answer>(
  key: string,
  ask: () => Promise<Answer> | Answer,
  otherwise: Answer,
) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(ask),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('It took too long.')), 5000);
      }),
    ]);
  } catch (error) {
    console.error(`Could not ask ${key} for the setup.`, error);
    return otherwise;
  } finally {
    clearTimeout(timer);
  }
}
