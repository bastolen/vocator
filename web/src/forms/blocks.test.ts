import { expect, test } from 'vitest';

import {
  allBlocks,
  type FormBlock,
  type Question,
  type WithOptions,
} from '../../../server/src/form-content.ts';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import {
  changeOption,
  duplicate,
  followOptions,
  insertOptions,
  keepNames,
  linesOf,
  kindGroups,
  newBlock,
  removeOption,
  setOptions,
  withTitle,
} from './blocks.ts';
import { formWords } from './words.ts';

let last = 0;
const newId = () => `new-${++last}`;
const email: Question = { id: 'e', type: 'email', title: 'Email', name: 'email', field: 'email' };
const course: WithOptions = {
  ...{ id: 'c', type: 'dropdown', title: 'Course', name: 'course' },
  options: [
    { label: 'Clay', value: 'Clay' },
    { label: 'Paint', value: 'Paint' },
  ],
};
const never = () => false;

test('every kind can be added, with a name that no other question has', () => {
  let blocks: FormBlock[] = [];
  for (const type of kindGroups.flatMap(({ kinds }): readonly Json[] => [...kinds, ...kinds])) {
    blocks = [...blocks, newBlock(type, newId(), blocks, formWords.en)];
  }
  const names = blocks.flatMap((block) => ('name' in block && block.name ? [block.name] : []));
  expect(names).toContain('email_address_2');
  expect(new Set(names).size).toBe(names.length);
});

test('the first question for an email address fills that field, and the next one nothing', () => {
  expect(newBlock('email', 'a', [], formWords.en)).toMatchObject({ field: 'email' });
  expect(newBlock('email', 'a', [email], formWords.en)).not.toHaveProperty('field');
});

test('the name follows the title until someone chooses one or it is fixed', () => {
  const named = withTitle({ ...course, title: '', name: '' }, 'Which day?', [email], false);
  expect(named.name).toBe('which_day');
  expect(withTitle(named, 'Email', [email, named], false).name).toBe('email_2');
  expect(withTitle({ ...named, name: 'day' }, 'Other', [email], false).name).toBe('day');
  expect(withTitle(named, 'Other', [email], true).name).toBe('which_day');
  expect(withTitle(named, '', [email], false).name).toBe('');
});

test('a copy has its own names and fills no contact field', () => {
  const row: FormBlock = {
    ...{ id: 'r', type: 'columns' },
    columns: [
      { width: 1, blocks: [email] },
      { width: 1, blocks: [{ ...email, id: 'f', name: 'email_2' }] },
    ],
  };
  const copy = duplicate(row, [row], newId);
  const [, one, two] = allBlocks([copy]);
  expect(one).toMatchObject({ name: 'email_3' });
  expect(two).toMatchObject({ name: 'email_2_2' });
  expect(one).not.toHaveProperty('field');
  expect(new Set(allBlocks([row, copy]).map(({ id }) => id)).size).toBe(6);
});

test('the value of an option follows its label, unless something knows that value', () => {
  expect(sure(changeOption(course, 0, { label: 'Wood' }, never).options[0]).value).toBe('Wood');
  const kept = changeOption(course, 0, { label: 'Wood' }, (value) => value === 'Clay');
  expect(kept.options[0]).toEqual({ label: 'Wood', value: 'Clay' });
});

test('the default goes along with its option', () => {
  const clay = { ...course, default: 'Clay' } as WithOptions;
  expect(changeOption(clay, 0, { value: 'x' }, never).default).toBe('x');
  expect(changeOption(clay, 1, { value: 'x' }, never).default).toBe('Clay');
  expect(removeOption(clay, 0).default).toBeUndefined();
  expect(setOptions(clay, [sure(course.options[1])]).default).toBeUndefined();
  const both = { ...course, type: 'checkboxes', default: ['Clay', 'Paint'] } as WithOptions;
  expect(removeOption(both, 0).default).toEqual(['Paint']);
});

test('a published question keeps its name, also in columns', () => {
  const published = new Map([['e', email]]);
  const other = { ...email, name: 'other' };
  const row: FormBlock = { id: 'r', type: 'columns', columns: [{ width: 1, blocks: [other] }] };
  const [first, second] = keepNames([other, row], published);
  expect(first).toMatchObject({ name: 'email' });
  expect(second).toMatchObject({ columns: [{ blocks: [{ name: 'email' }] }] });
});

const isClay = { match: 'all' as const, rules: [{ on: 'c', is: 'any' as const, value: ['Clay'] }] };

test('a condition follows the value of an option, and not another order of the options', () => {
  const blocks: FormBlock[] = [course, { ...email, showIf: isClay }];
  const wood = changeOption(course, 0, { value: 'Wood' }, never);
  expect(followOptions(blocks, course, wood)[1]).toMatchObject({
    showIf: { rules: [{ on: 'c', value: ['Wood'] }] },
  });
  const turned = setOptions(course, course.options.toReversed());
  expect(followOptions(blocks, course, turned)).toBe(blocks);
});

test('in a copy of a group, a condition is about the question in that copy', () => {
  const group: FormBlock = {
    ...{ id: 'g', type: 'section' },
    blocks: [course as never, { ...email, showIf: isClay }],
  };
  const copy = duplicate(group, [group], newId) as Extract<FormBlock, { type: 'section' }>;
  const [first, second] = copy.blocks;
  expect(second).toMatchObject({ name: 'email_2', showIf: { rules: [{ on: sure(first).id }] } });
  expect(sure(first).id).not.toBe('c');
});

test('a pasted list gives each line once, without dashes, and no more than fit', () => {
  expect(linesOf('- Clay\r\n\n * Paint \nClay\n-5 degrees')).toEqual([
    'Clay',
    'Paint',
    '-5 degrees',
  ]);
  const labels = (block: WithOptions) => block.options.map(({ label }) => label);
  expect(labels(insertOptions(course, 1, ['Wood', 'Glass']))).toEqual([
    ...['Clay', 'Wood', 'Glass', 'Paint'],
  ]);
  const many = Array.from({ length: 600 }, (_, index) => `${index}`);
  expect(insertOptions(course, 2, many).options).toHaveLength(500);
});
