import type {
  CampaignField,
  Only,
  Unit,
  WaitSettings,
  When,
} from '../../../server/src/campaign-content.ts';
import { sure } from '../sure.ts';
import { campaignWords, type CampaignWords } from './words.ts';

/** Says when a step happens, such as "After 2 days, Mon to Fri, 09:00 to 17:00". */

interface Language {
  language: string;
  locale: string;
}

const wordsOf = ({ language }: Language): CampaignWords =>
  campaignWords[language as keyof typeof campaignWords] ?? campaignWords.en;

/** 1 January 2024 was a Monday, which is day 1. */
export const weekday = (locale: string, day: number, weekday: 'short' | 'long' = 'short') =>
  new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' }).format(Date.UTC(2024, 0, day));

export const period = ({ locale }: Language, amount: number, unit: Unit) =>
  new Intl.NumberFormat(locale, {
    ...{ style: 'unit', unit: unit.slice(0, -1), unitDisplay: 'long' },
  }).format(amount);

const day = ({ locale }: Language, date: string) =>
  new Intl.DateTimeFormat(locale, {
    ...{ day: 'numeric', month: 'long', timeZone: 'UTC' },
    ...(date.slice(0, 4) !== String(new Date().getFullYear()) && { year: 'numeric' }),
  }).format(new Date(date));

function onlyIn(at: Language, only?: Only) {
  if (!only) {
    return [];
  }
  const text = wordsOf(at);
  const { days, from, to } = only;
  const [first = 0] = days;
  const last = days.at(-1) ?? first;
  const isRow = days.length > 2 && last - first === days.length - 1;
  const names = days.map((day) => weekday(at.locale, day));
  return [
    // Every day is as good as none of them.
    ...(days.length === 7 || !days.length
      ? []
      : [isRow ? text.range(sure(names[0]), sure(names.at(-1))) : names.join(', ')]),
    ...(from && to ? [text.range(from, to)] : []),
  ];
}

const join = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(', ');

/** Nothing for a step that happens right away. */
export function sayWhen(at: Language, when?: When) {
  if (!when) {
    return;
  }
  const text = wordsOf(at);
  const start =
    when.type === 'after'
      ? [text.after(period(at, when.amount, when.unit)), when.time]
      : when.type === 'at'
        ? [when.date && day(at, when.date), when.time]
        : [];
  return join([...start, ...onlyIn(at, when.only)]) || undefined;
}

/** What someone waits for, such as "2 days" or "3 days before First lesson". */
export function sayWait(
  at: Language,
  wait: WaitSettings,
  fields: Pick<CampaignField, 'id' | 'title'>[],
) {
  const text = wordsOf(at);
  const only = onlyIn(at, wait.only);
  if (wait.for === 'period') {
    return join([period(at, wait.amount, wait.unit), wait.time, ...only]);
  }
  if (wait.for === 'date') {
    return wait.date ? join([text.until(day(at, wait.date)), wait.time, ...only]) : undefined;
  }
  if (!wait.field) {
    return;
  }
  const field = fields.find(({ id }) => id === wait.field)?.title ?? text.goneField;
  const days = period(at, wait.days, 'days');
  const moment = !wait.days
    ? text.onDate(field)
    : wait.side === 'before'
      ? text.beforeDate(days, field)
      : text.afterDate(days, field);
  return join([moment, wait.yearly && text.everyYear, wait.time, ...only]);
}
