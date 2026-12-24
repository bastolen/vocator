import type { JSONContent } from '@tiptap/core'
import { readTags, tagOf } from '@vocator/ui-kit/merge-tags'
import {
  deepest,
  nest,
  type Branch,
  type FieldName,
  type Item,
  type Part,
} from '../../../server/src/email-content.ts'
import type { Piece } from './blocks.ts'

/** Turns the lines of a block into what Tiptap shows, and back. There, a personal field is a tag. */

export type Labels = Record<string, string>

export const listOf = (labels: Labels) =>
  Object.entries(labels).map(([id, label]) => ({ id, label }))

/**
 * `paragraphs` is a text without lists, `cell` is one paragraph with formatting and links, and
 * `preformatted` keeps every space.
 */
export type Kind =
  'text' | 'heading' | 'button' | 'list' | 'quote' | 'paragraphs' | 'cell' | 'preformatted'

const looks = ['bold', 'italic', 'underline', 'strike', 'color', 'link'] as const

export const toInline = (parts: Part[], labels: Labels): JSONContent[] =>
  parts.flatMap((part): JSONContent[] => {
    const marks = [
      ...(part.bold ? [{ type: 'bold' }] : []),
      ...(part.italic ? [{ type: 'italic' }] : []),
      ...(part.underline ? [{ type: 'underline' }] : []),
      ...(part.strike ? [{ type: 'strike' }] : []),
      ...(part.color ? [{ type: 'color', attrs: { color: part.color } }] : []),
      ...(part.link !== undefined ? [{ type: 'link', attrs: { href: part.link } }] : []),
    ]
    const text = part.type === 'text' ? part.text : tagOf(listOf(labels), part.field, part.fallback)
    return text
      .split(/\r?\n/)
      .flatMap((text, index) => [
        ...(index ? [{ type: 'hardBreak' }] : []),
        ...(text ? [{ type: 'text', text, marks }] : []),
      ])
  })

const toParagraph = (text: Part[], labels: Labels): JSONContent => ({
  type: 'paragraph',
  content: toInline(text, labels),
})

/** What someone writes in a block: paragraphs, or the items of a list. */
export interface Written {
  lines: Item[]
  start?: number
  reversed?: boolean
}

export function toDoc(
  kind: Kind,
  { lines, start, reversed }: Written,
  labels: Labels,
): JSONContent {
  if (kind !== 'list')
    return { type: 'doc', content: lines.map(({ text }) => toParagraph(text, labels)) }
  const toList = (branches: Branch[], attrs?: object): JSONContent => ({
    type: 'list',
    attrs,
    content: branches.map(({ text, items }) => ({
      type: 'listItem',
      content: [toParagraph(text, labels), ...(items.length ? [toList(items)] : [])],
    })),
  })
  const items = nest(lines)
  const attrs = { start: start ?? null, reversed: reversed ? '' : null }
  return { type: 'doc', content: [toList(items.length ? items : [{ text: [], items: [] }], attrs)] }
}

function fromInline(nodes: JSONContent[] = [], labels: Labels): Part[] {
  const pieces = nodes.map((node) => {
    const mark = (name: string) => node.marks?.find(({ type }) => type === name)
    const link = mark('link')?.attrs?.href as string | undefined
    const color = mark('color')?.attrs?.color as string | undefined
    return {
      isBreak: node.type === 'hardBreak',
      text: node.type === 'hardBreak' ? '\n' : (node.text ?? ''),
      look: {
        ...(mark('bold') && { bold: true as const }),
        ...(mark('italic') && { italic: true as const }),
        ...(mark('underline') && { underline: true as const }),
        ...(mark('strike') && { strike: true as const }),
        ...(color && { color }),
        ...(link !== undefined && { link }),
      },
    }
  })
  const all = pieces.map(({ text }) => text).join('')
  const tags = readTags(all, listOf(labels)).filter(({ field }) => field)
  const parts: Part[] = []
  let at = 0
  for (const { text, look, isBreak } of pieces) {
    const end = at + text.length
    const write = (text: string) => {
      const last = parts.at(-1)
      const same =
        last?.type === 'text' &&
        (isBreak || looks.every((key) => last[key] === look[key]))
      if (same) last.text += text
      else if (text) parts.push({ type: 'text', text, ...look })
    }
    while (at < end) {
      const tag = tags[0]
      if (!tag || tag.start >= end) {
        write(all.slice(at, end))
        at = end
      } else if (at < tag.start) {
        write(all.slice(at, tag.start))
        at = tag.start
      } else {
        // Half of a tag can be bold. Then the whole tag looks as it starts.
        if (at === tag.start) {
          const { field, fallback } = tag
          parts.push({ type: 'field', field: field as FieldName, fallback, ...look })
        }
        at = Math.min(end, tag.end)
        if (at === tag.end) tags.shift()
      }
    }
  }
  return parts
}

const isList = ({ type }: JSONContent) => /list$/i.test(type ?? '')

/** The items of a list. More than one paragraph in an item become more items. */
function fromList(list: JSONContent, labels: Labels, level = 0): Item[] {
  return (list.content ?? []).flatMap((item) =>
    (item.content ?? []).flatMap((node) =>
      isList(node)
        ? fromList(node, labels, Math.min(level + 1, deepest))
        : [{ text: fromInline(node.content, labels), ...(level && { level }) }],
    ),
  )
}

export function fromDoc(doc: JSONContent, labels: Labels): Piece[] {
  const pieces: Piece[] = []
  for (const node of doc.content ?? []) {
    if (isList(node)) {
      const { start } = node.attrs ?? {}
      const ordered = node.type === 'orderedList'
      pieces.push({
        items: fromList(node, labels),
        ...(ordered && { ordered: true }),
        ...(ordered && start > 1 && start < 10_000 && { start }),
      })
      continue
    }
    const last = pieces.at(-1)
    const line = { text: fromInline(node.content, labels) }
    if (last && 'lines' in last) last.lines.push(line)
    else pieces.push({ lines: [line] })
  }
  return pieces
}
