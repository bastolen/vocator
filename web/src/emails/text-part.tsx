import type { Editor } from '@tiptap/core'
import { Field, useLanguage, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import type { FieldName, Item, Leaf } from '../../../server/src/email-content.ts'
import { TextButtons } from './block.tsx'
import { partsOf, setFallback } from './blocks.ts'
import { EditText, useTextEditor, type Kind } from './rich-text.tsx'
import { emailWords } from './words.ts'

/** For blocks with more than one text in them. */

type Active = { editor: Editor; rich: boolean }

/** The buttons for the text where someone was last. */
export function useTextButtons() {
  const [active, setActive] = useState<Active>()
  return {
    onActive: setActive,
    buttons: active && !active.editor.isDestroyed && (
      <TextButtons editor={active.editor} rich={active.rich} list={false} />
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
    onPaste,
  })
  const isEmpty = lines.every(({ text }) => !text.length)
  return (
    <div onFocus={() => onActive({ editor, rich: kind === 'cell' || kind === 'paragraphs' })}>
      <EditText editor={editor} empty={isEmpty ? empty : undefined} className={className} />
    </div>
  )
}

/** What to write when Vocator does not know something about a person. */
export function Fallbacks<T extends Leaf>({
  block,
  onChange,
}: {
  block: T
  onChange: (block: Leaf) => void
}) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  // The same field can have other words in another sentence. Those get a line of their own.
  const used = new Map<FieldName, string[]>()
  for (const part of partsOf(block)) {
    if (part.type !== 'field') continue
    const fallbacks = used.get(part.field) ?? []
    if (!fallbacks.includes(part.fallback)) used.set(part.field, [...fallbacks, part.fallback])
  }
  return [...used].flatMap(([field, fallbacks]) =>
    fallbacks.map((fallback, index) => (
      <Field
        key={`${field} ${index}`}
        label={text.whenEmpty(
          text.fields[field]!,
          fallbacks.length > 1 ? number(index + 1) : undefined,
        )}
        autoComplete="off"
        maxLength={200}
        value={fallback}
        onChange={({ target }) => onChange(setFallback(block, field, target.value, fallback))}
      />
    )),
  )
}
