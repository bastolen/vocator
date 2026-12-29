import { expect, test } from 'vitest';

import { pastedFiles } from './use-files.ts';

const cup = new File(['x'], 'cup.png', { type: 'image/png' });
const paste = (text: string) =>
  pastedFiles({ files: [cup] as unknown as FileList, getData: () => text });

test('a picture or a copied file is for the email', () => {
  expect(paste('')).toEqual([cup]);
  expect(paste('cup.png')).toEqual([cup]);
  expect(paste('/Users/lotte/cup.png\n')).toEqual([cup]);
});

test('text that also comes as a picture stays text', () => {
  expect(paste('A row of a table')).toEqual([]);
  expect(paste('cup.png\nand more')).toEqual([]);
});
