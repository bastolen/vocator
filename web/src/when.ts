import { useLanguage } from '@vocator/ui-kit';

import { sure } from './sure.ts';

const minute = 60 * 1000;

/** How many days ago something was, by the calendar. */
function daysAgo(date: Date) {
  const midnight = (day: Date) => new Date(day).setHours(0, 0, 0, 0);
  return Math.round((midnight(new Date()) - midnight(date)) / (24 * 60 * minute));
}

/** Writes a moment the way people say it: "10 minutes ago", "Yesterday, 16:20", "Friday 8 January". */
export function useWhen() {
  const { locale, date } = useLanguage();
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const shorter = new Intl.RelativeTimeFormat(locale, { style: 'short' });
  const capital = (words: string) => sure(words[0]).toLocaleUpperCase(locale) + words.slice(1);

  return {
    /** `short` is for a phone: "10 min ago", "Yesterday", "8 January". */
    moment(value: string, short = false) {
      const then = new Date(value);
      const minutes = Math.floor((Date.now() - then.getTime()) / minute);
      const days = daysAgo(then);
      if (minutes < 2) {
        return capital(relative.format(0, 'second'));
      }
      if (minutes < 60) {
        return (short ? shorter : relative).format(-minutes, 'minute');
      }
      if (short && days < 2) {
        return capital(relative.format(-days, 'day'));
      }
      if (days < 2) {
        return `${capital(relative.format(-days, 'day'))}, ${date(then, { timeStyle: 'short' })}`;
      }
      if (!short && days < 7) {
        return capital(date(then, { weekday: 'long', day: 'numeric', month: 'long' }));
      }
      const thisYear = then.getFullYear() === new Date().getFullYear();
      return date(then, { day: 'numeric', month: 'long', ...(!thisYear && { year: 'numeric' }) });
    },
    /** The heading above everything of one day: "Today" or "Friday 8 January". */
    heading(then: Date) {
      const days = daysAgo(then);
      if (days < 2) {
        return capital(relative.format(-days, 'day'));
      }
      const thisYear = then.getFullYear() === new Date().getFullYear();
      return capital(
        date(then, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          ...(!thisYear && { year: 'numeric' }),
        }),
      );
    },
    /** How long it still takes: "In 48 hours" or "In 3 days". What has just passed is "Now". */
    ahead(value: string) {
      const then = new Date(value);
      const minutes = Math.round((then.getTime() - Date.now()) / minute);
      const hours = Math.round(minutes / 60);
      return capital(
        minutes < 1
          ? relative.format(0, 'second')
          : minutes < 60
            ? relative.format(minutes, 'minute')
            : hours <= 48
              ? relative.format(hours, 'hour')
              : relative.format(-daysAgo(then), 'day'),
      );
    },
    /** Only the day: "yesterday" or "3 days ago". */
    day: (value: string) => relative.format(-daysAgo(new Date(value)), 'day'),
  };
}
