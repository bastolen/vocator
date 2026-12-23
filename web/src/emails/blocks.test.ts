import { expect, test } from 'vitest'
import { Content, type Block } from '../../../server/src/email-content.ts'
import { duplicate, find, insert, moveTo, newBlock, remove, step } from './blocks.ts'

const line = (id: string): Block => ({ id, type: 'line' })
/** Short to compare: `a b c`. */
const show = (blocks: Block[]) => {
  // Whatever someone does, the server has to accept it.
  Content.parse({ format: 3, subject: [], preview: [], blocks })
  return blocks.map(({ id }) => id).join(' ')
}
const email = [line('a'), line('b'), line('c')]

test('blocks move up and down', () => {
  expect(show(moveTo(email, 'a', 3))).toBe('b c a')
  expect(show(moveTo(email, 'c', 0))).toBe('c a b')
  expect(moveTo(email, 'a', 1)).toBe(email)
  expect(moveTo(email, 'x', 0)).toBe(email)
})

test('the keyboard gets everywhere', () => {
  const go = (id: string, way: Parameters<typeof step>[2]) => {
    const to = step(email, id, way)
    return to === undefined ? undefined : show(moveTo(email, id, to))
  }
  expect(go('a', 'up')).toBeUndefined()
  expect(go('a', 'down')).toBe('b a c')
  expect(go('c', 'up')).toBe('a c b')
  expect(go('c', 'down')).toBeUndefined()
})

test('add, find, copy and remove', () => {
  const copy = duplicate(email[1]!, () => 'n')
  expect(show(insert(email, copy, 2))).toBe('a b n c')
  expect(find(email, 'c')?.index).toBe(2)
  expect(find(email, 'x')).toBeUndefined()
  expect(show(remove(email, 'b'))).toBe('a c')
  for (const type of ['heading', 'text', 'button', 'line'] as const) {
    expect(show([newBlock(type, 'a')])).toBe('a')
  }
  const first = newBlock('heading', 'a')
  expect(first).toMatchObject({ level: 1 })
  expect(newBlock('heading', 'b', [first])).toMatchObject({ level: 2 })
})
