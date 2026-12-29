import { expect, test } from 'vitest';

import { matches } from './find.ts';

test('finds every word that someone typed, in any text', () => {
  expect(matches('', 'Header')).toBe(true);
  expect(matches(' HEAD ', 'Big header')).toBe(true);
  expect(matches('cafe', 'Café Noir')).toBe(true);
  expect(matches('blue head', 'Header', 'Blue')).toBe(true);
  expect(matches('blue foot', 'Header', 'Blue')).toBe(false);
  // Not from the end of one text to the start of the next.
  expect(matches('rb', 'Header', 'Blue')).toBe(false);
});
