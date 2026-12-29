import { expect, test } from 'vitest';

import { Content, newContent, type Block } from '../../../server/src/email-content.ts';
import { ownLook, type Style } from '../../../server/src/email-style.ts';
import { sure } from '../sure.ts';
import { setWidths, turnInto } from './blocks.ts';
import { canvasCss, customColors, groupsOf, mergeStyle, replaceColors } from './look.ts';

const text = (id: string, style?: object) => ({
  ...{ id, type: 'text' as const, lines: [{ text: [{ type: 'text' as const, text: id }] }] },
  ...(style && { style }),
});
const row = {
  ...{ id: 'row', type: 'columns' as const, style: { gap: 10 } },
  columns: [
    { width: 1, style: { color: '#ff0000' }, blocks: [text('left')] },
    { width: 1, blocks: [text('right', { background: '#00ff00', css: '& { color: #ff0000; }' })] },
  ],
};
const blocks = [
  { id: 'box', type: 'section', style: { color: 'main' }, blocks: [row] },
  text('last'),
] as Block[];

test('finds the groups around a block and a column, from the outside to the inside', () => {
  expect(groupsOf(blocks, { id: 'last' })).toEqual([]);
  expect(groupsOf(blocks, { id: 'row', column: 0 }).map(({ kind }) => kind)).toEqual([
    'section',
    'columns',
  ]);
  expect(groupsOf(blocks, { id: 'left' })).toEqual([
    { kind: 'section', style: { color: 'main' } },
    { kind: 'columns', style: { gap: 10 } },
    { kind: 'column', style: { color: '#ff0000' } },
  ]);
});

test('does not keep what nobody chose', () => {
  expect(mergeStyle<Style>({ bold: true }, { color: 'main' })).toEqual({
    bold: true,
    color: 'main',
  });
  expect(mergeStyle<Style>({ bold: true }, { bold: undefined })).toBeUndefined();
});

test('a block and a column keep their look when they change', () => {
  const wide = setWidths(row, [1, 3]);
  expect(sure(wide.columns[0]).style).toEqual({ color: '#ff0000' });
  const styled = text('one', { color: 'main' });
  for (const type of ['heading', 'list', 'quote'] as const) {
    expect(turnInto(styled, type, blocks).style).toEqual({ color: 'main' });
  }
});

test('other colors come in the place of the ones that someone picked, and CSS stays', () => {
  const content = { blocks, style: { background: '#ff0000' } };
  expect(customColors(content).sort()).toEqual(['#00ff00', '#ff0000']);
  const next = replaceColors(content, { '#ff0000': 'main' });
  expect(customColors(next)).toEqual(['#00ff00']);
  expect(next.style.background).toBe('main');
  expect(JSON.stringify(next)).toContain('& { color: #ff0000; }');
  expect(Content.safeParse({ ...newContent(), ...next }).success).toBe(true);
});

test('a class of the theme works in the editor', () => {
  const css = canvasCss({ blocks }, { ...ownLook, css: '.note { color: red; }' });
  expect(css).toContain(':scope .note { color: red');
});

test('custom CSS only reaches the email, and cannot be put over the editor', () => {
  const css = canvasCss(
    { blocks: [text('one', { css: '& a { color: red; position: absolute; }' })] as Block[] },
    ownLook,
  );
  expect(css).toMatch(/^@scope \(\.v-email\) to \(\.v-tools\)/);
  expect(css).toContain('.v-c-one');
  expect(css).toContain('color: red');
  expect(css).not.toContain('position');
  expect(canvasCss({ blocks: [text('one', { css: '& {' })] as Block[] }, ownLook)).toBeFalsy();
});

test('words that someone gave a color also change with the theme', () => {
  const part = (color: string) => ({ type: 'text' as const, text: 'One', color });
  const line = { text: [part('#ff0000'), part('#00ff00'), part('main')] };
  const content = {
    blocks: [
      {
        id: 'a',
        type: 'section' as const,
        blocks: [{ id: 'b', type: 'text' as const, lines: [line] }],
      },
      { id: 'c', type: 'list' as const, items: [{ ...line, level: 1 }] },
      { id: 'd', type: 'table' as const, rows: [[line.text]] },
    ],
  };
  expect(customColors(content)).toEqual(['#ff0000', '#00ff00']);
  const next = replaceColors(content, { '#ff0000': 'main' });
  expect(customColors(next)).toEqual(['#00ff00']);
  expect(JSON.stringify(next)).toBe(JSON.stringify(content).replaceAll('#ff0000', 'main'));
});
