import { expect, test } from 'vitest';

import { joinAddress, webAddress } from './web-address.ts';

test('only the address of a website is one, with https:// when that is missing', () => {
  const good = {
    'https://shop.example/offer': 'https://shop.example/offer',
    ' http://shop.example ': 'http://shop.example/',
    'shop.example': 'https://shop.example/',
    'www.shop.example/nl?id=7#top': 'https://www.shop.example/nl?id=7#top',
    'shop.example:8080/a': 'https://shop.example:8080/a',
    'https://localhost:3000/': 'https://localhost:3000/',
    'münchen.example': 'https://xn--mnchen-3ya.example/',
    'https://shop.example/"><b>': 'https://shop.example/%22%3E%3Cb%3E',
  };
  for (const [typed, address] of Object.entries(good)) {
    expect([typed, webAddress(typed)]).toEqual([typed, address]);
  }
  for (const bad of [
    ...['', ' ', 'none', 'n/a', 'n.a.', 'n.v.t.', '-', '1.5', '12', '••••'],
    ...['not a website', 'shop.example and more', 'ada@example.com', '/offer', '//shop.example'],
    ...['javascript:alert(1)', 'JavaScript:alert(1)', 'java\nscript:alert(1)', 'javascript:1'],
    ...['data:text/html,x', 'mailto:ada@example.com', 'ftp://shop.example', 'https:shop.example'],
    ...['https://', 'https://ada@shop.example', 'https://ada:secret@shop.example/'],
    ...['https://shop.example\\@evil.example', '{{contact:site}}'],
  ]) {
    expect([bad, webAddress(bad)]).toEqual([bad, undefined]);
  }
});

test('what comes after an address is joined with what it has already', () => {
  const joined = (address: string, rest: string) => joinAddress(address, rest);
  expect(joined('https://shop.example/', '')).toBe('https://shop.example/');
  expect(joined('https://shop.example/', '/offer')).toBe('https://shop.example/offer');
  expect(joined('https://shop.example/nl', '/offer')).toBe('https://shop.example/nl/offer');
  expect(joined('https://shop.example/nl/', '/offer')).toBe('https://shop.example/nl/offer');
  expect(joined('https://shop.example/?id=7', '?fn=Noor')).toBe(
    'https://shop.example/?id=7&fn=Noor',
  );
  expect(joined('https://shop.example/nl?id=7#top', '/offer?fn=Noor')).toBe(
    'https://shop.example/nl/offer?id=7&fn=Noor#top',
  );
  expect(joined('https://shop.example/#top', '#price')).toBe('https://shop.example/#price');
  expect(joined('https://shop.example/?', '?a=1')).toBe('https://shop.example/?a=1');
});
