/** Personal fields as people see and write them: {{first name|there}}. */

export interface MergeFieldName {
  id: string
  label: string
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const letters = (text: string) => plain(text).replace(/[\s_-]/g, '')

/** The fields with these letters in their name. */
export function searchFields(fields: MergeFieldName[], words: string) {
  const wanted = letters(words)
  return fields.filter(
    ({ id, label }) => letters(label).includes(wanted) || letters(id).startsWith(wanted),
  )
}

/** The only field with this name, or with this id, as in {{firstName}}. */
export function findField(fields: MergeFieldName[], words: string) {
  const wanted = letters(words)
  const same = fields.filter(({ id, label }) => [letters(label), letters(id)].includes(wanted))
  return same.length === 1 ? same[0]!.id : undefined
}

/** The longest text for when a field is empty. */
const most = 200

export function tagOf(fields: MergeFieldName[], field: string, fallback = '') {
  const name = (fields.find(({ id }) => id === field)?.label ?? field).toLowerCase()
  // These would end the tag too early.
  const rest = fallback.replace(/[{}]/g, '').replace(/\s+/g, ' ')
  return `{{${name}${rest && `|${rest}`}}}`
}

/** A new tag, always with its |, and the place after that. Someone goes on typing there. */
export function openTag(fields: MergeFieldName[], field: string, fallback = '') {
  const start = tagOf(fields, field).slice(0, -2)
  const rest = fallback.trim()
    ? tagOf(fields, field, fallback.trim()).slice(start.length + 1, -2)
    : ''
  const from = start.length + 1
  return { tag: `${start}|${rest}}}`, from, to: from + rest.length }
}

export interface MergeTag {
  start: number
  end: number
  text: string
  /** Without it, there is no such field, or the tag has no end. */
  field?: string
  fallback: string
  /** Where the text for when it is empty starts and ends. */
  from: number
  to: number
  isClosed: boolean
}

/** Every tag in a text, also those that are wrong. */
export function readTags(text: string, fields: MergeFieldName[]): MergeTag[] {
  return [...text.matchAll(/\{\{([^{}|\n]*)(\|[^{}\n]*)?\}\}|\{\{[^\s{}]*/g)].map((found) => {
    const [all, name, rest = ''] = found
    const start = found.index
    const end = start + all.length
    const isClosed = name !== undefined
    const fallback = rest.slice(1).trim()
    const field = isClosed && fallback.length <= most ? findField(fields, name) : undefined
    const from = isClosed ? start + 2 + name.length + (rest ? 1 : 0) : end
    return { start, end, text: all, field, fallback, isClosed, from, to: isClosed ? end - 2 : end }
  })
}

/** The tag that the cursor is in. Right before and right after it do not count. */
export const tagAt = (tags: MergeTag[], at: number) =>
  tags.find(({ start, end, isClosed }) => isClosed && at >= start + 2 && at <= end - 1)

/**
 * The text in an element, whatever the browser made of it, and where each letter is. The numbers of
 * `at` and `indexOf` count the letters of `text`.
 */
export function readText(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  const pieces: { node: Text; from: number }[] = []
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      pieces.push({ node, from: text.length })
      text += node.data
    } else if (node.nodeName === 'BR') text += '\n'
  }
  return {
    text,
    at(index: number): [Node, number] {
      const piece = pieces.findLast(({ from }) => from <= index) ?? pieces[0]
      return piece
        ? [piece.node, Math.max(0, Math.min(index - piece.from, piece.node.length))]
        : [element, 0]
    },
    indexOf(node: Node, offset: number) {
      const piece = pieces.find((piece) => piece.node === node)
      if (piece) return piece.from + offset
      // Between other elements: after everything that comes before it.
      const place = document.createRange()
      place.setStart(element, 0)
      place.setEnd(node, offset)
      const before = place.cloneContents()
      return (before.textContent?.length ?? 0) + before.querySelectorAll('br').length
    },
  }
}

export function rangeOf({ at }: ReturnType<typeof readText>, start: number, end: number) {
  const range = document.createRange()
  range.setStart(...at(start))
  range.setEnd(...at(end))
  return range
}
