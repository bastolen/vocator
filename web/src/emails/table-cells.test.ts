import { expect, test } from 'vitest';

import { Content, tableLimits, type Part, type Table } from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import {
  addColumn,
  addRow,
  fillCells,
  moveColumn,
  moveRow,
  readTabs,
  removeColumn,
  removeRow,
  setAlign,
  setCell,
} from './table-cells.ts';

const cell = (text: string): Part[] => (text ? [{ type: 'text', text }] : []);
const cells = (rows: string) => rows.split('/').map((row) => row.split(',').map(cell));
const make = (rows: string, more: Partial<Table> = {}): Table => ({
  ...{ id: 't', type: 'table', rows: cells(rows) },
  ...more,
});
/** Short to compare: `a,b/c,d`. */
const show = (table: Table) => {
  // Whatever someone does, the server has to accept it.
  Content.parse({ format: 3, subject: [], preview: [], blocks: [table] });
  return table.rows
    .map((row) => row.map((parts) => parts.map((part) => 'text' in part && part.text).join('')))
    .join('/');
};
const table = make('a,b,c/d,e,f', { aligns: ['start', 'center', 'end'] });

test('rows come, go and move', () => {
  expect(show(addRow(table, 1))).toBe('a,b,c/,,/d,e,f');
  expect(show(addRow(table, 2))).toBe('a,b,c/d,e,f/,,');
  expect(show(removeRow(table, 0))).toBe('d,e,f');
  expect(show(moveRow(table, 0, 1))).toBe('d,e,f/a,b,c');
  expect(show(setCell(table, 1, 2, cell('x')))).toBe('a,b,c/d,e,x');
});

test('columns take their text align along', () => {
  const added = addColumn(table, 1);
  expect(show(added)).toBe('a,,b,c/d,,e,f');
  expect(added.aligns).toEqual(['start', 'start', 'center', 'end']);
  const removed = removeColumn(table, 0);
  expect(show(removed)).toBe('b,c/e,f');
  expect(removed.aligns).toEqual(['center', 'end']);
  const moved = moveColumn(table, 2, 0);
  expect(show(moved)).toBe('c,a,b/f,d,e');
  expect(moved.aligns).toEqual(['end', 'start', 'center']);
  expect(setAlign(make('a,b'), 1, 'end').aligns).toEqual(['start', 'end']);
  // Nobody chose something, so there is nothing to keep.
  expect(addColumn(make('a,b'), 0)).not.toHaveProperty('aligns');
});

test('pasted cells go over the ones that are there, and the table grows', () => {
  const inside = fillCells(table, 0, 1, cells('1,2'));
  expect(show(inside.table)).toBe('a,1,2/d,e,f');
  expect(inside.cut).toBe(false);
  expect(show(fillCells(table, 1, 2, cells('1,2/3')).table)).toBe('a,b,c,/d,e,1,2/,,3,');
  const large = fillCells(table, 1, 1, Array(200).fill(Array(20).fill(cell('x'))));
  expect(large.cut).toBe(true);
  expect(large.table.rows).toHaveLength(tableLimits.rows);
  expect(large.table.rows[0]).toHaveLength(tableLimits.columns);
  show(large.table);
});

test('text from a spreadsheet becomes cells', () => {
  const read = (text: string) => readTabs(text) && show({ ...table, rows: sure(readTabs(text)) });
  expect(readTabs('just a text')).toBeUndefined();
  expect(read('a\tb\r\nc\td\r\n')).toBe('a,b/c,d');
  expect(read('a\t\n\tb')).toBe('a,/,b');
  expect(read('"one\ntwo"\t"say ""hi"""')).toBe('one\ntwo,say "hi"');
  expect(read('5" wide\tb')).toBe('5" wide,b');
});
