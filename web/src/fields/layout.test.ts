import { expect, test } from 'vitest';

import { sure } from '../sure.ts';
import { moveField, moveGroup, stepField, stepGroup } from './layout.ts';

const groups = [
  { id: 'a', title: '', fields: ['email', 'city'] },
  { id: 'b', title: 'Empty', fields: [] },
  { id: 'c', title: 'Course', fields: ['level'] },
];
const short = (some: typeof groups) => some.map(({ id, fields }) => [id, ...fields].join(' '));

test('a field moves within its group and to another one', () => {
  expect(short(moveField(groups, 'email', 'a', 1))).toEqual(['a city email', 'b', 'c level']);
  expect(short(moveField(groups, 'email', 'c', 0))).toEqual(['a city', 'b', 'c email level']);
});

test('step by step a field goes through every group, also an empty one', () => {
  const down = [groups];
  for (let step = 0; step < 4; step++) {
    down.push(stepField(sure(down.at(-1)), 'city', 1));
  }
  expect(down.map((some) => short(some).join(', '))).toEqual([
    'a email city, b, c level',
    'a email, b city, c level',
    'a email, b, c city level',
    'a email, b, c level city',
    'a email, b, c level city',
  ]);
  expect(short(stepField(sure(down[2]), 'city', -1))).toEqual(short(sure(down[1])));
});

test('a group moves with its fields, and stops at the edge', () => {
  expect(short(moveGroup(groups, 'c', 0))).toEqual(['c level', 'a email city', 'b']);
  expect(short(stepGroup(groups, 'a', 1))).toEqual(['b', 'a email city', 'c level']);
  expect(stepGroup(groups, 'a', -1)).toBe(groups);
  expect(stepGroup(groups, 'c', 1)).toBe(groups);
});
