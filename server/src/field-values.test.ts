import { expect, test } from 'vitest';

import { FieldName, suggestName, type FieldRules } from './field-types.ts';
import { readValue } from './field-values.ts';

const fails = (rules: FieldRules, given: unknown) =>
  expect(() => readValue(rules, given), JSON.stringify(given)).toThrow();

test('a name comes from the title and always fits in a merge tag', () => {
  expect(suggestName('Favorite course')).toBe('favorite_course');
  expect(suggestName('  Één keuze: 2e | {test} ')).toBe('een_keuze_2e_test');
  expect(suggestName('2nd address')).toBe('nd_address');
  expect(suggestName('日本')).toBe('field');
  expect(suggestName(`${'a'.repeat(59)} b`)).toBe('a'.repeat(59));
  for (const name of ['', 'First', 'a.b', 'a:b', 'a|b', 'a b', '_a', '1a', 'a'.repeat(61)]) {
    expect(FieldName.safeParse(name).success, name).toBe(false);
  }
});

test('nothing empties a field of any type', () => {
  for (const given of [null, '', '  ', []]) {
    expect(readValue({ type: 'number' }, given)).toBe(null);
  }
  // These are values, not nothing.
  expect(readValue({ type: 'number' }, 0)).toBe(0);
  expect(readValue({ type: 'yes-no' }, false)).toBe(false);
});

test('a text can have a maximum length', () => {
  expect(readValue({ type: 'text', maxLength: 4 }, ' Anna ')).toBe('Anna');
  fails({ type: 'text', maxLength: 4 }, 'Sanne');
  fails({ type: 'text' }, 5);
});

test('a number stays between the lowest and the highest', () => {
  const rules: FieldRules = { type: 'number', least: 0, most: 10 };
  expect(readValue(rules, '2.5')).toBe(2.5);
  expect(readValue(rules, 10)).toBe(10);
  for (const given of [-1, 11, '1,5', '1e1', 'ten', Infinity, NaN]) {
    fails(rules, given);
  }
});

test('a date has to exist, and a time is kept in UTC', () => {
  expect(readValue({ type: 'date' }, '2028-02-29')).toBe('2028-02-29');
  fails({ type: 'date' }, '2027-02-29');
  fails({ type: 'date' }, '1-2-2027');
  const time = readValue({ type: 'date-time' }, '2026-12-24T15:00:00+01:00');
  expect(time).toBe('2026-12-24T14:00:00.000Z');
  fails({ type: 'date-time' }, '2026-12-24T15:00:00');
});

test('an option is found by its value and its label, and the value counts first', () => {
  const options = [
    { label: 'Netherlands', value: 'NL' },
    { label: 'NL', value: 'other' },
  ];
  expect(readValue({ type: 'choice', options }, 'netherlands')).toBe('NL');
  expect(readValue({ type: 'choice', options }, 'nl')).toBe('NL');
  expect(readValue({ type: 'choices', options }, ['NL', 'Netherlands', 'other'])).toEqual([
    'NL',
    'other',
  ]);
  fails({ type: 'choice', options }, 'Belgium');
  fails({ type: 'choices', options }, ['NL', 'Belgium']);
});

test('only a web address is a web address', () => {
  expect(readValue({ type: 'url' }, ' https://example.com/a ')).toBe('https://example.com/a');
  for (const given of ['javascript:alert(1)', 'example.com', 'https://', 'mailto:a@b.nl']) {
    fails({ type: 'url' }, given);
  }
});
