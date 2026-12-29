import { expect, test } from 'vitest';

import type { Columns } from '../../../server/src/dashboard-layout.ts';
import { addPart, crossPart, removePart, stepPart } from './columns.ts';

const columns: Columns = [['a', 'b', 'c'], ['d']];

test('a step stays in the column when both are next to each other', () => {
  expect(stepPart(columns, 'b', -1, true)).toEqual([['b', 'a', 'c'], ['d']]);
  // The same value, so nothing gets saved.
  expect(stepPart(columns, 'c', 1, true)).toBe(columns);
});

test('a step goes on in the other column when they are under each other', () => {
  expect(stepPart(columns, 'c', 1, false)).toEqual([
    ['a', 'b'],
    ['c', 'd'],
  ]);
  expect(stepPart(columns, 'd', -1, false)).toEqual([['a', 'b', 'c', 'd'], []]);
  expect(stepPart(columns, 'd', 1, false)).toBe(columns);
});

test('a part crosses to the same height, or to the end of a shorter column', () => {
  expect(crossPart(columns, 'a')).toEqual([
    ['b', 'c'],
    ['a', 'd'],
  ]);
  expect(crossPart(columns, 'c')).toEqual([
    ['a', 'b'],
    ['d', 'c'],
  ]);
});

test('a part gets added to the shortest column', () => {
  expect(addPart(columns, 'e')).toEqual([
    ['a', 'b', 'c'],
    ['d', 'e'],
  ]);
  expect(addPart([[], []], 'e')).toEqual([['e'], []]);
  expect(removePart(columns, 'b')).toEqual([['a', 'c'], ['d']]);
});
