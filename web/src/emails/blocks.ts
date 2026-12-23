import type { Block } from '../../../server/src/email-content.ts'

/** What changes when someone adds or removes blocks. It knows nothing of the screen. */

export function newBlock(type: Block['type'], id: string): Block {
  switch (type) {
    case 'line':
      return { id, type }
    case 'button':
      return { id, type, text: [], link: '' }
    case 'text':
      return { id, type, lines: [{ text: [] }] }
    case 'heading':
      return { id, type, text: [] }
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

/** The same block, with an id of its own. */
export const duplicate = (block: Block, newId: () => string): Block => ({ ...block, id: newId() })
