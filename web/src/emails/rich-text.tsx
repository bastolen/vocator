import {
  Extension,
  InputRule,
  mergeAttributes,
  Node,
  type Editor,
  type JSONContent,
} from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { cx, mergeTip, TypedChoices, useWords } from '@vocator/ui-kit'
import { useEffect, useRef, type CSSProperties } from 'react'
import {
  deepest,
  nest,
  type Branch,
  type Item,
  type Part,
} from '../../../server/src/email-content.ts'
import type { Piece } from './blocks.ts'
import { emailWords } from './words.ts'

/** The text of a block, right in the email. Tiptap does the typing, and this turns it into lines. */

type Labels = Record<string, string>

/** A first name and so on, as one thing that you cannot type in. */
const FieldNode = Node.create<{ labels: () => Labels; whenEmpty: (fallback: string) => string }>({
  name: 'field',
  group: 'inline',
  inline: true,
  atom: true,
  addOptions: () => ({ labels: () => ({}), whenEmpty: String }),
  addAttributes: () => ({
    field: {
      default: 'firstName',
      parseHTML: (element) => element.dataset.field,
      renderHTML: ({ field }) => ({ 'data-field': field }),
    },
    fallback: {
      default: '',
      parseHTML: (element) => element.dataset.fallback ?? '',
      renderHTML: ({ fallback }) => ({ 'data-fallback': fallback }),
    },
  }),
  parseHTML() {
    // Text from another page can have something that looks like it.
    const known = (element: HTMLElement) =>
      Object.hasOwn(this.options.labels(), element.dataset.field ?? '') && null
    return [{ tag: 'span[data-field]', getAttrs: known }]
  },
  renderHTML({ node, HTMLAttributes }) {
    const look = 'group/merge relative rounded-[5px] bg-[#fae1ea] px-1 font-semibold text-[#7a1f45]'
    const fallback = node.attrs.fallback.trim()
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: look }),
      this.options.labels()[node.attrs.field] ?? node.attrs.field,
      ...(fallback ? [['span', { class: mergeTip }, ` ${this.options.whenEmpty(fallback)}`]] : []),
    ]
  },
})

const OneParagraph = Node.create({ name: 'doc', topNode: true, content: 'paragraph' })

/** Enter in a heading is a new line, and in a button nothing. */
const Enter = Extension.create<{ breaks: boolean }>({
  name: 'enter',
  priority: 1000,
  addKeyboardShortcuts() {
    const { breaks } = this.options
    const press = () => (breaks ? this.editor.commands.setHardBreak() : true)
    return { Enter: press, 'Shift-Enter': press }
  },
})

/** In a text: `- ` or `1. ` at the start of a paragraph makes a list of it. */
const StartList = Extension.create<{
  onStart: (index: number, list: { ordered?: true; start?: number }) => void
}>({
  name: 'startList',
  addOptions: () => ({ onStart: () => {} }),
  addInputRules() {
    const { onStart } = this.options
    const rule = (find: RegExp) =>
      new InputRule({
        find,
        handler: ({ state, match }) => {
          const { $from } = state.selection
          if ($from.depth !== 1) return null
          const index = $from.index(0)
          const number = match[1] === undefined ? undefined : Number(match[1])
          // First the space arrives as usual, so Undo gives back what someone typed.
          setTimeout(() =>
            onStart(index, {
              ...(number !== undefined && { ordered: true }),
              ...(number !== undefined && number !== 1 && { start: number }),
            }),
          )
          return null
        },
      })
    return [rule(/^[-*•]\s$/), rule(/^(\d{1,4})[.)]\s$/)]
  },
})

/** Enter on an empty paragraph at the end goes on after the quote. */
const LeaveQuote = Extension.create<{ onLeave: (index: number) => void }>({
  name: 'leaveQuote',
  priority: 1000,
  addOptions: () => ({ onLeave: () => {} }),
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { selection, doc } = this.editor.state
        const { $from, empty } = selection
        const last = doc.childCount - 1
        if (!empty || $from.parent.content.size || !last || $from.index(0) !== last) return false
        setTimeout(() => this.options.onLeave(last))
        return true
      },
    }
  },
})

const OneList = Node.create({ name: 'doc', topNode: true, content: 'list' })

/** Bullets or numbers are the choice of the whole block, so the look comes from around it. */
const ListNode = Node.create({
  name: 'list',
  content: 'listItem+',
  addAttributes: () => ({
    start: { default: null, parseHTML: () => null },
    reversed: { default: null, parseHTML: () => null },
  }),
  parseHTML: () => [{ tag: 'ul' }, { tag: 'ol' }],
  renderHTML: ({ HTMLAttributes }) => ['ol', HTMLAttributes, 0],
})

