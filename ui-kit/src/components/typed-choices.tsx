import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { cx } from './base.tsx'
import { useText } from './language.tsx'
import { findField, rangeOf, readTags, readText, searchFields, tagAt } from './merge-tags.ts'
import type { MergeFieldName } from './merge-tags.ts'
import { FoundCount, useActiveInView } from './menus.tsx'
import { Options, optionId } from './select.tsx'

export interface TypedChoicesProps {
  /** The element where someone writes. It has to be there before this one shows. */
  editor: () => HTMLElement | null
  /** What the list has, such as "Personal fields". */
  label: string
  choices: MergeFieldName[]
  /**
   * `typed` is the tag so far, from its {{ to the cursor, or to its }}. The choice goes in its place.
   * `fallback` is what the tag had already after a |.
   */
  onChoose: (id: string, typed: Range, fallback?: string) => void
}

/** The paragraph with the cursor, and the tag that someone is writing there. */
function findTyped(editor: HTMLElement) {
  const selection = getSelection()
  const node = selection?.anchorNode
  if (!selection?.isCollapsed || !node || !editor.contains(node)) return
  const element = node instanceof Element ? node : node.parentElement!
  const line = element.closest('p')
  const read = readText(line && editor.contains(line) ? line : editor)
  const caret = read.indexOf(node, selection.anchorOffset)
  const tag = tagAt(readTags(read.text, []), caret)
  // A dot is not in a name, so it stays free for a choice such as {{country.value}}.
  const name = /\{\{([\p{L}\p{M}\p{N} _-]{0,60})(\|?)$/u.exec(read.text.slice(0, caret))
  const typed = name && {
    words: name[1]!,
    /** Someone just wrote the | as well. */
    hasBar: Boolean(name[2]),
    range: rangeOf(read, name.index, tag?.end ?? caret),
    fallback: tag?.fallback.replace(/^\|/, ''),
  }
  return { read, caret, tag, typed }
}

/**
 * A list that opens when someone types {{ in a text, and gets shorter as they go on. The focus stays
 * in the text, which says which choice is active. It also has the keys to leave a tag.
 */
export function TypedChoices({ editor, label, choices, onChoose }: TypedChoicesProps) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const text = useText()
  const [typed, setTyped] =
    useState<NonNullable<NonNullable<ReturnType<typeof findTyped>>['typed']>>()
  const [active, setActive] = useState(0)
  /** Someone closed the list with Escape, and goes on with the same word. */
  const closed = useRef(false)
  const options = typed ? find(typed.words) : []
  const at = Math.min(active, options.length - 1)
  const open = options.length > 0
  const activeId = open ? optionId(id, at) : undefined
  useActiveInView(activeId)

  function find(words: string) {
    return searchFields(choices, words).map(({ id, label }) => ({ value: id, label }))
  }

  function choose(field: string) {
    const element = editor()
    const place = element && findTyped(element)?.typed
    setTyped(undefined)
    if (place) onChoose(field, place.range, place.fallback)
  }

  const now = useRef({ choices, find, choose, options, at, typed })
  now.current = { choices, find, choose, options, at, typed }

  useEffect(() => {
    const element = editor()
    if (!element) return
    function look(wrote: boolean) {
      const next = findTyped(element!)?.typed
      if (!next) closed.current = false
      // Only typing opens it, and not going past a {{ that is there.
      if (!next || closed.current || (!wrote && !now.current.typed)) return setTyped(undefined)
      if (next.hasBar) return setTyped(undefined)
      if (next.words !== now.current.typed?.words) {
        const { choices, find } = now.current
        const same = findField(choices, next.words)
        const index = find(next.words).findIndex(({ value }) => value === same)
        setActive(Math.max(0, index))
      }
      setTyped(next)
    }
    const stop = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    function before(event: InputEvent) {
      if (event.isComposing) return
      const { typed, options, at, choose } = now.current
      // A | goes on with the choice that is marked.
      if (event.data === '|' && typed && options.length) {
        stop(event)
        return choose(options[at]!.value)
      }
      if (event.data !== '}') return
      const found = findTyped(element!)
      if (!found?.tag || found.read.text[found.caret] !== '}') return
      // The } is there already.
      stop(event)
      getSelection()!.collapse(...found.read.at(found.caret + 1))
    }
    // Some keyboards on a phone skip `before`, so this does the same after it. The editor first has
    // to read what came.
    function write(event: Event) {
      const { data } = event as InputEvent
      const { typed, options, at, choose } = now.current
      if (data === '|' && typed && options.length) setTimeout(() => choose(options[at]!.value))
      if (data === '}') setTimeout(dropBraces)
      look(true)
    }
    /** Takes away the }} that were there already, after someone typed them. */
    function dropBraces() {
      const found = findTyped(element!)
      if (!found) return
      const { read, caret } = found
      const before = /\{\{[^{}\n]*(\}{1,2})$/.exec(read.text.slice(0, caret))
      const after = /^\}*/.exec(read.text.slice(caret))![0].length
      const extra = before ? Math.min(after, before[1]!.length + after - 2) : 0
      if (extra <= 0) return
      const selection = getSelection()!
      selection.removeAllRanges()
      selection.addRange(rangeOf(read, caret, caret + extra))
      document.execCommand('delete')
    }
    const move = () => now.current.typed && look(false)
    const leave = () => setTyped(undefined)
    // Before the editor itself, which has its own Enter and arrow keys.
    function press(event: KeyboardEvent) {
      if (event.isComposing) return
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      const { options, at, typed, choose } = now.current
      const { key } = event
      if (!typed || !options.length) {
        if (key !== 'Enter' && key !== 'Tab') return
        const found = findTyped(element!)
        if (!found?.tag) return
        stop(event)
        return getSelection()!.collapse(...found.read.at(found.tag.end))
      }
      const last = options.length - 1
      if (key === 'Tab') return leave()
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(key)) return
      stop(event)
      if (key === 'ArrowDown') setActive(at === last ? 0 : at + 1)
      if (key === 'ArrowUp') setActive(at ? at - 1 : last)
      if (key === 'Enter') choose(options[at]!.value)
      if (key === 'Escape') {
        closed.current = true
        leave()
      }
    }
    element.addEventListener('beforeinput', before, true)
    element.addEventListener('input', write)
    element.addEventListener('keydown', press, true)
    element.addEventListener('blur', leave)
    document.addEventListener('selectionchange', move)
    return () => {
      element.removeEventListener('beforeinput', before, true)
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
            {text.typeBar}
          </p>
        </div>
      )}
      {open && <FoundCount count={options.length} />}
      {open && (
        <span role="status" className="sr-only">
          {text.typeBar}
        </span>
      )}
    </>
  )
}
