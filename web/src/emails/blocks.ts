import {
  layouts,
  leavesOf,
  nest,
  spacerHeight,
  textOf,
  type Block,
  type Branch,
  type Columns,
  type Gallery,
  type Item,
  type Leaf,
  type Line,
  type List,
  type Part,
  type PluginBlock,
  type Quote,
  type Section,
} from '../../../server/src/email-content.ts'

/** What changes when someone moves, adds or removes blocks. It knows nothing of the screen. */

/** Where a block can go: a place in the email itself, in a group, or in a column of a row. */
export interface Place {
  /** The group, or the row with the columns. Without it, the email itself. */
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

/** A pull quote is a quote with another look. */
export type Kind = Block['type'] | 'pullQuote'
/** What someone can add without a pattern. */
export type NewKind = Exclude<Kind, 'pattern' | 'plugin'>
/** A block that a plugin can add, with the settings it starts with. */
export type PluginKind = Pick<PluginBlock, 'plugin' | 'block' | 'name' | 'pluginName' | 'settings'>
/** Everything that someone can add without a pattern. */
export type Added = NewKind | PluginKind
export const typeOf = (added: Added): Kind => (typeof added === 'string' ? added : 'plugin')
export const kindOf = (block: Block): Kind =>
  block.type === 'quote' && block.look === 'pull' ? 'pullQuote' : block.type
export const isColumns = (block: Block): block is Columns => block.type === 'columns'
export const isGroup = (block: Block): block is Section => block.type === 'section'

/** A list of blocks: the email itself, a group or a column. */
type Spot = Omit<Place, 'index'>

const listsIn = (block: Block): [Block[], Spot][] =>
  isGroup(block)
    ? [[block.blocks, { row: block.id }]]
    : isColumns(block)
      ? block.columns.map(({ blocks }, column) => [blocks, { row: block.id, column }])
      : []

/** Changes every list, from the inside to the outside. */
function change(blocks: Block[], edit: (list: Block[], spot: Spot) => Block[], spot: Spot = {}) {
  const inside = blocks.map((block): Block => {
    const lists = listsIn(block).map(([list, spot]) => change(list, edit, spot))
    if (listsIn(block).every(([list], index) => list === lists[index])) return block
    // `fits` keeps out what cannot be in here.
    if (isGroup(block)) return { ...block, blocks: lists[0] as Section['blocks'] }
    const { columns } = block as Columns
    return {
      ...(block as Columns),
      columns: columns.map((one, index) => ({ ...one, blocks: lists[index] as Leaf[] })),
    }
  })
  const same = inside.every((block, index) => block === blocks[index])
  return edit(same ? blocks : inside, spot)
}

/** A group and a synced pattern are only in the email itself, and a row is not in a column. */
export const fits = (type: Kind, { row, column }: Spot) =>
  type === 'section' || type === 'pattern'
    ? row === undefined
    : type !== 'columns' || column === undefined

/** The closest place where a block fits: here, or after what it does not fit in. */
export function closestPlace(blocks: Block[], type: Kind, place: Place): Place {
  const around = !fits(type, place) && find(blocks, place.row!)
  if (!around) return place
  return closestPlace(blocks, type, { ...around.place, index: around.place.index + 1 })
}

const nextLevel = (blocks: Block[]) =>
  leavesOf(blocks).some(({ type }) => type === 'heading' || type === 'cover') ? 2 : 1

/** The first heading in an email is its title, and the ones after it are below that. */
export function newBlock(type: Added, id: string, blocks: Block[] = []): Block {
  if (typeof type !== 'string') {
    return { ...type, id, type: 'plugin', settings: structuredClone(type.settings) }
  }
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
        level: nextLevel(blocks),
        text: [],
      }
    case 'image':
      return { id, type }
    case 'gallery':
      return { id, type, perRow: 3, pictures: [] }
    case 'cover': {
      const level = nextLevel(blocks)
      return { id, type, level, heading: [], text: [], button: [], link: '' }
    }
    case 'video':
      return { id, type, link: '' }
    case 'table':
      return {
        ...{ id, type, headerRow: true },
        rows: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => [])),
      }
    case 'preformatted':
      return { id, type, text: [] }
    case 'details':
      return { id, type, summary: [], lines: [{ text: [] }] }
    case 'social':
      return { id, type, links: [] }
    case 'columns':
      return { id, type, columns: [1, 1].map((width) => ({ width, blocks: [] })) }
    case 'spacer':
      return { id, type, height: spacerHeight.standard }
    case 'section':
      // A thin line, so it is a box right away with the colors of every theme.
      return {
        ...{ id, type, blocks: [] },
        style: {
          padding: { top: 10, end: 0, bottom: 10, start: 0 },
          border: { width: 1, style: 'solid', color: 'line' },
        },
      }
  }
}

interface Found {
  block: Block
  place: Place
  /** How many blocks are in the same list. */
  count: number
}

