import { expect, test } from 'vitest'
import type { Block } from '../../../server/src/email-content.ts'
import type { Style } from '../../../server/src/email-style.ts'
import { setWidths, turnInto } from './blocks.ts'
import { groupsOf, mergeStyle } from './look.ts'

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
const blocks = [row, text('last')] as Block[]

test('finds what is around a block and a column, from the outside to the inside', () => {
  expect(groupsOf(blocks, { id: 'last' })).toEqual([])
  expect(groupsOf(blocks, { id: 'row', column: 0 }).map(({ kind }) => kind)).toEqual(['columns'])
  expect(groupsOf(blocks, { id: 'left' })).toEqual([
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