/** Whether an item can go further in, or back. */
export function canMove(editor: Editor, way: 'in' | 'out') {
  const { $from } = editor.state.selection
  // The document, a list, an item and its paragraph. Every level adds a list and an item.
  const level = ($from.depth - 3) / 2
  if (way === 'out') return level > 0
  return level < deepest && $from.depth >= 3 && $from.index(-2) > 0
}

export const moveItem = (editor: Editor, way: 'in' | 'out') =>
  canMove(editor, way) &&
  (way === 'in'
    ? editor.commands.sinkListItem('listItem')
    : editor.commands.liftListItem('listItem'))

const ItemNode = Node.create<{ onLeave: (index: number) => void }>({
  name: 'listItem',
  content: 'paragraph list*',
  defining: true,
  addOptions: () => ({ onLeave: () => {} }),
  parseHTML: () => [{ tag: 'li' }],
  renderHTML: () => ['li', 0],
  addKeyboardShortcuts() {
    const { editor } = this
    /** Every item has one paragraph, so this counts the items. */
    const leave = () => {
      const { doc, selection } = editor.state
      let index = -1
      doc.nodesBetween(0, selection.from, (node) => {
        if (node.type.name === 'paragraph') index++
      })
      setTimeout(() => this.options.onLeave(index))
      return true
    }
    return {
      Enter() {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parent.content.size) return editor.commands.splitListItem('listItem')
        return moveItem(editor, 'out') || leave()
      },
      Backspace() {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset) return false
        if (moveItem(editor, 'out')) return true
        return $from.index(-2) ? editor.commands.joinTextblockBackward() : leave()
      },
      Delete() {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset < $from.parent.content.size) return false
        return editor.commands.joinTextblockForward()
      },
      // Where an item cannot go further, Tab goes on as everywhere else.
      Tab: () => moveItem(editor, 'in'),
      'Shift-Tab': () => moveItem(editor, 'out'),
    }
  },
})

const off = {
  blockquote: false,
  code: false,
  codeBlock: false,
  dropcursor: false,
  gapcursor: false,
  heading: false,
  horizontalRule: false,
  strike: false,
  trailingNode: false,
  underline: false,
  // The whole email has one Undo.
  undoRedo: false,
} as const

/**
 * `paragraphs` is a text without lists, `cell` is one paragraph with bold, italic and links, and
 * `preformatted` keeps every space.
 */
export type Kind =
  'text' | 'heading' | 'button' | 'list' | 'quote' | 'paragraphs' | 'cell' | 'preformatted'

function extensions(
  kind: Kind,
  labels: () => Labels,
  whenEmpty: (fallback: string) => string,
  onStart: (index: number, list: { ordered?: true; start?: number }) => void,
  onLeave: (index: number) => void,
) {
  const field = FieldNode.configure({ labels, whenEmpty })
  const link = { openOnClick: false, autolink: false, protocols: ['mailto', 'tel'] }
  const lists = {
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
  } as const
  if (kind === 'text') {
    // It knows lists for when someone pastes one, and then it becomes a block of its own.
    return [StarterKit.configure({ ...off, link }), StartList.configure({ onStart }), field]
  }
  if (kind === 'list') {
    return [
      StarterKit.configure({ ...off, ...lists, link, document: false }),
      OneList,
      ListNode,
      ItemNode.configure({ onLeave }),
      field,
    ]
  }
  if (kind === 'quote') {
    return [
      StarterKit.configure({ ...off, ...lists, link }),
      LeaveQuote.configure({ onLeave }),
      field,
    ]
  }
  if (kind === 'paragraphs') return [StarterKit.configure({ ...off, ...lists, link }), field]
  if (kind === 'cell') {
    return [
      StarterKit.configure({ ...off, ...lists, link, document: false }),
      OneParagraph,
      Enter.configure({ breaks: true }),
      field,
    ]
  }
  const plain = { bold: false, italic: false, link: false } as const
  return [
    StarterKit.configure({ ...off, ...plain, ...lists, document: false }),
    OneParagraph,
    Enter.configure({ breaks: kind !== 'button' }),
    field,
  ]
}

