import { expect, test } from 'vitest';

import { internationalPhone, simpleText, simplify } from './fuzzy.ts';

test.each([
  ['José', 'jose'],
  ['JOSE\u0301', 'José'],
  ['Jean-Pierre', 'jean pierre'],
  ['van den Berg', 'Van Den  Berg'],
  ["O'Brien", 'O’Brien'],
  ['J.B.', 'jb'],
  ['1012 AB', '1012ab'],
  ['Bakker B.V.', 'Bakker BV'],
  ['Straße', 'STRASSE'],
  ['Søren', 'Soren'],
  ['Łukasz', 'lukasz'],
  ['Þór', 'Thor'],
  ['IJsbrand', 'Ĳsbrand'],
  ['İpek', 'ipek'],
  ['Işıl', 'ISIL'],
  ['Семён', 'СЕМЕН'],
  ['Γιώργος', 'ΓΙΩΡΓΟΣ'],
  ['أحمد', 'احمد'],
  ['ﾀﾅｶ', 'タナカ'],
])('fuzzy sees %s and %s as the same', (one, other) => {
  expect(simpleText(one)).toBe(simpleText(other));
});

test.each([
  ['Jon', 'John'],
  ['J.', 'John'],
  ['Meijer', 'Meyer'],
  ['Müller', 'Mueller'],
  ['Bakker', 'Bakker B.V.'],
  // These marks make another sound, not an accent.
  ['राम', 'रीम'],
  ['かき', 'かぎ'],
  ['C', 'C++'],
  ['?', '!'],
  ['?', ''],
])('fuzzy sees %s and %s as different', (one, other) => {
  expect(simpleText(one)).not.toBe(simpleText(other));
});

test('fuzzy never moves a letter to the domain of an email address', () => {
  expect(simplify.text('jan.jansen@example.com')).toBe(simplify.text('janjansen@example.com'));
  expect(simplify.text('ab@c.nl')).not.toBe(simplify.text('a@bc.nl'));
});

test.each([
  ['06 5550 1234', 'NL'],
  ['(06) 5550-1234', 'NL'],
  ['+31 6 5550 1234', undefined],
  ['+31 (0)6 5550 1234', undefined],
  ['0031 6 55501234', undefined],
  // The code of the number wins from the country of the contact.
  ['0031655501234', 'US'],
  ['+31655501234', 'BE'],
])('the international format of %s in %s', (phone, country) => {
  expect(internationalPhone(phone, country)).toBe('+31655501234');
});

test('a phone number that does not exist, or has no country, stays as it is', () => {
  expect(internationalPhone('06 5550 1234')).toBe('=06 5550 1234');
  expect(internationalPhone('06 5550 1234', 'BE')).not.toBe(
    internationalPhone('06 5550 1234', 'NL'),
  );
  expect(internationalPhone('000', 'NL')).toBe('=000');
  expect(internationalPhone('0 00', 'NL')).toBe('=0 00');
  expect(internationalPhone('ask Jan 06 5550 1234', 'NL')).toBe('=ask Jan 06 5550 1234');
  expect(internationalPhone('+31 20 794 1234 ext. 12')).toBe('+31207941234x12');
});
