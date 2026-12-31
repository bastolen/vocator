import { expect, test } from 'vitest';

import { complete, linkOf, partsOfLink } from './link-parts.ts';

test('an address has its merge tags apart, and stays the same', () => {
  const link =
    'https://example.com/{{contact:email}}?name={{contact:first_name|dear friend}}&a={{other}}';
  const parts = partsOfLink(link);
  expect(parts).toEqual([
    { type: 'text', text: 'https://example.com/' },
    { type: 'field', field: 'contact:email', fallback: '' },
    { type: 'text', text: '?name=' },
    { type: 'field', field: 'contact:first_name', fallback: 'dear friend' },
    { type: 'text', text: '&a={{other}}' },
  ]);
  expect(linkOf(parts)).toBe(link);
  expect(partsOfLink('')).toEqual([]);
  // What would end the field too early is left out.
  expect(linkOf([{ type: 'field', field: 'contact:email', fallback: 'a}}b' }])).toBe(
    '{{contact:email|ab}}',
  );
});

test('the start of an address is added, also with a merge tag in it', () => {
  expect(complete(' example.com/?a={{contact:first_name|dear friend}} ')).toBe(
    'https://example.com/?a={{contact:first_name|dear friend}}',
  );
  expect(complete('info@example.com')).toBe('mailto:info@example.com');
  expect(complete('{{contact:email}}')).toBe('{{contact:email}}');
  expect(complete('{{contact:site| shop.example }}/a')).toBe(
    '{{contact:site|https://shop.example}}/a',
  );
  expect(complete('{{contact:site|none}}')).toBe('{{contact:site|none}}');
});
