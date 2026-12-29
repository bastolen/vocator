import { expect, test } from 'vitest';

import { findCountry } from './find-country.ts';

const countries = ['BE', 'CA', 'NL', 'US'];

test('the time zone decides the country, because many browsers are in American English', () => {
  expect(findCountry('Europe/Amsterdam', 'en-US', countries)).toBe('NL');
  expect(findCountry('Europe/Brussels', 'nl', countries)).toBe('BE');
  expect(findCountry('America/New_York', 'en-US', countries)).toBe('US');
});

test('without a country for the time zone, the language decides', () => {
  expect(findCountry('UTC', 'nl-NL', countries)).toBe('NL');
  expect(findCountry('UTC', 'en', countries)).toBe('');
  expect(findCountry('UTC', 'de-DE', countries)).toBe('');
});

test('works in a browser that does not know the time zones of a country', () => {
  const Locale = Intl.Locale.prototype as Partial<Intl.Locale>;
  const { getTimeZones } = Locale;
  delete Locale.getTimeZones;
  expect(findCountry('Europe/Amsterdam', 'nl-NL', countries)).toBe('NL');
  Locale.getTimeZones = getTimeZones;
});
