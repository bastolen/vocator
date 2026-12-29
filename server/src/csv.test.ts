import { expect, test } from 'vitest';

import { findStart, readRows, type CsvPlace } from './csv.ts';
import { findDateOrder, readCell, readForField } from './import-values.ts';

/** In parts of this size, which can end anywhere. */
function read(text: string, size = Infinity) {
  const file = Buffer.from(text);
  const { separator, ...start } = findStart(file);
  let from: CsvPlace = start;
  const rows: { number: number; cells: string[] }[] = [];
  for (let end = from.position; end < file.length;) {
    end = Math.min(file.length, end + size);
    const part = file.subarray(from.position, end);
    const format = { encoding: 'utf-8', separator } as const;
    for (const { next, ...row } of readRows(part, from, format, end === file.length)) {
      rows.push(row);
      from = next;
    }
  }
  return rows;
}
const cells = (file: string) => read(file).map(({ cells }) => cells);

test('finds out the separator', () => {
  const two = [
    ['Email', 'Name'],
    ['a@example.com', 'Ada'],
  ];
  for (const separator of [',', ';', '\t', '|']) {
    expect(cells(two.map((row) => row.join(separator)).join('\r\n'))).toEqual(two);
  }
  expect(cells('Name;City\nDe Wit, Sanne;Utrecht, NL\nBakker, Jo;Ede')[1]).toEqual([
    ...['De Wit, Sanne', 'Utrecht, NL'],
  ]);
  expect(cells('sep=|\r\na|b,c')).toEqual([['a', 'b,c']]);
  expect(cells('Email\na@example.com')).toEqual([['Email'], ['a@example.com']]);
});

test('reads quotes, lines in a cell and empty rows', () => {
  expect(read('a,b\n"one ""two""","x\ny"\n\n,\nlast,')).toEqual([
    { number: 1, cells: ['a', 'b'] },
    { number: 2, cells: ['one "two"', 'x\ny'] },
    { number: 5, cells: ['last', ''] },
  ]);
  expect(cells('5" pipe,b\nc,d')).toEqual([
    ['5" pipe', 'b'],
    ['c', 'd'],
  ]);
  expect(() => read('a,b\n"never ends,c')).toThrow(/never ends/);
});

test('reads the same in parts of any size', () => {
  const file = '\ufeffNaam;Plaats\r\n"De ""Wit""; Zoë";Łódź\r\n\r\n"a\r\nb";😀\rc;d\n';
  const all = read(file);
  expect(all).toEqual([
    { number: 1, cells: ['Naam', 'Plaats'] },
    { number: 2, cells: ['De "Wit"; Zoë', 'Łódź'] },
    { number: 4, cells: ['a\r\nb', '😀'] },
    { number: 5, cells: ['c', 'd'] },
  ]);
  for (let size = 1; size < 40; size++) {
    expect(read(file, size)).toEqual(all);
  }
});

test('takes away what an export puts before a formula', () => {
  expect(readCell("'=1+1")).toBe('=1+1');
  expect(readCell("'s-Hertogenbosch")).toBe("'s-Hertogenbosch");
  expect(readCell(' +31 6 ')).toBe('+31 6');
});

test('reads what people write for each type of field', () => {
  const as = (type: 'number' | 'yes-no' | 'date', text: string, dates = 'day' as const) =>
    readForField({ type }, text, dates);
  expect([as('yes-no', 'Ja'), as('yes-no', 'FALSE'), as('yes-no', 'maybe')]).toEqual([
    ...[true, false, 'maybe'],
  ]);
  expect([as('number', '12,5'), as('number', '1,234'), as('number', '1.5')]).toEqual([
    ...['12.5', '1,234', '1.5'],
  ]);
  expect(as('date', '3-2-2026')).toBe('2026-02-03');
  expect(as('date', '2026-02-03 00:00:00')).toBe('2026-02-03');
  expect(readForField({ type: 'date' }, '2/13/2026', 'month')).toBe('2026-02-13');
  const options = ['Clay', 'Paint, oil'].map((label) => ({ label, value: label.toLowerCase() }));
  const choices = (text: string) => readForField({ type: 'choices', options }, text, 'day');
  expect(choices('Paint, oil')).toEqual(['Paint, oil']);
  expect(choices('Clay; Paint, oil')).toEqual(['Clay', 'Paint, oil']);
  expect(choices('clay,Clay')).toEqual(['clay', 'Clay']);
});

test('sees how dates are written', () => {
  expect(findDateOrder(['2026-01-02', ''])).toBe('year');
  expect(findDateOrder(['1-2-2026', '13-2-2026'])).toBe('day');
  expect(findDateOrder(['1/2/2026', '1/22/2026'])).toBe('month');
  expect(findDateOrder(['1/2/2026'])).toBeUndefined();
});
