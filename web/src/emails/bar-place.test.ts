import { expect, test } from 'vitest';

import { placeBar } from './bar-place.ts';

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});
const around = {
  view: box(300, 300, 900, 750),
  middle: box(280, 244, 920, 750),
  row: { bottom: 288, left: 280, right: 780 },
};
const bar = { width: 340, height: 44 };
const place = (block: ReturnType<typeof box>, size = bar) => placeBar(block, size, around);

test('the bar is just above the middle of the block', () => {
  expect(place(box(300, 500, 900, 560))).toEqual({ left: 430, top: 448 });
  expect(place(box(300, 500, 900, 560), { width: 100, height: 44 })).toEqual({
    left: 550,
    top: 448,
  });
});

test('it stays between the panels', () => {
  // The first and the last column.
  expect(place(box(300, 500, 450, 560))).toEqual({ left: 280, top: 448 });
  expect(place(box(750, 500, 900, 560))).toEqual({ left: 580, top: 448 });
  // It can be wider than the middle.
  expect(place(box(300, 500, 900, 560), { width: 700, height: 44 })).toEqual({
    left: 280,
    top: 448,
  });
});

test('above the first block it stays off the buttons in the row there', () => {
  expect(place(box(300, 320, 900, 380))).toEqual({ left: 430, top: 268 });
  expect(place(box(600, 320, 900, 380))).toEqual({ left: 440, top: 268 });
  expect(place(box(300, 320, 900, 380), { width: 520, height: 44 })).toEqual({
    left: 340,
    top: 388,
  });
});

test('without room above it goes below, and in a high block to the top', () => {
  expect(place(box(300, 280, 900, 400))).toEqual({ left: 430, top: 408 });
  expect(place(box(300, 100, 900, 900))).toEqual({ left: 430, top: 308 });
});

test('it is gone while the block is out of view', () => {
  expect(place(box(300, 100, 900, 290))).toBeUndefined();
  expect(place(box(300, 760, 900, 800))).toBeUndefined();
});
