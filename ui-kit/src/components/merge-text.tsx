import { PlusIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react'
import { Button, IconButton } from './actions.tsx'
import { cx } from './base.tsx'
import { box, edge, Field, FieldFrame, mergeLook, mergeTip, type FieldProps } from './fields.tsx'
import { Menu } from './menus.tsx'
import { useText } from './language.tsx'
import { TypedChoices } from './typed-choices.tsx'

/** A piece of text, or a place that is filled in for each person. */
export type TextPart =
  | { type: 'text'; text: string }
  /** `fallback` is for people of whom this is not known. */
  | { type: 'field'; field: string; fallback: string }

export interface MergeTextFieldProps extends Omit<FieldProps, 'height' | 'invalid'> {
  value: TextPart[]
  onChange: (value: TextPart[]) => void
  /** What people can add, such as a first name. */
  fields: { id: string; label: string }[]
  /** For more than one line. */
  multiline?: boolean
  /** For where there is little room: the button to add a field is only a plus. */
  compact?: boolean
  onBlur?: () => void
  /** Enter in a field of one line. */
  onEnter?: () => void
  /** So `FormErrors` can go to it. */
  name?: string
}

/** Text with personal fields in it. Under it is a field for what to write when one is empty. */
export function MergeTextField({
  value,
  onChange,
  fields,
  multiline,
  compact,
  onBlur,
  onEnter,
  name,
  ...frame
}: MergeTextFieldProps) {
  const text = useText()
  const editor = useRef<HTMLDivElement>(null)
  /** What the editor shows now, to notice a new value from outside. */
  const shown = useRef<TextPart[]>(undefined)
  /** Where someone was typing, because the menu takes the focus away. */
  const caret = useRef<Range>(undefined)
  const [news, setNews] = useState('')
  const labelOf = (field: string) => fields.find(({ id }) => id === field)?.label ?? field

  function chip(field: string, fallback: string) {
    const element = document.createElement('span')
    element.contentEditable = 'false'
    element.className = cx(mergeLook, 'group/merge relative')
    element.dataset.field = field
    describe(element, fallback)
    return element
  }

  /** The name of the field, and what comes there when it is empty. */
  function describe(element: HTMLElement, fallback = element.dataset.fallback!) {
    element.dataset.fallback = fallback
    element.textContent = labelOf(element.dataset.field!)
    if (!fallback.trim()) return
    const tip = document.createElement('span')
    tip.className = mergeTip
    tip.textContent = ` ${text.isWhenEmpty(fallback.trim())}`
    element.append(tip)
  }

  // The browser changes the text itself while someone types, so React stays out of it.
  useEffect(() => {
    if (value === shown.current) return
    shown.current = value
    caret.current = undefined
    editor.current!.replaceChildren(
      ...value.map((part) =>
        part.type === 'text' ? document.createTextNode(part.text) : chip(part.field, part.fallback),
      ),
    )
  })

  // Another language has other names for the fields.
  const labels = fields.map(({ label }) => label).join()
  useEffect(() => {
    for (const element of chipsIn(editor.current!)) {
      describe(element)
    }
  }, [labels])

  useEffect(() => {
    const remember = () => {
      const selection = getSelection()
      if (selection?.rangeCount && editor.current?.contains(selection.anchorNode)) {
        caret.current = selection.getRangeAt(0).cloneRange()
      }
    }
    document.addEventListener('selectionchange', remember)
    return () => document.removeEventListener('selectionchange', remember)
  }, [])

  function changed() {
    shown.current = read(editor.current!, multiline)
    onChange(shown.current)
  }

  /** Where someone typed {{, or else where they were last. */
  function add(field: string, typed?: Range, fallback?: string) {
    const place = typed ?? caret.current ?? document.createRange()
    if (!typed && !caret.current) {
      place.selectNodeContents(editor.current!)
      place.collapse(false)
    }
    const same = value.find((part) => part.type === 'field' && part.field === field)
    const element = chip(field, fallback ?? (same?.type === 'field' ? same.fallback : ''))
    place.deleteContents()
    place.insertNode(element)
    changed()
    setNews(text.added(labelOf(field)))
    const goOn = () => {
      editor.current?.focus()
      getSelection()?.collapse(
        element.parentNode,
        [...element.parentNode!.childNodes].indexOf(element) + 1,
      )
    }
    if (typed) goOn()
    // The menu gives the focus back to its button first.
    else requestAnimationFrame(goOn)
  }

  function paste(event: ClipboardEvent) {
    if (multiline) return
    event.preventDefault()
    const pasted = event.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ')
    // The only way that Undo knows about.
    document.execCommand('insertText', false, pasted)
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <FieldFrame
        {...frame}
        aside={
          <Menu
            align="end"
            items={fields.map(({ id, label }) => ({ label, onSelect: () => add(id) }))}
            trigger={(open) =>
              compact ? (
                <IconButton
                  {...open}
                  type="button"
                  icon={PlusIcon}
                  label={`${text.addMergeField}: ${frame.label}`}
                  className="-my-2.5"
                />
              ) : (
                <Button
                  {...open}
                  type="button"
                  kind="quiet"
                  size="small"
                  icon={PlusIcon}
                  aria-label={`${text.addMergeField}: ${frame.label}`}
                  className="-my-1.5"
                >
                  {text.addMergeField}
                </Button>
              )
            }
          />
        }
      >
        {({ id, ...field }) => (
          <div
            {...field}
            ref={editor}
            id={id}
            role="textbox"
            aria-labelledby={`${id}-label`}
            aria-multiline={multiline}
            data-name={name}
            tabIndex={0}
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            onInput={changed}
            onPaste={paste}
            onBeforeInput={(event: FormEvent) => {
              const typed = (event.nativeEvent as InputEvent).data
              if (!multiline && typed === '\n') event.preventDefault()
            }}
            onKeyDown={(event) => {
              if (multiline || event.key !== 'Enter') return
              event.preventDefault()
              onEnter?.()
            }}
            onBlur={onBlur}
            className={cx(
              box,
              edge(frame.error),
              'py-2 break-words whitespace-pre-wrap',
              multiline && 'min-h-32',
            )}
          />
        )}
      </FieldFrame>
      <TypedChoices
        editor={() => editor.current}
        label={text.mergeFields}
        choices={fields}
        onChoose={add}
      />
      <span role="status" className="sr-only">
        {news}
      </span>
      {value.some(({ type }) => type === 'field') && (
        <div className={cx('grid gap-3 ps-4', !compact && 'sm:grid-cols-2')}>
          {value
            .filter((part) => part.type === 'field')
            .map(({ field, fallback }, index) => (
              <Field
                key={index}
                label={text.whenEmpty(labelOf(field))}
                autoComplete="off"
                maxLength={200}
                value={fallback}
                onChange={({ target }) => {
                  describe(chipsIn(editor.current!)[index]!, target.value)
                  changed()
                }}
              />
            ))}
        </div>
      )}
    </div>
  )
}

const chipsIn = (editor: Element) => [...editor.querySelectorAll<HTMLElement>('[data-field]')]

/** What someone wrote, from what the browser made of it. */
function read(editor: Element, multiline = false) {
  const parts: TextPart[] = []
  const write = (text: string) => {
    const last = parts.at(-1)
    if (last?.type === 'text') last.text += text
    else if (text) parts.push({ type: 'text', text })
  }
  function visit(node: Node) {
    if (node instanceof Text) return write(multiline ? node.data : node.data.replace(/\n/g, ' '))
    if (!(node instanceof HTMLElement)) return
    const { field, fallback = '' } = node.dataset
    if (field) return void parts.push({ type: 'field', field, fallback })
    if (node.tagName === 'BR') return write(multiline ? '\n' : '')
    node.childNodes.forEach(visit)
  }
  editor.childNodes.forEach(visit)
  return parts
}