const toInline = (parts: Part[]): JSONContent[] =>
  parts.flatMap((part): JSONContent[] => {
    const marks = [
      ...(part.bold ? [{ type: 'bold' }] : []),
      ...(part.italic ? [{ type: 'italic' }] : []),
      ...(part.link !== undefined ? [{ type: 'link', attrs: { href: part.link } }] : []),
    ]
    if (part.type === 'field') {
      return [{ type: 'field', attrs: { field: part.field, fallback: part.fallback }, marks }]
    }
    return part.text
      .split(/\r?\n/)
      .flatMap((text, index) => [
        ...(index ? [{ type: 'hardBreak' }] : []),
        ...(text ? [{ type: 'text', text, marks }] : []),
      ])
  })

const toParagraph = (text: Part[]): JSONContent => ({ type: 'paragraph', content: toInline(text) })

/** What someone writes in a block: paragraphs, or the items of a list. */
export interface Written {
  lines: Item[]
  start?: number
  reversed?: boolean
}

function toDoc(kind: Kind, { lines, start, reversed }: Written): JSONContent {
  if (kind !== 'list') return { type: 'doc', content: lines.map(({ text }) => toParagraph(text)) }
  const toList = (branches: Branch[], attrs?: object): JSONContent => ({
    type: 'list',
    attrs,
    content: branches.map(({ text, items }) => ({
      type: 'listItem',
      content: [toParagraph(text), ...(items.length ? [toList(items)] : [])],
    })),
  })
  const items = nest(lines)
  const attrs = { start: start ?? null, reversed: reversed ? '' : null }
  return { type: 'doc', content: [toList(items.length ? items : [{ text: [], items: [] }], attrs)] }
}

function fromInline(nodes: JSONContent[] = []): Part[] {
  const parts: Part[] = []
  for (const node of nodes) {
    const link = node.marks?.find(({ type }) => type === 'link')?.attrs?.href as string | undefined
    const has = (type: string) => node.marks?.some((mark) => mark.type === type)
    const look = {
      ...(has('bold') && { bold: true as const }),
      ...(has('italic') && { italic: true as const }),
      ...(link !== undefined && { link }),
    }
    if (node.type === 'field') {
      const { field, fallback } = node.attrs as { field: 'firstName'; fallback: string }
      parts.push({ type: 'field', field, fallback, ...look })
      continue
    }
    const text = node.type === 'hardBreak' ? '\n' : (node.text ?? '')
    const last = parts.at(-1)
    const same =
      last?.type === 'text' &&
      (node.type === 'hardBreak' ||
        (last.bold === look.bold && last.italic === look.italic && last.link === look.link))
    if (same) last.text += text
    else parts.push({ type: 'text', text, ...look })
  }
  return parts
}

const isList = ({ type }: JSONContent) => /list$/i.test(type ?? '')

/** The items of a list. More than one paragraph in an item become more items. */
function fromList(list: JSONContent, level = 0): Item[] {
  return (list.content ?? []).flatMap((item) =>
    (item.content ?? []).flatMap((node) =>
      isList(node)
        ? fromList(node, Math.min(level + 1, deepest))
        : [{ text: fromInline(node.content), ...(level && { level }) }],
    ),
  )
}

export function fromDoc(doc: JSONContent): Piece[] {
  const pieces: Piece[] = []
  for (const node of doc.content ?? []) {
    if (isList(node)) {
      const { start } = node.attrs ?? {}
      const ordered = node.type === 'orderedList'
      pieces.push({
        items: fromList(node),
        ...(ordered && { ordered: true }),
        ...(ordered && start > 1 && start < 10_000 && { start }),
      })
      continue
    }
    const last = pieces.at(-1)
    const line = { text: fromInline(node.content) }
    if (last && 'lines' in last) last.lines.push(line)
    else pieces.push({ lines: [line] })
  }
  return pieces
}

