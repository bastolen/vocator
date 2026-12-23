import type { Block } from '../../../server/src/email-content.ts'

/** What changes when someone moves, adds or removes blocks. It knows nothing of the screen. */

/** The first heading in an email is its title, and the ones after it are below that. */
export function newBlock(type: Block['type'], id: string, blocks: Block[] = []): Block {
  switch (type) {
    case 'line':
      return { id, type }
    case 'button':
      return { id, type, text: [], link: '' }
    case 'text':
      return { id, type, lines: [{ text: [] }] }
    case 'heading':
      return { id, type, level: blocks.some((block) => block.type === type) ? 2 : 1, text: [] }
  }
}

export function find(blocks: Block[], id: string) {
  const index = blocks.findIndex((block) => block.id === id)
  return index < 0 ? undefined : { block: blocks[index]!, index }
}

export const replace = (blocks: Block[], next: Block) =>
  blocks.map((block) => (block.id === next.id ? next : block))

export const insert = (blocks: Block[], block: Block, index: number) =>
  blocks.toSpliced(index, 0, block)

export const remove = (blocks: Block[], id: string) => blocks.filter((block) => block.id !== id)

export function moveTo(blocks: Block[], id: string, to: number) {
  const found = find(blocks, id)
  if (!found) return blocks
  // Without the block itself, everything after it is one place earlier.
  const index = found.index < to ? to - 1 : to
  return index === found.index ? blocks : insert(remove(blocks, id), found.block, index)
}

/** The same block, with an id of its own. */
export const duplicate = (block: Block, newId: () => string): Block => ({ ...block, id: newId() })

/** Where a block goes with the keyboard. Nothing when it cannot go there. */
export function step(blocks: Block[], id: string, way: 'up' | 'down') {
  const index = blocks.findIndex((block) => block.id === id)
  if (way === 'up') return index > 0 ? index - 1 : undefined
  return index >= 0 && index < blocks.length - 1 ? index + 2 : undefined
}
