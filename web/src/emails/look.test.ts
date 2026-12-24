import { expect, test } from 'vitest'
import type { Block } from '../../../server/src/email-content.ts'
import type { Style } from '../../../server/src/email-style.ts'
import { setWidths, turnInto } from './blocks.ts'
import { canvasCss, groupsOf, mergeStyle } from './look.ts'

const text = (id: string, style?: object) => ({
  ...{ id, type: 'text' as const, lines: [{ text: [{ type: 'text' as const, text: id }] }] },
  ...(style && { style }),
})
const row = {
  ...{ id: 'row', type: 'columns' as const, style: { gap: 10 } },
  columns: [
    { width: 1, style: { color: '#ff0000' }, blocks: [text('left')] },
    { width: 1, blocks: [text('right')] },
  ],
}
const blocks = [
  { id: 'box', type: 'section', style: { color: 'main' }, blocks: [row] },
  text('last'),
] as Block[]

test('finds the groups around a block and a column, from the outside to the inside', () => {
  expect(groupsOf(blocks, { id: 'last' })).toEqual([])
  expect(groupsOf(blocks, { id: 'row', column: 0 }).map(({ kind }) => kind)).toEqual([
    'section',
    'columns',
  ])
  expect(groupsOf(blocks, { id: 'left' })).toEqual([
    { kind: 'section', style: { color: 'main' } },
    { kind: 'columns', style: { gap: 10 } },
    { kind: 'column', style: { color: '#ff0000' } },
  ])
})

test('does not keep what nobody chose', () => {
  expect(mergeStyle<Style>({ bold: true }, { color: 'main' })).toEqual({
    bold: true,
    color: 'main',
  })
  expect(mergeStyle<Style>({ bold: true }, { bold: undefined })).toBeUndefined()
})

test('a block and a column keep their look when they change', () => {
  const wide = setWidths(row, [1, 3])
  expect(wide.columns[0]!.style).toEqual({ color: '#ff0000' })
  const styled = text('one', { color: 'main' })
  for (const type of ['heading', 'list', 'quote'] as const)
    expect(turnInto(styled, type, blocks).style).toEqual({ color: 'main' })
})

test('custom CSS only reaches the email, and cannot be put over the editor', () => {
  const css = canvasCss({
    blocks: [text('one', { css: '& a { color: red; position: absolute; }' })] as Block[],
  })
  expect(css).toMatch(/^@scope \(\.v-email\) to \(\.v-tools\)/)
  expect(css).toContain('.v-c-one')
  expect(css).toContain('color: red')
  expect(css).not.toContain('position')
  expect(canvasCss({ blocks: [text('one', { css: '& {' })] as Block[] })).toBeFalsy()
})
