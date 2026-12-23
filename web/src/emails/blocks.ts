import {
  layouts,
  leavesOf,
  textOf,
  type Block,
  type Columns,
  type Leaf,
  type Part,
} from '../../../server/src/email-content.ts'

/** What changes when someone moves, adds or removes blocks. It knows nothing of the screen. */

/** Where a block can go: a place in the email itself, or in a column of a row. */
export interface Place {
  /** The row with the columns. Without it, the email itself. */
  row?: string
  column?: number
  index: number
}

/** Next to a block, or between the columns of a row. */
export interface Beside {
  beside: string
  /** Where the new column comes. For a block 0 is before it, and 1 after it. */
  at: number
}

/** What someone selected: a block, or a column of a row. Nothing is the whole email. */
export interface Step {
  id: string
  column?: number
}

type Kinds = Block['type']
export const isColumns = (block: Block): block is Columns => block.type === 'columns'

/** The first heading in an email is its title, and the ones after it are below that. */
export function newBlock(type: Kinds, id: string, blocks: Block[] = []): Block {
  switch (type) {
    case 'line':
      return { id, type }
    case 'button':
      return { id, type, text: [], link: '' }
    case 'text':
      return { id, type, lines: [{ text: [] }] }
    case 'heading':
      return {
        id,
        type,
        level: leavesOf(blocks).some((leaf) => leaf.type === type) ? 2 : 1,
        text: [],
      }
    case 'columns':
      return { id, type, columns: [1, 1].map((width) => ({ width, blocks: [] })) }
  }
}

export function find(blocks: Block[], id: string) {
  for (const [index, block] of blocks.entries()) {
    if (block.id === id) return { block, place: { index } as Place, count: blocks.length }
    if (!isColumns(block)) continue
    for (const [column, { blocks }] of block.columns.entries()) {
      const at = blocks.findIndex((leaf) => leaf.id === id)
      if (at >= 0) {
        const place: Place = { row: block.id, column, index: at }
        return { block: blocks[at]! as Block, place, count: blocks.length }
      }
    }
  }
}

export const replace = (blocks: Block[], next: Block): Block[] =>
  blocks.map((block) => {
    if (block.id === next.id) return next
    if (!isColumns(block) || isColumns(next)) return block
    if (!block.columns.some(({ blocks }) => blocks.some(({ id }) => id === next.id))) return block
    const swap = (leaf: Leaf) => (leaf.id === next.id ? next : leaf)
    return {
      ...block,
      columns: block.columns.map((column) => ({ ...column, blocks: column.blocks.map(swap) })),
    }
  })

export function insert(blocks: Block[], block: Block, { row, column, index }: Place): Block[] {
  if (row === undefined) return blocks.toSpliced(index, 0, block)
  // A row in a column is not possible.
  if (isColumns(block)) return blocks
  return blocks.map((other) =>
    other.id === row && isColumns(other)
      ? {
          ...other,
          columns: other.columns.map((one, at) =>
            at === column ? { ...one, blocks: one.blocks.toSpliced(index, 0, block) } : one,
          ),
        }
      : other,
  )
}

export const remove = (blocks: Block[], id: string): Block[] =>
  blocks
    .filter((block) => block.id !== id)
    .map((block) =>
      isColumns(block) && block.columns.some(({ blocks }) => blocks.some((leaf) => leaf.id === id))
        ? {
            ...block,
            columns: block.columns.map((column) => ({
              ...column,
              blocks: column.blocks.filter((leaf) => leaf.id !== id),
            })),
          }
        : block,
    )

const equal = (columns: { blocks: Leaf[] }[]) => columns.map(({ blocks }) => ({ width: 1, blocks }))

/** Takes away a column that became empty. A row with one column left becomes normal blocks. */
const tidy = (blocks: Block[], from: Place): Block[] =>
  blocks.flatMap((block) => {
    if (block.id !== from.row || !isColumns(block)) return [block]
    if (block.columns[from.column!]?.blocks.length) return [block]
    const left = block.columns.filter((_, index) => index !== from.column)
    if (left.length < 2) return left.flatMap(({ blocks }) => blocks)
    return [{ ...block, columns: equal(left) }]
  })

export function moveTo(blocks: Block[], id: string, to: Place): Block[] {
  const found = find(blocks, id)
  if (!found || (isColumns(found.block) && to.row !== undefined)) return blocks
  const { block, place: from } = found
  const same = from.row === to.row && from.column === to.column
  // Without the block itself, everything after it is one place earlier.
  const index = same && from.index < to.index ? to.index - 1 : to.index
  if (same && index === from.index) return blocks
  const next = insert(remove(blocks, id), block, { ...to, index })
  return from.row !== undefined && !same ? tidy(next, from) : next
}

