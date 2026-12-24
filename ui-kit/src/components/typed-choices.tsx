import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { cx } from './base.tsx'
import { useText } from './language.tsx'
import { FoundCount, useActiveInView } from './menus.tsx'
import { Options, optionId } from './select.tsx'

export interface TypedChoicesProps {
  /** The element where someone writes. It has to be there before this one shows. */
  editor: () => HTMLElement | null
  /** What the list has, such as "Personal fields". */
  label: string
  choices: { id: string; label: string }[]
  /**
   * `typed` is the {{ with what someone wrote after it, to put the choice in its place. `fallback` is
   * what they wrote after a |, for when it is empty.
   */
  onChoose: (id: string, typed: Range, fallback?: string) => void
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const letters = (text: string) => plain(text).replace(/[\s_-]/g, '')

/** The {{ before the cursor and what is after it. `isDone` is whether }} closes it. */
function findTyped(editor: HTMLElement) {
  const selection = getSelection()
  if (!selection?.isCollapsed || !selection.anchorNode || !editor.contains(selection.anchorNode)) {
    return
  }
  let node: Node | null = selection.anchorNode
  let end = selection.anchorOffset
  if (!(node instanceof Text)) {
    node = node.childNodes[end - 1] ?? null
    if (!(node instanceof Text)) return
    end = node.length
  }
  // The browser can have one text in several pieces.
  const pieces = [{ node, text: node.data.slice(0, end) }]
  for (let before = node.previousSibling; before instanceof Text; before = before.previousSibling) {
    pieces.unshift({ node: before, text: before.data })
  }
  const all = pieces.map(({ text }) => text).join('')
  // A dot is not in a name, so it stays free for a choice such as {{country.value}}.
  const found = /\{\{([\p{L}\p{M}\p{N} _-]{0,60})(?:\|([^{}\n]{0,200}))?(\}{0,2})$/u.exec(all)
  if (!found) return
  const words = found[1]!
  const range = document.createRange()
  let from = all.length - found[0].length
  for (const piece of pieces) {
    if (from < piece.text.length) {
      range.setStart(piece.node, from)
      break
    }
    from -= piece.text.length
  }
  range.setEnd(node, end)
  return { range, words, fallback: found[2], braces: found[3]!.length }
}

/**
 * A list that opens when someone types {{ in a text, and gets shorter as they go on. The focus stays
 * in the text, which says which choice is active.
 */
export function TypedChoices({ editor, label, choices, onChoose }: TypedChoicesProps) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const text = useText()
  const [typed, setTyped] = useState<NonNullable<ReturnType<typeof findTyped>>>()
  const [active, setActive] = useState(0)
  /** Someone closed the list with Escape, and goes on with the same word. */
  const closed = useRef(false)
  const found = typed ? find(typed.words) : []
  const chosen = found[Math.min(active, found.length - 1)]
  // After a |, someone goes on with the one that was marked.
  const isTaken = typed?.fallback !== undefined
  const options = isTaken && chosen ? [chosen] : found
  const at = isTaken ? 0 : Math.min(active, options.length - 1)
  const open = options.length > 0
  const activeId = open ? optionId(id, at) : undefined
  useActiveInView(activeId)

  function find(words: string) {
    const wanted = letters(words)
    return choices
      .filter(({ id, label }) => letters(label).includes(wanted) || letters(id).startsWith(wanted))
      .map(({ id, label }) => ({ value: id, label }))
  }

  /** The only choice with this name, or with this id, as in {{firstName}}. */
  function exact(words: string) {
    const wanted = letters(words)
    const same = choices.filter(({ id, label }) => [letters(label), letters(id)].includes(wanted))
    return same.length === 1 ? same[0]!.id : undefined
  }

  /** The field that closing it gives. */
  const fieldOf = (words: string) => (isTaken ? chosen?.value : undefined) ?? exact(words)

  function choose(field: string) {
    const element = editor()
    const place = element && findTyped(element)
    setTyped(undefined)
    if (place) onChoose(field, place.range, place.fallback?.trim() || undefined)
  }

  const now = useRef({ find, exact, fieldOf, choose, options, at, typed, isTaken })
  now.current = { find, exact, fieldOf, choose, options, at, typed, isTaken }

  useEffect(() => {
    const element = editor()
    if (!element) return
    function look(wrote: boolean) {
      const next = findTyped(element!)
      if (!next) closed.current = false
      // Only typing opens it, and not going past a {{ that is there.
      if (!next || closed.current || (!wrote && !now.current.typed)) return setTyped(undefined)
      // Some keyboards on a phone skip `close`. The editor still has to read what came.
      if (next.braces === 2) {
        setTyped(undefined)
        const field = now.current.fieldOf(next.words)
        if (field) setTimeout(() => now.current.choose(field))
        return
      }
      if (next.words !== now.current.typed?.words) {
        const { find, exact } = now.current
        const same = exact(next.words)
        setActive(
          Math.max(
            0,
            find(next.words).findIndex(({ value }) => value === same),
          ),
        )
      }
      setTyped(next)
    }
    /** The last } makes the field, before it is in the text itself. */
    function close(event: InputEvent) {
      if (event.data !== '}' || event.isComposing || closed.current) return
      const next = findTyped(element!)
      if (next?.braces !== 1) return
      const field = now.current.fieldOf(next.words)
      if (!field) return
      event.preventDefault()
      event.stopImmediatePropagation()
      now.current.choose(field)
    }
    const write = () => look(true)
    const move = () => now.current.typed && look(false)
    const leave = () => setTyped(undefined)
    // Before the editor itself, which has its own Enter and arrow keys.
    function press(event: KeyboardEvent) {
      const { options, at, typed, isTaken, choose } = now.current
      if (!typed || !options.length || event.isComposing) return
      const last = options.length - 1
      const { key } = event
      if (key === 'Tab') return leave()
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(key)) return
      if (isTaken && key.startsWith('Arrow')) return
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (key === 'ArrowDown') setActive(at === last ? 0 : at + 1)
      if (key === 'ArrowUp') setActive(at ? at - 1 : last)
      if (key === 'Enter') choose(options[at]!.value)
      if (key === 'Escape') {
        closed.current = true
        leave()
      }
    }
    element.addEventListener('beforeinput', close, true)
    element.addEventListener('input', write)
    element.addEventListener('keydown', press, true)
    element.addEventListener('blur', leave)
    document.addEventListener('selectionchange', move)
    return () => {
      element.removeEventListener('beforeinput', close, true)
      element.removeEventListener('input', write)
      element.removeEventListener('keydown', press, true)
      element.removeEventListener('blur', leave)
      document.removeEventListener('selectionchange', move)
    }
  }, [])

