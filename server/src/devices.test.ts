import { expect, test } from 'vitest';

import { readDevice, shorten } from './devices.ts';

const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit';
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15';
const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';

test.each([
  [`${mac}/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36`, 'computer Chrome macOS'],
  [`${mac}/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15`, 'computer Safari macOS'],
  [`${windows} AppleWebKit/537.36 Chrome/143.0 Safari/537.36 Edg/143.0`, 'computer Edge Windows'],
  [
    `${windows.replace(')', '; rv:146.0)')} Gecko/20100101 Firefox/146.0`,
    'computer Firefox Windows',
  ],
  [`${iphone} Version/26.2 Mobile/15E148 Safari/604.1`, 'phone Safari iOS'],
  [`${iphone} CriOS/143.0 Mobile/15E148 Safari/604.1`, 'phone Chrome iOS'],
  ['Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0 Mobile Safari/537.36', 'phone Chrome Android'],
  ['Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0 Safari/537.36', 'tablet Chrome Android'],
  ['Something/1.0', 'computer null null'],
])('reads the device of %s', (userAgent, expected) => {
  const { kind, browser, system } = readDevice(userAgent);
  expect(`${kind} ${browser} ${system}`).toBe(expected);
});

test('an iPad says that it is a Mac', () => {
  expect(readDevice(`${mac}/605.1.15 Version/26.2 Safari/605.1.15`, true)).toEqual({
    ...{ kind: 'tablet', browser: 'Safari', system: 'iPadOS' },
  });
});

test.each([
  ['203.0.113.77', '203.0.113.0'],
  ['::ffff:203.0.113.77', '203.0.113.0'],
  ['2001:db8:1234:5678::1', '2001:db8:1234::'],
  ['2001:db8::1', '2001:db8::'],
  ['::1', '::'],
  ['', null],
])('shortens %s', (address, expected) => {
  expect(shorten(address)).toBe(expected);
});
