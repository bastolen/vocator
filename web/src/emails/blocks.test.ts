import { expect, test } from 'vitest'
import { Content, type Block, type Leaf } from '../../../server/src/email-content.ts'
import {
  closest,
  duplicate,
  find,
  inOrder,
  insert,
  isColumns,
  moveTo,
  newBlock,
  pathTo,
  putBeside,
  remove,
  setWidths,
  step,
} from './blocks.ts'

const line = (id: string): Leaf => ({ id, type: 'line' })
const row = (id: string, ...columns: string[][]): Block => ({
  id,
  type: 'columns',
  columns: columns.map((ids) => ({ width: 1, blocks: ids.map(line) })),
})
/** Short to compare: `a [b|c d]`. */
const show = (blocks: Block[]) => {
  // Whatever someone does, the server has to accept it.
  Content.parse({ format: 3, subject: [], preview: [], blocks })
  return blocks
    .map((block) =>
      isColumns(block)
        ? `[${block.columns.map(({ blocks }) => blocks.map(({ id }) => id).join(' ')).join('|')}]`
        : block.id,
    )
    .join(' ')
}
const email = [line('a'), row('r', ['b', 'c'], ['d']), line('e')]

test('blocks move up and down, and into and out of columns', () => {
  expect(show(moveTo(email, 'a', { index: 3 }))).toBe('[b c|d] e a')
  expect(show(moveTo(email, 'e', { index: 0 }))).toBe('e a [b c|d]')
  expect(moveTo(email, 'a', { index: 1 })).toBe(email)
  expect(show(moveTo(email, 'a', { row: 'r', column: 1, index: 0 }))).toBe('[b c|a d] e')
  expect(show(moveTo(email, 'b', { row: 'r', column: 0, index: 2 }))).toBe('a [c b|d] e')
  expect(show(moveTo(email, 'b', { index: 0 }))).toBe('b a [c|d] e')
  // The last one out takes the column with it.
  expect(show(moveTo(email, 'd', { index: 3 }))).toBe('a b c e d')
  // A row does not fit in a column.
  expect(moveTo(email, 'r', { row: 'r', column: 0, index: 0 })).toBe(email)
})

test('a block next to another one makes columns, four at most', () => {
  expect(show(putBeside(email, line('a'), { beside: 'e', at: 0 }, 'n'))).toBe('[b c|d] [a|e]')
  expect(show(putBeside(email, line('x'), { beside: 'r', at: 1 }, 'n'))).toBe('a [b c|x|d] e')
  // To the front of its own row: the column that it left goes away.
  expect(show(putBeside(email, line('d'), { beside: 'r', at: 0 }, 'n'))).toBe('a [d|b c] e')
  expect(show(putBeside(email, line('d'), { beside: 'a', at: 1 }, 'n'))).toBe('[a|d] b c e')
  const full = [row('r', ['a'], ['b'], ['c'], ['d']), line('e')]
  expect(putBeside(full, line('e'), { beside: 'r', at: 0 }, 'n')).toBe(full)
  expect(putBeside(email, line('a'), { beside: 'a', at: 0 }, 'n')).toBe(email)
})

test('the keyboard gets everywhere', () => {
  const go = (id: string, way: Parameters<typeof step>[2]) => {
    const to = step(email, id, way)
    return to && show(moveTo(email, id, to))
  }
  expect(go('a', 'up')).toBeUndefined()
  expect(go('a', 'down')).toBe('[b c|d] a e')
  expect(go('b', 'down')).toBe('a [c b|d] e')
  expect(go('c', 'down')).toBeUndefined()
  expect(go('b', 'after')).toBe('a [c|d b] e')
  expect(go('b', 'before')).toBeUndefined()
  expect(go('b', 'out')).toBe('a [c|d] b e')
  expect(go('a', 'out')).toBeUndefined()
  expect(inOrder(email).map(({ id }) => id)).toEqual(['a', 'r', 'b', 'c', 'd', 'e'])
})

test('other widths keep every block', () => {
  const four = row('r', ['a'], ['b'], ['c'], ['d'])
  if (!isColumns(four)) throw new Error()
  const two = setWidths(four, [1, 3])
  expect(show([two])).toBe('[a|b c d]')
  expect(show([setWidths(two, [1, 2, 1])])).toBe('[a|b c d|]')
  expect(closest(2, 0, 0.3, [1, 1])).toEqual([1, 3])
  expect(closest(2, 0, 0.55, [1, 3])).toEqual([1, 1])
  expect(closest(3, 0, 0.5, [1, 1, 1])).toEqual([2, 1, 1])
  expect(closest(3, 1, 0.75, [1, 1, 1])).toEqual([1, 2, 1])
})

test('add, find, copy and remove', () => {
  let ids = 0
  const newId = () => `n${++ids}`
  const copy = duplicate(email[1]!, newId)
  expect(show(insert(email, copy, { index: 2 }))).toBe('a [b c|d] [n2 n3|n4] e')
  expect(find(email, 'c')?.place).toEqual({ row: 'r', column: 0, index: 1 })
  expect(find(email, 'x')).toBeUndefined()
  expect(show(remove(email, 'd'))).toBe('a [b c|] e')
  for (const type of ['heading', 'text', 'button', 'line', 'columns'] as const) {
    expect(show([newBlock(type, 'a')])).toBe(type === 'columns' ? '[|]' : 'a')
  }
  const first = newBlock('heading', 'a')
  expect(first).toMatchObject({ level: 1 })
  expect(newBlock('heading', 'b', [first])).toMatchObject({ level: 2 })
})

test('the path goes from the outside to what someone selected', () => {
  const blocks = [line('a'), row('r', ['b'], ['c', 'd'])]
  expect(pathTo(blocks)).toEqual([])
  expect(pathTo(blocks, { id: 'gone' })).toEqual([])
  expect(pathTo(blocks, { id: 'a' })).toEqual([{ id: 'a' }])
  expect(pathTo(blocks, { id: 'd' })).toEqual([{ id: 'r' }, { id: 'r', column: 1 }, { id: 'd' }])
  expect(pathTo(blocks, { id: 'r', column: 0 })).toEqual([{ id: 'r' }, { id: 'r', column: 0 }])
  // A column that is gone since then.
  expect(pathTo(blocks, { id: 'r', column: 3 })).toEqual([{ id: 'r' }])
})