  useEffect(() => {
    const element = editor()
    if (!element || !activeId) return
    element.setAttribute('aria-controls', id)
    element.setAttribute('aria-activedescendant', activeId)
    return () => {
      element.removeAttribute('aria-controls')
      element.removeAttribute('aria-activedescendant')
    }
  }, [activeId, id])

  useLayoutEffect(() => {
    const element = list.current
    if (!element || !typed) return
    element.showPopover()
    const place = () => {
      const at = typed.range.getBoundingClientRect()
      const { offsetWidth: width, offsetHeight: height, style } = element
      const below = at.bottom + 6
      const top = below + height > innerHeight - 8 ? Math.max(8, at.top - height - 6) : below
      const rtl = getComputedStyle(element).direction === 'rtl'
      const left = rtl ? at.right - width : at.left
      style.top = `${top}px`
      style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`
    }
    place()
    addEventListener('scroll', place, true)
    addEventListener('resize', place)
    return () => {
      removeEventListener('scroll', place, true)
      removeEventListener('resize', place)
    }
  }, [typed, options.length])

  const hint = isTaken && chosen ? text.typeFallback(chosen.label) : text.typeBar

  return (
    <>
      {open && (
        <div
          ref={list}
          id={id}
          popover="manual"
          role="listbox"
          aria-label={label}
          dir={document.documentElement.dir}
          lang={document.documentElement.lang}
          data-surface="white"
          // The focus stays in the text.
          onMouseDown={(event) => event.preventDefault()}
          className={cx(
            'v-tools fixed inset-auto m-0 max-h-72 w-60 max-w-[calc(100vw-16px)] overflow-y-auto',
            'rounded-control border border-control-border bg-float p-1 text-start font-sans text-body text-text shadow-panel',
          )}
        >
          <p aria-hidden className="px-3 pt-2 pb-1 text-small font-normal text-text-muted">
            {label}
          </p>
          <Options
            id={id}
            options={options}
            value=""
            active={at}
            onActive={setActive}
            onChoose={({ value }) => choose(value)}
          />
          <p
            aria-hidden
            className="mt-1 border-t border-line px-3 pt-2 pb-1.5 text-small font-normal text-text-muted wrap-anywhere"
          >
            {typed?.fallback?.trim()
              ? text.isWhenEmpty(`\u2068${typed.fallback.trim()}\u2069`)
              : hint}
          </p>
        </div>
      )}
      {open && !isTaken && <FoundCount count={options.length} />}
      {open && (
        <span role="status" className="sr-only">
          {hint}
        </span>
      )}
    </>
  )
}