export function useTextEditor({
  kind,
  written,
  label,
  hintId,
  fields,
  onLines,
  onPieces,
  onStart,
  onLeave,
  onPaste,
}: {
  kind: Kind
  written: Written
  /** What a screen reader calls it. */
  label: string
  /** The id of a text that says how the keys work. */
  hintId?: string
  fields: Labels
  onLines: (lines: Item[]) => void
  /** Someone pasted a list between paragraphs. */
  onPieces?: (pieces: Piece[]) => void
  /** Someone typed the start of a list in this paragraph. */
  onStart?: (index: number, list: { ordered?: true; start?: number }) => void
  /** Someone wants to go on without the list or the quote here. */
  onLeave?: (index: number) => void
  /** Says whether it did something with what someone pastes. */
  onPaste?: (data: DataTransfer) => boolean
}): Editor {
  const { isWhenEmpty } = useWords(emailWords)
  const latest = { fields, isWhenEmpty, written, onLines, onPieces, onStart, onLeave, onPaste }
  const now = useRef(latest)
  now.current = latest
  /** What the editor shows, to notice a change from outside, such as Undo. */
  const shown = useRef(JSON.stringify(written))
  const attributes = {
    role: 'textbox',
    'aria-label': label,
    'aria-multiline': String(kind !== 'button'),
    ...(hintId && { 'aria-describedby': hintId }),
    class: 'min-h-[1em] whitespace-pre-wrap break-words outline-none',
  }
  const handlePaste = (_view: unknown, { clipboardData: data }: ClipboardEvent) => {
    if (!data) return false
    if (now.current.onPaste?.(data)) return true
    const text = data.getData('text/plain').replaceAll('\r\n', '\n').replaceAll('\t', '    ')
    // As HTML, a browser would take spaces and empty lines away.
    if (kind !== 'preformatted' || !text) return false
    return editor.commands.insertContent(toInline([{ type: 'text', text }]))
  }
  const editor: Editor = useEditor({
    extensions: extensions(
      kind,
      () => now.current.fields,
      (fallback) => now.current.isWhenEmpty(fallback),
      (index, list) => now.current.onStart?.(index, list),
      (index) => now.current.onLeave?.(index),
    ),
    content: toDoc(kind, written),
    // The ones of the lists would keep a list in the text.
    enableInputRules: ['bold', 'italic', 'startList'],
    // The security headers refuse styles from a script.
    injectCSS: false,
    editorProps: { attributes, handlePaste },
    onUpdate({ editor }) {
      const pieces = fromDoc(editor.getJSON())
      if (kind === 'text' && pieces.some((piece) => 'items' in piece)) {
        // The editor goes away with this, so it first has to be ready.
        setTimeout(() => now.current.onPieces?.(pieces))
        return
      }
      const [piece] = pieces
      const lines = !piece ? [] : 'items' in piece ? piece.items : piece.lines
      shown.current = JSON.stringify({ ...now.current.written, lines })
      now.current.onLines(lines)
    },
  })
  const wanted = JSON.stringify(written)
  useEffect(() => {
    if (wanted === shown.current) return
    shown.current = wanted
    const { from, to } = editor.state.selection
    editor.commands.setContent(toDoc(kind, JSON.parse(wanted)), { emitUpdate: false })
    const end = editor.state.doc.content.size - 1
    editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) })
  }, [wanted, kind, editor])
  useEffect(() => {
    editor.setOptions({ editorProps: { attributes, handlePaste } })
  }, [label, editor])
  return editor
}

/**
 * Adds a personal field. Without words for when it is empty, it gets those of the same field in this
 * text.
 */
export function insertField(
  editor: Editor,
  field: string,
  at?: { from: number; to: number },
  given?: string,
) {
  let fallback = given ?? ''
  editor.state.doc.descendants(({ type, attrs }) => {
    if (type.name === 'field' && attrs.field === field) fallback ||= attrs.fallback
  })
  const { from, to } = at ?? editor.state.selection
  editor
    .chain()
    .focus()
    .insertContentAt({ from, to }, { type: 'field', attrs: { field, fallback } })
    .run()
}

/** Where someone types. While it is empty, it says what belongs there. */
export function EditText({
  editor,
  empty,
  emptyClassName,
  className,
  style,
}: {
  editor: Editor
  /** Shown while there is nothing. */
  empty?: string
  emptyClassName?: string
  className?: string
  style?: CSSProperties
}) {
  const text = useWords(emailWords)
  return (
    <div className={cx('relative', className)} style={style}>
      {empty && (
        <span
          aria-hidden
          className={cx(
            'pointer-events-none absolute inset-x-0 top-0 text-[#6b6b6b]',
            emptyClassName,
          )}
        >
          {empty}
        </span>
      )}
      <EditorContent editor={editor} />
      <TypedChoices
        editor={() => editor.view.dom}
        label={text.personalFields}
        choices={Object.entries(text.fields).map(([id, label]) => ({ id, label }))}
        onChoose={(field, typed, fallback) => {
          const { view } = editor
          const from = view.posAtDOM(typed.startContainer, typed.startOffset)
          const to = view.posAtDOM(typed.endContainer, typed.endOffset)
          insertField(editor, field, { from, to }, fallback)
        }}
      />
    </div>
  )
}
