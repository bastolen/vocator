import { expect, test } from 'vitest'
import { Content, type Block } from '../../../server/src/email-content.ts'
import { duplicate, find, insert, newBlock, remove } from './blocks.ts'

const line = (id: string): Block => ({ id, type: 'line' })
/** Short to compare: `a b c`. */
const show = (blocks: Block[]) => {
  // Whatever someone does, the server has to accept it.
  Content.parse({ format: 3, subject: [], preview: [], blocks })
  return blocks.map(({ id }) => id).join(' ')
}
const email = [line('a'), line('b'), line('c')]

test('add, find, copy and remove', () => {
  const copy = duplicate(email[1]!, () => 'n')
  expect(show(insert(email, copy, 2))).toBe('a b n c')
  expect(find(email, 'c')?.index).toBe(2)
  expect(find(email, 'x')).toBeUndefined()
  expect(show(remove(email, 'b'))).toBe('a c')
  for (const type of ['heading', 'text', 'button', 'line'] as const) {
    expect(show([newBlock(type, 'a')])).toBe('a')
  }
})
