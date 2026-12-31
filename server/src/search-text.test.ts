import { expect, test } from 'vitest';

import { phoneWays } from './fuzzy.ts';
import { byRank, findMarks, hasWords, isEnough, searchWords } from './search-text.ts';

const marked = (typed: string, text: string) =>
  findMarks(typed, text).map(([start, end]) => text.slice(start, end));

test('words have no capitals and accents, and only signs are no word', () => {
  expect(searchWords('  José  de JOSÉ - Øster ')).toEqual(['jose', 'de', 'oster']);
  expect(isEnough('a')).toBe(false);
  expect(isEnough('- .')).toBe(false);
  expect(isEnough('a b')).toBe(true);
  expect(isEnough('ja')).toBe(true);
});

test('two letters are the start of a word, and three can be anywhere', () => {
  expect(hasWords(['ja'], 'Jan')).toBe(true);
  expect(hasWords(['ja'], 'Anja Smit')).toBe(false);
  expect(hasWords(['ja'], 'Anja Jansen')).toBe(true);
  expect(hasWords(['nja'], 'Anja')).toBe(true);
  expect(hasWords(['bakker', 'sanne'], 'Sanne Bakker')).toBe(true);
  expect(hasWords(['bakker', 'sanne'], 'Sanne', 'bakker@example.com')).toBe(true);
  expect(hasWords(['bakker', 'jan'], 'Sanne Bakker')).toBe(false);
});

test('what is exactly it comes first, then what starts with it', () => {
  const items = [
    { title: 'Bejan' },
    { title: 'Piet Jansen' },
    { title: 'Jan Smit' },
    { title: 'Zoë', exact: ['jan'] },
    { title: 'Anna', titles: { nl: 'Jantje' } },
  ];
  const order = byRank('Jan', items);
  expect(order.map(({ item }) => item.title)).toEqual([
    ...['Zoë', 'Anna', 'Jan Smit', 'Piet Jansen', 'Bejan'],
  ]);
  expect(order.map(({ rank }) => rank)).toEqual([0, 1, 1, 2, 3]);
});

test('it marks what matches, also with accents and in a phone number', () => {
  expect(marked('jose', 'José María')).toEqual(['José']);
  expect(marked('jose', 'Jose\u0301 María')).toEqual(['Jose\u0301']);
  expect(marked('strasse', 'Hauptstraße 1')).toEqual(['straße']);
  expect(marked('ja', 'Anja Jansen')).toEqual(['Ja']);
  expect(marked('open day', 'Open day, open')).toEqual(['Open', 'day', 'open']);
  expect(marked('ann nna', 'Anna')).toEqual(['Anna']);
  expect(marked('0612', '06 12 34')).toEqual(['06 12']);
  expect(marked('0612', '+31 6 12 34')).toEqual(['6 12']);
  expect(marked('jan', 'Piet')).toEqual([]);
});

test('06 is also +31 6 in the Netherlands, and the other way round', () => {
  expect(phoneWays('06 12', 'NL')).toEqual(['0612', '31612']);
  expect(phoneWays('+31 (0)6 12', 'NL')).toEqual(['310612', '31612', '0612']);
  expect(phoneWays('0031 6 12', 'NL')).toEqual(['0031612', '31612', '0612']);
  expect(phoneWays('06 12', undefined)).toEqual(['0612']);
  expect(phoneWays('+32 4 12', 'NL')).toEqual(['32412', '32412']);
  expect(phoneWays('jan 12', 'NL')).toEqual([]);
});
