import { expect, test } from 'vitest';

import {
  addressesIn,
  addressName,
  playPath,
  readAddress,
  replaceAddress,
  withoutPlay,
} from './media-address.ts';

const id = '0199f1d8-41c7-4b90-8f2e-6a5d4c3b2e19';
const sites = ['https://mail.example.com', 'https://www.example.com'];

test('a name becomes a plain part of an address', () => {
  expect(addressName('Summer sale', 'jpg')).toBe('summer-sale');
  expect(addressName('../../etc/passwd', 'pdf')).toMatch(/^[a-z-]+$/);
  expect(addressName('Überraschung für Zoë', 'png')).toMatch(/^[a-z-]+$/);
  // Without any letter that can be in it, it still gets a name.
  expect(addressName('夏の写真', 'jpg')).toBe('picture');
  expect(addressName('…', 'pdf')).toBe('file');
  expect(addressName('a'.repeat(500), 'jpg').length).toBeLessThan(200);
});

test('a name never looks like something that Vocator uses itself', () => {
  expect(addressName('Trashed', 'jpg')).toBe('picture-trashed');
  expect(addressName('icons', 'pdf')).toBe('file-icons');
  expect(addressName(id, 'pdf')).toBe(`file-${id}`);
});

test('the address with a play button belongs to the same picture', () => {
  expect(readAddress('sale.jpg')).toEqual({ addresses: ['sale.jpg'], play: false });
  expect(readAddress(playPath('sale.png'))).toEqual({ addresses: ['sale.png'], play: true });
  expect(withoutPlay(playPath('/media/sale.png'))).toBe('/media/sale.png');
  // The old one does not say which type the picture has.
  expect(readAddress(`${id}-play.jpg`)).toEqual({
    addresses: [`${id}.jpg`, `${id}.png`, `${id}.gif`],
    play: true,
  });
  for (const wrong of ['', '.jpg', 'a.svg', 'a/b.jpg', 'A.jpg', '..%2fa.jpg', 'a.jpg.exe']) {
    expect(readAddress(wrong).addresses, wrong).toEqual([]);
  }
});

test('only addresses on the own websites count', () => {
  const text = JSON.stringify({
    link: 'https://mail.example.com/media/one.pdf',
    html: '<a href="https://www.example.com/media/two.pdf?a=1">x</a> <img src="/media/three.jpg">',
    other: 'https://elsewhere.com/media/four.pdf https://elsewhere.com/x/media/five.pdf',
    longer: '/media/six.pdf-x',
  });
  expect(addressesIn(text, sites)).toEqual(['one.pdf', 'two.pdf', 'three.jpg']);
});

test('another address comes everywhere, and nothing else changes', () => {
  const value = {
    link: 'https://mail.example.com/media/price.pdf#page=2',
    longer: 'https://mail.example.com/media/price.pdfx /media/new-price.pdf',
    other: 'https://elsewhere.com/media/price.pdf',
    words: ['See /media/price.pdf.'],
  };
  expect(replaceAddress(value, { from: 'price.pdf', to: `${id}.pdf` }, sites)).toEqual({
    ...value,
    link: `https://mail.example.com/media/${id}.pdf#page=2`,
    words: [`See /media/${id}.pdf.`],
  });
  // The same object, so it is easy to see that nothing changed.
  expect(replaceAddress(value, { from: 'none.pdf', to: 'x.pdf' }, sites)).toBe(value);
  const play = [`/media/${id}-play.jpg`, `/media/${id}.png.play.jpg`];
  expect(replaceAddress(play, { from: `${id}.png`, to: 'clay.png' }, sites)).toEqual([
    '/media/clay.png.play.jpg',
    '/media/clay.png.play.jpg',
  ]);
});
