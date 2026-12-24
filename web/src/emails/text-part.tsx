import type { Editor } from '@tiptap/core'
import { useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import type { Block, Item } from '../../../server/src/email-content.ts'
import { TextButtons, type Tools } from './block.tsx'
import { EditText, useTextEditor } from './rich-text.tsx'
import type { Kind } from './text-doc.ts'
import { emailWords } from './words.ts'

/** For blocks with more than one text in them. */

type Active = { editor: Editor; rich: boolean }

/** The buttons for the text where someone was last. */
export function useTextButtons(block: Block, tools: Tools) {
  const [active, setActive] = useState<Active>()
  return {
    onActive: setActive,
    buttons: active && !active.editor.isDestroyed && (
      <TextButtons {...active} {...{ block, tools }} list={false} />
    ),
  }
}

export function TextPart({
  kind,
  lines,
  label,
  empty,
  hintId,
  className,
  onLines,
  onActive,
  onEmpty,
  onPaste,
}: {
  kind: Kind
  lines: Item[]
  label: string
  empty?: string
  hintId?: string
  className?: string
  onLines: (lines: Item[]) => void
  onActive: (active: Active) => void
  /** Someone deletes while there is nothing. */
  onEmpty?: (go: 'before' | 'after') => void
  onPaste?: (data: DataTransfer) => boolean
}) {
  const text = useWords(emailWords)
  const editor = useTextEditor({
    kind,
    written: { lines },
    label,
    hintId,
    fields: text.fields,
    onLines,
    onEmpty,
    onPaste,
  })
  const isEmpty = lines.every(({ text }) => !text.length)
  return (
    <div onFocus={() => onActive({ editor, rich: kind === 'cell' || kind === 'paragraphs' })}>
      <EditText editor={editor} empty={isEmpty ? empty : undefined} className={className} />
    </div>
  )
}
