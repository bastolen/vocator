import { expect, test } from 'vitest';

import { readGiven, toPluginStart } from './campaign-plugin-starts.ts';

const field = (name: string, type: 'text' | 'number' | 'date' | 'date-time' | 'yes-no') => ({
  ...{ name, title: name, titles: {}, type },
});
const ordered = toPluginStart(
  { id: 'shop', title: 'Shop', titles: {} },
  {
    ...{ key: 'ordered', title: 'Someone orders', titles: {} },
    fields: [
      ...[field('total', 'number'), field('day', 'date'), field('at', 'date-time')],
      ...[field('gift', 'yes-no'), field('note', 'text')],
    ],
  },
);

test('what a plugin gives is kept in the way that steps use it', () => {
  const at = new Date('2027-03-31T10:00:00Z');
  const values = { total: 12.5, day: '2027-03-31', at, gift: false, note: '' };
  expect(readGiven(ordered, values)).toMatchObject({
    start: 'shop:ordered',
    values: { total: 12.5, day: '2027-03-31', at: at.toISOString(), gift: false },
  });
  expect(readGiven(ordered, { note: null }).values).toEqual({});
});

test.each([
  ['a field that is not there', { price: 1 }, '"price" is not a field of the start "shop:ordered"'],
  ['a name of every object', { constructor: 'x' }, '"constructor" is not a field'],
  ['a number as a text', { total: '12' }, 'The value of "total" is not of the type "number"'],
  ['a day that is not one', { day: '31-03-2027' }, 'not of the type "date"'],
  ['a moment that is not one', { at: 'tomorrow' }, 'not of the type "date-time"'],
])('%s is refused', (_what, values, message) => {
  expect(() => readGiven(ordered, values)).toThrow(message);
});
