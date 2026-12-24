import {
  layouts,
  leavesOf,
  nest,
  spacerHeight,
  textOf,
  type Block,
  type Branch,
  type Columns,
  type Item,
  type Leaf,
  type Line,
  type List,
  type Part,
  type Quote,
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

/** What someone can add. A pull quote is a quote with another look. */
export type Kind = Block['type'] | 'pullQuote'
export const kindOf = (block: Block): Kind =>
  block.type === 'quote' && block.look === 'pull' ? 'pullQuote' : block.type
export const isColumns = (block: Block): block is Columns => block.type === 'columns'

/** The first heading in an email is its title, and the ones after it are below that. */
export function newBlock(type: Kind, id: string, blocks: Block[] = []): Block {
  switch (type) {
    case 'line':
      return { id, type }
    case 'button':
      return { id, type, text: [], link: '' }
    case 'text':
      return { id, type, lines: [{ text: [] }] }
    case 'list':
      return { id, type, items: [{ text: [] }] }
    case 'quote':
      return { id, type, lines: [{ text: [] }] }
    case 'pullQuote':
      return { id, type: 'quote', lines: [{ text: [] }], look: 'pull' }
    case 'heading':
      return {
        id,
        type,
        level: leavesOf(blocks).some(({ type }) => type === 'heading') ? 2 : 1,
        text: [],
      }
    case 'columns':
      return { id, type, columns: [1, 1].map((width) => ({ width, blocks: [] })) }
    case 'spacer':
      return { id, type, height: spacerHeight.standard }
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

const equal = (columns: Omit<Columns['columns'][number], 'width'>[]) =>
  columns.map((column) => ({ ...column, width: 1 }))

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
      return {
        ...kept[index],
        ...{ width, blocks: index === widths.length - 1 ? [...blocks, ...rest] : blocks },
      }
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
    columns: block.columns.map((column) => ({
      ...column,
      blocks: column.blocks.map((leaf) => ({ ...leaf, id: newId() })),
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

/** The fields for a person in a block, with what to write when one is empty. */
export const partsOf = (block: Block): Part[] => (isColumns(block) ? [] : textOf(block))

/** Changes the fallback of one field everywhere in the block. */
export function setFallback(block: Leaf, field: string, fallback: string): Leaf {
  const change = <T extends Part>(parts: T[]) =>
    parts.map((part) =>
      part.type === 'field' && part.field === field ? { ...part, fallback } : part,
    )
  if (block.type === 'line' || block.type === 'spacer') return block
  if (block.type === 'text' || block.type === 'quote') {
    const lines = block.lines.map((line): Line => ({ ...line, text: change(line.text) }))
    return { ...block, lines }
  }
  if (block.type === 'list') {
    return { ...block, items: block.items.map((item) => ({ ...item, text: change(item.text) })) }
  }
  return { ...block, text: change(block.text) }
}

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

/** Puts other blocks in the place of one. */
export function swap(blocks: Block[], id: string, next: Leaf[]): Block[] {
  const put = <T extends Block>(all: T[]) =>
    all.flatMap((block): (T | Leaf)[] => (block.id === id ? next : [block]))
  return put(blocks).map((block) =>
    isColumns(block) && block.columns.some(({ blocks }) => blocks.some((leaf) => leaf.id === id))
      ? { ...block, columns: block.columns.map((one) => ({ ...one, blocks: put(one.blocks) })) }
      : block,
  )
}

/** The kinds that can become each other. */
export const written = ['heading', 'text', 'list', 'quote'] as const
export type WrittenKind = (typeof written)[number]
export type Text = Extract<Leaf, { type: 'text' }>

const isEmpty = (parts: Part[]) =>
  parts.every((part) => part.type === 'text' && part.text.trim() === '')

/** Makes every level fit after some items are gone. */
function tidyLevels(items: Item[]): Item[] {
  const flat = (branches: Branch[], level: number): Item[] =>
    branches.flatMap(({ text, items }) => [
      { text, ...(level && { level }) },
      ...flat(items, level + 1),
    ])
  return flat(nest(items), 0)
}

/** A part of what someone wrote: some paragraphs, or a list. */
export type Piece = Pick<Text, 'lines'> | Pick<List, 'items' | 'ordered' | 'start'>

/** Makes a block of every piece. The first one keeps the id. */
export function fromPieces(block: Text, pieces: Piece[], newId: () => string): Leaf[] {
  const full = pieces.filter(
    (piece) => 'items' in piece || !piece.lines.every((line) => isEmpty(line.text)),
  )
  const { id, align } = block
  return full.map((piece, index) => {
    const own = index ? newId() : id
    return 'items' in piece
      ? { id: own, type: 'list', ...piece }
      : { id: own, type: 'text', ...piece, ...(align && { align }) }
  })
}

const marker = /^\s*(?:[-*•]|\d+[.)])\s/

/** Makes a list of the paragraph where someone typed `- ` or `1. `. */
export function startList(
  block: Text,
  index: number,
  list: Pick<List, 'ordered' | 'start'>,
  newId: () => string,
) {
  const [first, ...rest] = block.lines[index]!.text
  const start =
    first?.type === 'text'
      ? [{ ...first, text: first.text.replace(marker, '') }]
      : first
        ? [first]
        : []
  const text = [...start, ...rest].filter((part) => part.type !== 'text' || part.text)
  const made = fromPieces(
    block,
    [
      { lines: block.lines.slice(0, index) },
      { ...list, items: [{ text }] },
      { lines: block.lines.slice(index + 1) },
    ],
    newId,
  )
  return { blocks: made, at: made.find(({ type }) => type === 'list')!.id }
}

/** Takes one item out of a list. It becomes a text, and what is after it stays a list. */
export function leaveList(block: List, index: number, newId: () => string) {
  const { id, items, start: _, ...rest } = block
  const before = items.slice(0, index)
  const after = tidyLevels(items.slice(index + 1))
  const at = before.length ? newId() : id
  const blocks: Leaf[] = [
    ...(before.length ? [{ ...block, items: before }] : []),
    { id: at, type: 'text', lines: [{ text: items[index]!.text }] },
    ...(after.length ? [{ ...rest, id: newId(), items: after }] : []),
  ]
  return { blocks, at }
}

/** Goes on with a text after a quote, where someone pressed Enter twice. */
export function leaveQuote(block: Quote, newId: () => string) {
  const at = newId()
  const text: Leaf = { id: at, type: 'text', lines: [{ text: [] }] }
  return { blocks: [{ ...block, lines: block.lines.slice(0, -1) }, text], at }
}

/** Every line on its own. The name below a quote is one too, so no words get lost. */
const linesOf = (block: Extract<Leaf, { type: WrittenKind }>): Line[] => {
  if (block.type === 'text') return block.lines
  if (block.type === 'quote') {
    const by = block.by?.trim()
    return [...block.lines, ...(by ? [{ text: [{ type: 'text' as const, text: by }] }] : [])]
  }
  if (block.type === 'list') return block.items.map(({ text }) => ({ text }))
  const lines: Line[] = [{ text: [] }]
  for (const part of block.text) {
    if (part.type !== 'text') lines.at(-1)!.text.push(part)
    else {
      part.text.split('\n').forEach((text, index) => {
        if (index) lines.push({ text: [] })
        if (text) lines.at(-1)!.text.push({ type: 'text', text })
      })
    }
  }
  return lines
}

/** The same words in another kind of block. A heading has no bold, italic or links. */
export function turnInto(
  block: Extract<Leaf, { type: WrittenKind }>,
  type: WrittenKind,
  blocks: Block[],
): Leaf {
  if (block.type === type) return block
  const { id } = block
  const align = block.type === 'list' ? undefined : block.align
  const lines = linesOf(block)
  const { style } = block
  const own = { id, ...(align && { align }), ...(style && { style }) }
  if (type === 'text' || type === 'quote') return { ...own, type, lines }
  if (type === 'list') return { id, ...(style && { style }), type, items: lines }
  const text = lines
    .filter((line) => !isEmpty(line.text))
    .flatMap((line, index) => [
      ...(index ? [{ type: 'text' as const, text: '\n' }] : []),
      ...line.text.map((part) =>
        part.type === 'text'
          ? { type: part.type, text: part.text }
          : { type: part.type, field: part.field, fallback: part.fallback },
      ),
    ])
  return { ...(newBlock(type, id, blocks) as Extract<Leaf, { type: 'heading' }>), ...own, text }
}
