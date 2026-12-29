import { setTimeout as wait } from 'node:timers/promises';

import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import type { Settings } from './settings.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    emailPace: { one: boolean; nextAt: Date };
  }
}

/** How many emails go out in a second, when nobody chose something else. */
export const usualPace = 10;
export const mostPace = 1000;

export const Pace = z
  .string()
  .trim()
  .regex(/^\d{1,4}$/, `has to be a whole number from 1 to ${mostPace}`)
  .transform(Number)
  .refine((pace) => pace >= 1 && pace <= mostPace, `has to be from 1 to ${mostPace}`);

/** Mail services only take a number of emails per second. */
export function openPace(settings: Settings) {
  const group = settings({
    name: 'mail.pace',
    settings: { perSecond: { env: 'MAIL_PER_SECOND', rule: Pace } },
  });
  return { ...group, current: async () => (await group.read())?.perSecond ?? usualPace };
}

export type Pacer = ReturnType<typeof createPacer>;

/** Spreads emails over time. All servers and commands with this database share the same pace. */
export function createPacer(db: Kysely<Database>, pace: () => Promise<number>) {
  /** Takes the next place, and gives how many milliseconds that is from now. */
  async function take() {
    const step = 1 / (await pace());
    const { rows } = await sql<{ wait: number }>`
      with before as (
        select greatest(next_at, clock_timestamp()) as at from email_pace for update
      )
      update email_pace set next_at = before.at + ${step} * interval '1 second' from before
      returning extract(epoch from before.at - clock_timestamp())::float8 * 1000 as wait`.execute(
      db,
    );
    return Math.max(0, rows[0]?.wait ?? 0);
  }
  return {
    /** Waits until one more email may go out. */
    async turn(signal?: AbortSignal) {
      const left = await take();
      if (left >= 1) {
        await wait(left, undefined, { signal }).catch(() => {});
      }
    },
    /** For one that someone waits for. It counts, but goes out at once. */
    skip: take,
  };
}