export function find(blocks: Block[], id: string, spot: Spot = {}): Found | undefined {
  const index = blocks.findIndex((block) => block.id === id)
  if (index >= 0) return { block: blocks[index]!, place: { ...spot, index }, count: blocks.length }
  for (const [list, spot] of blocks.flatMap(listsIn)) {
    const found = find(list, id, spot)
    if (found) return found
  }
}

const has = (blocks: Block[], id: string) => blocks.some((block) => block.id === id)

export const replace = (blocks: Block[], next: Block): Block[] =>
  change(blocks, (list) =>
    has(list, next.id) ? list.map((block) => (block.id === next.id ? next : block)) : list,
  )

export const insert = (blocks: Block[], block: Block, { index, ...to }: Place): Block[] =>
  fits(block.type, to)
    ? change(blocks, (list, { row, column }) =>
        row === to.row && column === to.column ? list.toSpliced(index, 0, block) : list,
      )
    : blocks

export const remove = (blocks: Block[], id: string): Block[] =>
  change(blocks, (list) => (has(list, id) ? list.filter((block) => block.id !== id) : list))

const equal = (columns: Omit<Columns['columns'][number], 'width'>[]) =>
  columns.map((column) => ({ ...column, width: 1 }))

/**
 * Takes away a column that became empty. A row with one column left becomes normal blocks. A group
 * stays, because someone chose how it looks.
 */
const tidy = (blocks: Block[], from: Place): Block[] =>
  change(blocks, (list) =>
    !has(list, from.row!)
      ? list
      : list.flatMap((block): Block[] => {
          if (block.id !== from.row || !isColumns(block)) return [block]
          if (block.columns[from.column!]?.blocks.length) return [block]
          const left = block.columns.filter((_, index) => index !== from.column)
          if (left.length < 2) return left.flatMap(({ blocks }) => blocks)
          return [{ ...block, columns: equal(left) }]
        }),
  )

