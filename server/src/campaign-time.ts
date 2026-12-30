import {
  isLong,
  type CampaignStep,
  type Only,
  type WaitSettings,
  type When,
} from './campaign-content.ts';

/**
 * When a step of a campaign happens. Days and hours are those of a time zone, so a day can have 23 or
 * 25 hours, and 09:00 is always 09:00.
 */

type Zoned = Temporal.ZonedDateTime;

export interface Clock {
  /** The moment that someone came at the step. */
  from: Date;
  timeZone: string;
  /** The date in the entry or of the contact that a step waits for. */
  valueOf?: (field: string) => unknown;
}

const toZoned = (moment: Date, timeZone: string) =>
  Temporal.Instant.fromEpochMilliseconds(moment.getTime()).toZonedDateTimeISO(timeZone);
const toDate = (moment: Zoned) => new Date(moment.epochMilliseconds);

/** The first moment that fits, which is this one when it does. */
export function nextAllowed(moment: Date, only: Only | undefined, timeZone: string): Date {
  if (!only?.days.length) {
    return moment;
  }
  const now = toZoned(moment, timeZone);
  // One day more than a week, for when it is too late today.
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = now.toPlainDate().add({ days: ahead });
    if (!only.days.includes(day.dayOfWeek)) {
      continue;
    }
    const at = (time: string) => day.toZonedDateTime({ timeZone, plainTime: time });
    const start = only.from ? at(only.from) : day.toZonedDateTime(timeZone);
    const end = only.to ? at(only.to) : day.add({ days: 1 }).toZonedDateTime(timeZone);
    if (now.epochMilliseconds < end.epochMilliseconds) {
      return new Date(Math.max(moment.getTime(), start.epochMilliseconds));
    }
  }
  return moment;
}

/** When a step happens for someone who comes at it now. A moment that has passed holds nobody. */
export function momentOf(time: When | WaitSettings | undefined, clock: Clock): Date {
  if (!time) {
    return clock.from;
  }
  const found = wantedBy(time, clock);
  const moment = found && found > clock.from ? found : clock.from;
  return nextAllowed(moment, time.only, clock.timeZone);
}

/**
 * The moment that someone chose, before the days and hours in which it may happen. Nothing without
 * a date.
 */
function wantedBy(time: When | WaitSettings, { from, timeZone, valueOf }: Clock) {
  const now = toZoned(from, timeZone);
  if ('amount' in time) {
    const later = now.add({ [time.unit]: time.amount });
    return toDate(isLong(time.unit) && time.time ? later.withPlainTime(time.time) : later);
  }
  if ('date' in time) {
    if (!time.date) {
      return;
    }
    return toDate(
      Temporal.PlainDate.from(time.date).toZonedDateTime({
        ...{ timeZone, plainTime: time.time || '00:00' },
      }),
    );
  }
  if (!('field' in time)) {
    return;
  }
  const day = readDay(valueOf?.(time.field), timeZone);
  if (!day) {
    return;
  }
  const { days, side, yearly } = time;
  const atDay = (day: Temporal.PlainDate) =>
    day
      .add({ days: side === 'before' ? -days : days })
      .toZonedDateTime({ timeZone, plainTime: time.time || '00:00' });
  if (!yearly) {
    return toDate(atDay(day));
  }
  // In a normal year, February 29 is on the 28th. The days before or after can be in another year.
  const birthday = day.toPlainMonthDay();
  for (let year = now.year - 1 - Math.ceil(days / 365); ; year++) {
    const moment = atDay(birthday.toPlainDate({ year }));
    if (moment.epochMilliseconds >= now.epochMilliseconds) {
      return toDate(moment);
    }
  }
}

/** The day of a date, or of a moment in this time zone. Nothing for something else. */
function readDay(value: unknown, timeZone: string) {
  if (typeof value !== 'string') {
    return;
  }
  try {
    return value.length === 10
      ? Temporal.PlainDate.from(value)
      : toZoned(new Date(value), timeZone).toPlainDate();
  } catch {
    // It is no date.
  }
}

/** The contact fields and answers that decide when it is the turn of a step. */
export function fieldsOfTime({ type, when, settings }: CampaignStep) {
  const time = type === 'wait' ? (settings as WaitSettings) : when;
  if (!time) {
    return [];
  }
  return [
    ...('field' in time && time.field ? [time.field] : []),
    ...(time.ownZone ? ['contact:time_zone'] : []),
  ];
}
