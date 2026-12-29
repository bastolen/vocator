import { Router, type Request, type Response } from 'express';
import type { Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import type { Terminal } from './config.ts';
import type { openCountry } from './default-country.ts';
import { fail } from './errors.ts';
import type { Mail } from './mail.ts';
import { notAllowed } from './permissions.ts';
import { findSteps, isStrong } from './second-step.ts';
import type { openTimeZone } from './time-zone.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    setup: { id: boolean; finishedAt: Date | null };
  }
}

export interface SetupStep {
  key: 'account' | 'two-step' | 'basics' | 'server';
  done: boolean;
}

export type Setup = ReturnType<typeof createSetup>;

interface Options {
  db: Kysely<Database>;
  timeZone: ReturnType<typeof openTimeZone>;
  country: ReturnType<typeof openCountry>;
  mail: Mail;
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

  const isSet = async (group: typeof timeZone | typeof country) =>
    Boolean(group.env) || (await group.saved()).version > 0;

  const findAll = async (userId?: string): Promise<SetupStep[]> => [
    { key: 'account', done: Boolean(userId) },
    // Everyone has their own second step.
    { key: 'two-step', done: Boolean(userId && isStrong(await findSteps(db, userId))) },
    { key: 'basics', done: (await isSet(timeZone)) && (await isSet(country)) },
    // Only checks, so it is done once someone finishes.
    { key: 'server', done: await isFinished() },
  ];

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
    if ((await findAll(user.id)).some(({ key, done }) => !done && key !== 'server')) {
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
    });
  });

  return {
    isFor,
    stepsFor,
    /** For the first visitor, who has no account yet. */
    firstSteps: () => findAll(),
    isReopened,
    close,
    router,
  };
}