/** Puts a block in a new column, next to another block or in a row that is there. */
export function putBeside(
  blocks: Block[],
  block: Block,
  { beside, at }: Beside,
  newId: string,
): Block[] {
  if (isColumns(block) || block.id === beside) return blocks
  const from = find(blocks, block.id)?.place
  const target = blocks.find(({ id }) => id === beside)
  if (!target || (isColumns(target) && target.columns.length > 3)) return blocks
  const next = remove(blocks, block.id).map((other): Block => {
    if (other.id !== beside) return other
    const columns = isColumns(other) ? other.columns : [{ blocks: [other] }]
    const wider = columns.toSpliced(at, 0, { width: 1, blocks: [block] })
    return { id: isColumns(other) ? other.id : newId, type: 'columns', columns: equal(wider) }
  })
  if (from?.row === undefined) return next
  // The new column can come before the one that the block left.
  const moved = from.row === beside && at <= from.column! ? from.column! + 1 : from.column!
  return tidy(next, { ...from, column: moved })
}

export const widthsOf = ({ columns }: Columns) => columns.map(({ width }) => width)

/** Another number of columns, or other widths. Blocks of a column that goes away move to the last. */
export function setWidths(row: Columns, widths: number[]): Columns {
  const kept = row.columns.slice(0, widths.length)
  const rest = row.columns.slice(widths.length).flatMap(({ blocks }) => blocks)
  return {
    ...row,
    columns: widths.map((width, index) => {
      const blocks = kept[index]?.blocks ?? []
      return { width, blocks: index === widths.length - 1 ? [...blocks, ...rest] : blocks }
    }),
  }
}

/** The widths that come closest to an edge that someone drags. `share` is where it is, from 0 to 1. */
export function closest(count: number, edge: number, share: number, now: number[]) {
  const whole = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0)
  const at = (widths: number[], edge: number) => whole(widths.slice(0, edge + 1)) / whole(widths)
  const distance = (widths: number[]) =>
    Math.abs(at(widths, edge) - share) * 10 +
    // Of two that are as close, the one that moves the other edges the least.
    now.reduce((sum, _, other) => sum + Math.abs(at(widths, other) - at(now, other)), 0) / 10
  return layouts[count]!.toSorted((a, b) => distance(a) - distance(b))[0]!
}

/** The same block, with ids of its own. */
export function duplicate(block: Block, newId: () => string): Block {
  if (!isColumns(block)) return { ...block, id: newId() }
  return {
    ...block,
    id: newId(),
    columns: block.columns.map(({ width, blocks }) => ({
      width,
      blocks: blocks.map((leaf) => ({ ...leaf, id: newId() })),
    })),
  }
}

/** Where a block goes with the keyboard. Nothing when it cannot go there. */
export function step(
  blocks: Block[],
  id: string,
  way: 'up' | 'down' | 'before' | 'after' | 'out',
): Place | undefined {
  const found = find(blocks, id)
  if (!found) return
  const { row, column, index } = found.place
  if (way === 'up') return index > 0 ? { row, column, index: index - 1 } : undefined
  if (way === 'down') {
    return index < found.count - 1 ? { row, column, index: index + 2 } : undefined
  }
  if (row === undefined) return
  const at = blocks.findIndex((block) => block.id === row)
  if (way === 'out') return { index: at + 1 }
  const next = column! + (way === 'before' ? -1 : 1)
  const target = (blocks[at] as Columns).columns[next]
  return target && { row, column: next, index: target.blocks.length }
}

/** The blocks from top to bottom, as someone meets them with the arrow keys. */
export const inOrder = (blocks: Block[]): Block[] =>
  blocks.flatMap((block): Block[] =>
    isColumns(block) ? [block, ...block.columns.flatMap(({ blocks }) => blocks)] : [block],
  )

/** What someone wrote in a block. */
export const partsOf = (block: Block): Part[] => (isColumns(block) ? [] : textOf(block))

/** The steps to what someone selected, from the outside in. Empty for the whole email. */
export function pathTo(blocks: Block[], selected?: Step): Step[] {
  const found = selected && find(blocks, selected.id)
  if (!found) return []
  const { id, column } = selected
  const { block, place } = found
  if (column !== undefined) {
    return isColumns(block) && block.columns[column] ? [{ id }, { id, column }] : [{ id }]
  }
  if (place.row === undefined) return [{ id }]
  return [{ id: place.row }, { id: place.row, column: place.column }, { id }]
}
