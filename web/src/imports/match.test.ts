import { expect, test } from 'vitest';

import { guessDates, looksLikeTitles, matchColumns } from './match.ts';

const targets = [
  { value: 'vocatorId', title: 'Vocator ID' },
  { value: 'email', title: 'Email' },
  { value: 'firstName', title: 'First name' },
  { value: 'externalId', title: 'External ID' },
  { value: 'field:city', title: 'City', also: 'Woonplaats' },
  { value: 'field:shoe_size', title: 'Size' },
];

test('columns go to the field with their title or name, in English and Dutch', () => {
  const match = (...titles: string[]) => matchColumns(titles, targets);
  expect(match('Woonplaats')).toEqual(['field:city']);
  expect(match('E-mailadres', 'VOORNAAM', 'Klantnummer', 'Plaats')).toEqual([
    ...['email', 'firstName', 'externalId', 'field:city'],
  ]);
  expect(match('shoe_size', 'Something', '', 'first_name')).toEqual([
    ...['field:shoe_size', null, null, 'firstName'],
  ]);
  // An ID of another system is not the one of Vocator.
  expect(match('Vocator ID')).toEqual(['vocatorId']);
  expect(match('vocator_id')).toEqual(['vocatorId']);
  expect(match('Contact ID')).not.toContain('vocatorId');
  // Each field takes one column.
  expect(match('Email', 'E-mail')).toEqual(['email', null]);
});

test('sees whether the first row has titles', () => {
  expect(looksLikeTitles(['Email', 'City'])).toBe(true);
  expect(looksLikeTitles(['ada@example.com', 'Utrecht'])).toBe(false);
  expect(looksLikeTitles(['12', ''])).toBe(false);
  expect(looksLikeTitles(undefined)).toBe(false);
});

test('guesses how dates are written from the columns with dates', () => {
  expect(guessDates([['31-12-2026', '12/31/2026']], [0])).toBe('day');
  expect(guessDates([['31-12-2026', '12/31/2026']], [1])).toBe('month');
  expect(guessDates([['01-02-2026'], ['2026-01-02']], [0])).toBe('day');
  expect(guessDates([['2026-01-02']], [0])).toBe('year');
});
