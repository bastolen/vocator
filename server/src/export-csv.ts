import type { ExportFormat, ExportValue } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';

/** How the file says some things, in the language of who downloads it. */
export interface CsvWords {
  yes: string;
  no: string;
}

/** So a spreadsheet knows that accents are written in UTF-8. */
const start = '\uFEFF';
/** Sending every line on its own is slow. */
const enough = 64 * 1024;

/** An ordinary CSV file, with a comma between the values. */
export const csv = ({ yes, no }: CsvWords, timeZone: string): ExportFormat =>
  async function* ({ columns, rows }) {
    let text = start + lineOf(columns.map(({ title }) => title));
    for await (const row of rows) {
      text += lineOf(
        row.map((value, index) => {
          if (typeof value === 'boolean') {
            return value ? yes : no;
          }
          if (value !== null && sure(columns[index]).type === 'date-time') {
            return timeIn(timeZone, value);
          }
          return textOf(value);
        }),
      );
      if (text.length < enough) {
        continue;
      }
      yield text;
      text = '';
    }
    yield text;
  };

/** Several values have a semicolon between them, because an option can have a comma in it. */
function textOf(value: ExportValue) {
  if (value === null) {
    return '';
  }
  if (Array.isArray(value)) {
    return value.join('; ');
  }
  // A very large or small number would otherwise be written as 1e+21.
  if (typeof value === 'number' && String(value).includes('e')) {
    return value.toLocaleString('en', { useGrouping: false, maximumSignificantDigits: 21 });
  }
  return String(value);
}

/** The time on the clock there, with the difference to UTC, such as 2026-12-31T20:00:00+01:00. */
const timeIn = (timeZone: string, value: ExportValue) =>
  Temporal.Instant.from(String(value))
    .toZonedDateTimeISO(timeZone)
    .toString({ timeZoneName: 'never' });

const lineOf = (cells: string[]) =>
  `${cells.map((cell) => `"${withoutFormula(cell).replaceAll('"', '""')}"`).join()}\r\n`;

/**
 * A spreadsheet runs a text such as =1+1, which someone could have filled in on a website. With a `'` in
 * front it stays a text. Numbers and phone numbers stay as they are.
 */
const withoutFormula = (cell: string) =>
  /^[=+\-@\t\r]/.test(cell) && !/^[+-][\d\s()./-]+$/.test(cell) ? `'${cell}` : cell;
