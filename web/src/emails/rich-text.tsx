import { Extension, Node, type Editor, type JSONContent } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { cx } from '@vocator/ui-kit'
import { useEffect, useRef, type CSSProperties } from 'react'
import type { Line, Part } from '../../../server/src/email-content.ts'

/** The text of a block, right in the email. Tiptap does the typing, and this turns it into lines. */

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

const off = {
  blockquote: false,
  bulletList: false,
  code: false,
  codeBlock: false,
  dropcursor: false,
  gapcursor: false,
  heading: false,
  horizontalRule: false,
  listItem: false,
  listKeymap: false,
  orderedList: false,
  strike: false,
  trailingNode: false,
  underline: false,
  // The whole email has one Undo.
  undoRedo: false,
} as const

type Kind = 'text' | 'heading' | 'button'

function extensions(kind: Kind) {
  if (kind === 'text') {
    const link = { openOnClick: false, autolink: false, protocols: ['mailto', 'tel'] }
    return [StarterKit.configure({ ...off, link })]
  }
  const plain = { bold: false, italic: false, link: false, document: false } as const
  return [
    StarterKit.configure({ ...off, ...plain }),
    OneParagraph,
    Enter.configure({ breaks: kind === 'heading' }),
  ]
}

const toInline = (parts: Part[]): JSONContent[] =>
  parts.flatMap((part): JSONContent[] => {
    if (part.type === 'field') return []
    const marks = [
      ...(part.bold ? [{ type: 'bold' }] : []),
      ...(part.italic ? [{ type: 'italic' }] : []),
      ...(part.link !== undefined ? [{ type: 'link', attrs: { href: part.link } }] : []),
    ]
    return part.text
      .split(/\r?\n/)
      .flatMap((text, index) => [
        ...(index ? [{ type: 'hardBreak' }] : []),
        ...(text ? [{ type: 'text', text, marks }] : []),
      ])
  })

const toDoc = (lines: Line[]): JSONContent => ({
  type: 'doc',
  content: lines.map(({ text }) => ({ type: 'paragraph', content: toInline(text) })),
})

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

export function useTextEditor({
  kind,
  lines,
  label,
  onLines,
}: {
  kind: Kind
  lines: Line[]
  /** What a screen reader calls it. */
  label: string
  onLines: (lines: Line[]) => void
}): Editor {
  const now = useRef(onLines)
  now.current = onLines
  /** What the editor shows, to notice a change from outside, such as Undo. */
  const shown = useRef(JSON.stringify(lines))
  const attributes = {
    role: 'textbox',
    'aria-label': label,
    'aria-multiline': String(kind !== 'button'),
    class: 'min-h-[1em] whitespace-pre-wrap break-words outline-none',
  }
  const editor = useEditor({
    extensions: extensions(kind),
    content: toDoc(lines),
    // The security headers refuse styles from a script.
    injectCSS: false,
    editorProps: { attributes },
    onUpdate({ editor }) {
      const lines = (editor.getJSON().content ?? []).map(({ content }) => ({
        text: fromInline(content),
      }))
      shown.current = JSON.stringify(lines)
      now.current(lines)
    },
  })
  const wanted = JSON.stringify(lines)
  useEffect(() => {
    if (wanted === shown.current) return
    shown.current = wanted
    const { from, to } = editor.state.selection
    editor.commands.setContent(toDoc(JSON.parse(wanted)), { emitUpdate: false })
    const end = editor.state.doc.content.size - 1
    editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) })
  }, [wanted, editor])
  useEffect(() => {
    editor.setOptions({ editorProps: { attributes } })
  }, [label, editor])
  return editor
}

/** Where someone types. While it is empty, it says what belongs there. */
export function EditText({
  editor,
  empty,
  className,
  style,
}: {
  editor: Editor
  /** Shown while there is nothing. */
  empty?: string
  className?: string
  style?: CSSProperties
}) {
  return (
    <div className={cx('relative', className)} style={style}>
      {empty && (
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 text-[#6b6b6b]">
          {empty}
        </span>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