export function moveTo(blocks: Block[], id: string, to: Place): Block[] {
  const found = find(blocks, id)
  if (!found || !fits(found.block.type, to)) return blocks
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
  if (!fits(block.type, { row: beside, column: at }) || block.id === beside) return blocks
  const from = find(blocks, block.id)?.place
  const found = find(blocks, beside)
  if (!found || found.place.column !== undefined) return blocks
  // Only what fits in a column can get one next to it.
  if (!isColumns(found.block) && !fits(found.block.type, { row: beside, column: at })) return blocks
  if (isColumns(found.block) && found.block.columns.length > 3) return blocks
  const put = (other: Block): Block => {
    if (other.id !== beside) return other
    const columns = isColumns(other) ? other.columns : [{ blocks: [other as Leaf] }]
    const wider = columns.toSpliced(at, 0, { width: 1, blocks: [block as Leaf] })
    return { id: isColumns(other) ? other.id : newId, type: 'columns', columns: equal(wider) }
  }
  const next = change(remove(blocks, block.id), (list) =>
    has(list, beside) ? list.map(put) : list,
  )
  if (from?.column === undefined) return next
  // The new column can come before the one that the block left.
  const moved = from.row === beside && at <= from.column ? from.column + 1 : from.column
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

/** Where a block goes with the keyboard. Nothing when it cannot go there. */
export function step(
  blocks: Block[],
  id: string,
  way: 'up' | 'down' | 'before' | 'after' | 'in' | 'out',
): Place | undefined {
  const found = find(blocks, id)
  if (!found) return
  const { row, column, index } = found.place
  const spot = { row, ...(column !== undefined && { column }) }
  if (way === 'up') return index > 0 ? { ...spot, index: index - 1 } : undefined
  if (way === 'down') return index < found.count - 1 ? { ...spot, index: index + 2 } : undefined
  if (way === 'in') {
    // The group below it, or else the one above it.
    if (row !== undefined || !fits(found.block.type, { row: '' })) return
    const [below, above] = [blocks[index + 1], blocks[index - 1]]
    if (below && isGroup(below)) return { row: below.id, index: 0 }
    return above && isGroup(above) ? { row: above.id, index: above.blocks.length } : undefined
  }
  const around = row !== undefined && find(blocks, row)
  if (!around) return
  if (way === 'out') return { ...around.place, index: around.place.index + 1 }
  if (column === undefined || !isColumns(around.block)) return
  const next = column + (way === 'before' ? -1 : 1)
  const target = around.block.columns[next]
  return target && { row, column: next, index: target.blocks.length }
}

/** Where a selection of several blocks starts, and where it goes on. */
interface Range {
  blocks: Block[]
  start: string
  end: string
}

/**
 * The blocks from one to another. They are always next to each other in one list, so for blocks in
 * other lists it takes what is around them.
 */
export function rangeOf(blocks: Block[], start: string, end: string): Range | undefined {
  const at = (id: string) => blocks.findIndex((block) => has(inOrder([block]), id))
  const [from, to] = [at(start), at(end)]
  if (from < 0 || to < 0) return
  if (from === to) {
    for (const [list] of listsIn(blocks[from]!)) {
      const inside = rangeOf(list, start, end)
      if (inside) return inside
    }
  }
  return {
    blocks: blocks.slice(Math.min(from, to), Math.max(from, to) + 1),
    start: blocks[from]!.id,
    end: blocks[to]!.id,
  }
}

/** The block after or before one, in the same list. */
export function beside(blocks: Block[], id: string, by: 1 | -1): string | undefined {
  const at = blocks.findIndex((block) => block.id === id)
  if (at >= 0) return blocks[at + by]?.id
  for (const [list] of blocks.flatMap(listsIn)) {
    if (has(inOrder(list), id)) return beside(list, id, by)
  }
}

/** Puts others in the place of blocks that are next to each other. */
export const replaceAll = (blocks: Block[], ids: string[], next: Block[]): Block[] =>
  change(blocks, (list, spot) => {
    const at = list.findIndex(({ id }) => id === ids[0])
    if (at < 0 || !next.every(({ type }) => fits(type, spot))) return list
    return list.toSpliced(at, ids.length, ...next)
  })

/** Adds blocks and keeps them together, at the closest place where all of them fit. */
export const insertAll = (blocks: Block[], added: Block[], place: Place): Block[] => {
  const { index, ...to } = added.reduce((to, { type }) => closestPlace(blocks, type, to), place)
  return change(blocks, (list, { row, column }) =>
    row === to.row && column === to.column ? list.toSpliced(index, 0, ...added) : list,
  )
}

/** Puts blocks under each other in a new column, see `putBeside`. */
export function insertBeside(blocks: Block[], added: Block[], to: Beside, newId: string): Block[] {
  const [first, ...rest] = added
  if (!first || !added.every(({ type }) => fits(type, { row: to.beside, column: to.at }))) {
    return blocks
  }
  const next = putBeside(blocks, first, to, newId)
  const place = find(next, first.id)?.place
  return place ? insertAll(next, rest, { ...place, index: 1 }) : blocks
}

/** Puts one block in a new group. Others can go in after that. */
export const putInGroup = (blocks: Block[], id: string, newId: string): Block[] =>
  blocks.map((block) =>
    block.id === id && fits(block.type, { row: '' })
      ? { ...(newBlock('section', newId) as Section), blocks: [block as Section['blocks'][number]] }
      : block,
  )

/** Takes the group away and keeps what is in it. */
export const ungroup = (blocks: Block[], id: string): Block[] =>
  blocks.flatMap((block) => (block.id === id && isGroup(block) ? block.blocks : [block]))

/** The blocks from top to bottom, as someone meets them with the arrow keys. */
export const inOrder = (blocks: Block[]): Block[] =>
  blocks.flatMap((block) => [block, ...listsIn(block).flatMap(([list]) => inOrder(list))])

/** The fields for a person in a block, with what to write when one is empty. */
export const partsOf = (block: Block): Part[] =>
  isColumns(block) || isGroup(block) || block.type === 'pattern' ? [] : textOf(block)

/** Puts a picture of a gallery in another place. */
export const movePicture = (block: Gallery, from: number, to: number): Gallery => ({
  ...block,
  pictures: block.pictures.toSpliced(from, 1).toSpliced(to, 0, block.pictures[from]!),
})

/** The steps to what someone selected, from the outside in. Empty for the whole email. */
export function pathTo(blocks: Block[], selected?: Step): Step[] {
  const found = selected && find(blocks, selected.id)
  if (!found) return []
  const { id, column } = selected
  const { block, place } = found
  const inside = column !== undefined && isColumns(block) && block.columns[column]
  const own: Step[] = inside ? [{ id }, { id, column }] : [{ id }]
  if (place.row === undefined) return own
  return [...pathTo(blocks, { id: place.row, column: place.column }), ...own]
}

/** Puts other blocks in the place of one. */
export const swap = (blocks: Block[], id: string, next: Leaf[]): Block[] =>
  change(blocks, (list) =>
    has(list, id) ? list.flatMap((block) => (block.id === id ? next : [block])) : list,
  )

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

type Heading = Extract<Leaf, { type: 'heading' }>

/** Enter in a heading: what is after the cursor goes on as a text. */
export function splitHeading(block: Heading, before: Part[], after: Part[], newId: () => string) {
  const id = newId()
  const text = (text: Part[]): Leaf => ({ id, type: 'text', lines: [{ text }] })
  // At the start, that makes room above it, and the heading stays a heading.
  if (!before.length && after.length) return { blocks: [text([]), block], at: block.id }
  return { blocks: [{ ...block, text: before }, text(after)], at: id }
}

/** What stays before and after a paragraph, when something else comes in its place. */
export function aroundLine(block: Text | Heading, index: number, newId: () => string) {
  const part = (lines: Line[], id: string): Leaf[] =>
    lines.every(({ text }) => isEmpty(text)) ? [] : [{ ...(block as Text), id, lines }]
  const lines = block.type === 'text' ? block.lines : []
  return {
    before: part(lines.slice(0, index), block.id),
    after: part(lines.slice(index + 1), newId()),
  }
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
