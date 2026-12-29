import { sql, type Kysely, type RawBuilder, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import type { Settings } from './settings.ts';
import { dayIn, startOfDay } from './time-zone.ts';

export const mostEmails = 100;
export const mostLimitDays = 365;

const whole = (least: number, most: number) => {
  const message = `has to be a whole number from ${least} to ${most}`;
  return z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, message)
    .transform(Number)
    .refine((number) => number >= least && number <= most, message);
};

export const Limit = {
  /** 0 is no limit. */
  emails: whole(0, mostEmails),
  days: whole(1, mostLimitDays),
};

/** How many marketing emails someone can have had, from this moment on. */
export interface ReachedAt {
  emails: number;
  days: number;
  since: Date;
}

/** The most marketing emails that someone gets in a number of days. There is no limit at first. */
export function openLimit(settings: Settings, timeZone: () => Promise<string>) {
  const group = settings({
    name: 'mail.limit',
    settings: {
      emails: { env: 'MAIL_LIMIT_EMAILS', rule: Limit.emails },
      days: { env: 'MAIL_LIMIT_DAYS', rule: Limit.days },
    },
  });
  const current = async () => (await group.read()) ?? { emails: 0, days: 7 };
  return {
    ...{ ...group, current },
    /** The limit of today, or nothing when there is none. */
    async today(now = new Date()): Promise<ReachedAt | undefined> {
      const { emails, days } = await current();
      if (!emails) {
        return;
      }
      // Whole days, so a newsletter of every Monday at ten is not a few seconds too early.
      const zone = await timeZone();
      const first = Temporal.PlainDate.from(dayIn(zone, now)).subtract({ days: days - 1 });
      return { emails, days, since: startOfDay(zone, first.toString()) };
    },
  };
}
export type EmailLimit = ReturnType<typeof openLimit>;

/** The day that this contact can get a marketing email again. Nothing when they can get one now. */
export async function fullUntil(
  db: Kysely<Database>,
  contactId: string,
  { emails, days, since }: ReachedAt,
  timeZone: string,
) {
  // When this one no longer counts, there is room for one more.
  const last = await db
    .selectFrom('sentEmails')
    .select('startedAt')
    .where('contactId', '=', contactId)
    .where('kind', '=', 'marketing')
    .where('status', 'in', ['sending', 'sent', 'unclear'])
    .where('startedAt', '>=', since)
    .orderBy('startedAt', 'desc')
    .offset(emails - 1)
    .limit(1)
    .executeTakeFirst();
  if (!last?.startedAt) {
    return;
  }
  const day = Temporal.PlainDate.from(dayIn(timeZone, last.startedAt)).add({ days });
  return startOfDay(timeZone, day.toString());
}

/** Whether this contact got so many marketing emails, whoever sent them. */
export const reachedLimit = (contactId: RawBuilder<unknown>, { emails, since }: ReachedAt) =>
  sql<SqlBool>`(
    select count(*) from sent_emails recent
    where recent.contact_id = ${contactId} and recent.kind = 'marketing'
      and recent.status in ('sending', 'sent', 'unclear') and recent.started_at >= ${since}
  ) >= ${emails}`;
