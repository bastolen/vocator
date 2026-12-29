import { sql, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';
import { dayIn } from './time-zone.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    formCounts: {
      formId: string;
      day: string;
      seen: Generated<number>;
      started: Generated<number>;
      sent: Generated<number>;
      spam: Generated<number>;
    };
  }
}

export interface FormResults {
  seen: number;
  started: number;
  sent: number;
  spam: number;
}

export interface FormResultDays extends FormResults {
  /** Every day from old to new, also those without anything. */
  days: { day: string; seen: number; sent: number }[];
}

export type FormCounts = ReturnType<typeof createFormCounts>;

/**
 * Counts per day how often people saw a form, started to fill it in and sent it. It keeps nothing about
 * who that was, so someone who comes back counts again.
 */
export function createFormCounts(db: Kysely<Database>, timeZone: () => Promise<string>) {
  /** The visits that started lately, so one visit does not count again and again. */
  const started = new Set<string>();

  /** Only a number, so a mistake here never stops a visitor. */
  async function add(formId: string, more: Partial<FormResults>, at = new Date()) {
    try {
      const { seen = 0, started = 0, sent = 0, spam = 0 } = more;
      await sql`
        insert into form_counts as known (form_id, day, seen, started, sent, spam)
        values (${formId}, ${dayIn(await timeZone(), at)}::date, greatest(${seen}::int, 0),
          greatest(${started}::int, 0), greatest(${sent}::int, 0), greatest(${spam}::int, 0))
        on conflict (form_id, day) do update set
          seen = known.seen + ${seen}::int, started = known.started + ${started}::int,
          sent = known.sent + ${sent}::int, spam = greatest(known.spam + ${spam}::int, 0)`.execute(
        db,
      );
    } catch (error) {
      console.error('Could not count a visit of a form.', error);
    }
  }

  return {
    add,
    async start(formId: string, visit: string) {
      if (started.has(visit)) {
        return;
      }
      started.add(visit);
      // The oldest one goes first.
      if (started.size > 10_000) {
        started.delete(sure(started.values().next().value));
      }
      await add(formId, { started: 1 });
    },
    /** The last days, with today. */
    async read(formId: string, days = 30): Promise<FormResultDays> {
      const today = dayIn(await timeZone(), new Date());
      const { rows } = await sql<FormResults & { day: string }>`
        select to_char(day, 'YYYY-MM-DD') as day, coalesce(seen, 0) as seen,
          coalesce(started, 0) as started, coalesce(sent, 0) as sent, coalesce(spam, 0) as spam
        from (
          select ${today}::date - ago as day from generate_series(0, ${days - 1}::int) ago
        ) every_day
        left join (select * from form_counts where form_id = ${formId}) counted using (day)
        order by day`.execute(db);
      const sum = (what: keyof FormResults) => rows.reduce((sum, row) => sum + row[what], 0);
      const sent = sum('sent');
      // Whoever sent it also started, although some browsers do not say so.
      const started = Math.max(sum('started'), sent);
      return {
        ...{ seen: Math.max(sum('seen'), started), started, sent, spam: sum('spam') },
        days: rows.map(({ day, seen, sent }) => ({ day, seen, sent })),
      };
    },
  };
}
