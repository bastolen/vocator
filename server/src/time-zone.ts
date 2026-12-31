import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import type { Settings } from './settings.ts';

export const TimeZone = z
  .string()
  .trim()
  .refine(isTimeZone, 'has to be a time zone, such as Europe/Amsterdam');

function isTimeZone(timeZone: string) {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone }));
  } catch {
    return false;
  }
}

/** Decides when a day starts, for example in the rules of segments. */
export function openTimeZone(settings: Settings) {
  const group = settings({
    name: 'time-zone',
    settings: { timeZone: { env: 'TIME_ZONE', rule: TimeZone } },
  });
  return {
    ...group,
    current: async (from?: Kysely<Database>) => (await group.read(from))?.timeZone ?? 'UTC',
  };
}

/** The day that it is there. */
export const dayIn = (timeZone: string, moment: Date) =>
  Temporal.Instant.fromEpochMilliseconds(moment.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();

/** The moment that a day starts there. */
export const startOfDay = (timeZone: string, day: string) =>
  new Date(Temporal.PlainDate.from(day).toZonedDateTime(timeZone).epochMilliseconds);
