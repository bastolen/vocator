import { findOption, type FieldRules } from './field-types.ts';
import { sure } from './sure.ts';

/** How the dates in a file are written: 2026-12-31, 31-12-2026 or 12/31/2026. */
export const dateOrders = ['year', 'day', 'month'] as const;
export type DateOrder = (typeof dateOrders)[number];

/**
 * What a cell says. A spreadsheet runs a text that starts with `=` as a formula, so an export puts a `'`
 * in front of it, which goes away again here.
 */
export const readCell = (cell = '') => cell.replace(/^'(?=[=+\-@\t\r])/, '').trim();

const yes = ['yes', 'y', 'true', '1', 'on', 'ja', 'j', 'waar', 'aan', 'x'];
const no = ['no', 'n', 'false', '0', 'off', 'nee', 'onwaar', 'uit'];

/** Turns a text into what the field expects. What does not fit stays as it is, and is refused later. */
export function readForField({ type, options = [] }: FieldRules, text: string, dates: DateOrder) {
  switch (type) {
    case 'yes-no': {
      const word = text.toLowerCase();
      return yes.includes(word) ? true : no.includes(word) ? false : text;
    }
    case 'number':
      // Only when it can mean one thing, because 1,234 is another number in another country.
      return /^[+-]?\d+,(\d{1,2}|\d{4,})$/.test(text) ? text.replace(',', '.') : text;
    case 'choices': {
      if (findOption(options, text)) {
        return [text];
      }
      // A label can have a comma in it, so that is the last thing to try.
      const lists = [/[;|\n]/, /[;|\n,]/].map((separator) =>
        text
          .split(separator)
          .map((one) => one.trim())
          .filter(Boolean),
      );
      return lists.find((list) => list.every((one) => findOption(options, one))) ?? sure(lists[0]);
    }
    case 'date':
      return readDate(text, dates);
    default:
      return text;
  }
}

/**
 * Whether a cell says that someone unsubscribed or is blocked: a yes, or the day that it happened.
 * Nothing when it is not clear.
 */
export function readSince(text: string, dates: DateOrder): Date | boolean | undefined {
  const answer = readForField({ type: 'yes-no' }, text, dates);
  if (typeof answer === 'boolean') {
    return answer;
  }
  const isMoment = /^\d{4}-\d\d-\d\dT\S+$/.test(text);
  const day = isMoment ? text : readDate(text, dates);
  if (!isMoment && !/^\d{4}-\d\d-\d\d$/.test(day)) {
    return;
  }
  const since = new Date(day);
  // Such as February 31, which would become a day in March.
  const isReal =
    !Number.isNaN(since.getTime()) && (isMoment || since.toISOString().startsWith(day));
  return isReal && since.getTime() <= Date.now() ? since : undefined;
}

function readDate(text: string, order: DateOrder) {
  // A spreadsheet can add the time to a date.
  const [date = ''] = text.split(/[T ]/);
  const written = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(date);
  const other = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(date);
  const two = (part: string) => part.padStart(2, '0');
  if (other) {
    return `${other[1]}-${two(sure(other[2]))}-${two(sure(other[3]))}`;
  }
  if (!written || order === 'year') {
    return text;
  }
  const [, first, second, year] = written as unknown as [string, string, string, string];
  const [day, month] = order === 'day' ? [first, second] : [second, first];
  return `${year}-${two(month)}-${two(day)}`;
}

/** The order in which these dates can only be written. Nothing when it can be either. */
export function findDateOrder(texts: string[]): DateOrder | undefined {
  let isWritten = false;
  for (const text of texts) {
    const [, first, second] = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/.exec(text.trim()) ?? [];
    if (!first) {
      continue;
    }
    isWritten = true;
    if (Number(first) > 12) {
      return 'day';
    }
    if (Number(second) > 12) {
      return 'month';
    }
  }
  return isWritten ? undefined : 'year';
}
