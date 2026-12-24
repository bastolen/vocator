import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { flushSync } from 'react-dom'
import type { FieldGroup } from '../../../server/src/contact-field-groups.ts'
import { moveField, moveGroup, stepField, stepGroup } from '../fields/layout.ts'

/** What someone moves: a field by its name, or a group by its id. */
export type Moved = { field: string; group?: undefined } | { group: string; field?: undefined }

interface Drag {
  what: Moved
  label: string
  pointer: number
  x: number
  y: number
  moving: boolean
}

interface Shown {
  what: Moved
  label: string
  x: number
  y: number
  /** Where it lands, and the line that shows that. */
  next?: FieldGroup[]
  line?: { left: number; top: number; width: number }
}

const boxes = (within: ParentNode, what: 'group' | 'field') =>
  [...within.querySelectorAll<HTMLElement>(`[data-${what}]`)].map((element) => ({
    element,
    id: element.dataset[what]!,
    box: element.getBoundingClientRect(),
  }))

/** How many of these are above the pointer. */
const countAbove = (all: { box: DOMRect }[], y: number) =>
  all.filter(({ box }) => box.top + box.height / 2 < y).length

function look(list: HTMLElement, groups: FieldGroup[], what: Moved, y: number) {
  const all = boxes(list, 'group')
  if (what.group !== undefined) {
    const others = all.filter(({ id }) => id !== what.group)
    const index = countAbove(others, y)
    const { left, width } = list.getBoundingClientRect()
    const next = others[index]?.box.top
    const top = next === undefined ? others.at(-1)!.box.bottom + 12 : next - 12
    return { next: moveGroup(groups, what.group, index), line: { left, width, top } }
  }
  // Between two groups is the end of the one above.
  const over = all.findLast(({ box }) => box.top <= y) ?? all[0]!
  const others = boxes(over.element, 'field').filter(({ id }) => id !== what.field)
  const index = countAbove(others, y)
  const { left, width } = over.box
  const inside = over.element.querySelector('[data-inside]')!.getBoundingClientRect()
  const top = others[index]?.box.top ?? others.at(-1)?.box.bottom ?? inside.top + 4
  return {
    next: moveField(groups, what.field, over.id, index),
    line: { left: left + 16, width: width - 32, top },
  }
}

/**
 * Moves fields and groups by their handle: with a mouse, a pen or a finger, and with the keyboard.
 * There Enter picks something up, the arrow keys move it, Enter puts it down, and Escape puts it back.
 */
export function useLayoutDrag({
  groups,
  onPreview,
  onSave,
  onPicked,
}: {
  groups: FieldGroup[]
  /** Shows another order that is not saved yet, and without one what is saved. */
  onPreview: (groups?: FieldGroup[]) => void
  onSave: (groups: FieldGroup[], what: Moved) => void
  /** For who cannot see it: what someone picked up, moved or put back. */
  onPicked: (state: 'picked' | 'moved' | 'back', what: Moved, groups: FieldGroup[]) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag>(undefined)
  const [shown, setShown] = useState<Shown>()
  const [picked, setPicked] = useState<Moved>()
  const now = useRef({ groups, onSave })
  now.current = { groups, onSave }

  useEffect(() => {
    let y = 0
    let frame = 0
    const update = () => {
      const { what, label } = drag.current!
      const found = look(list.current!, now.current.groups, what, y)
      setShown((before) => ({ x: 0, ...before, what, label, y, ...found }))
    }
    /** Scrolls while someone holds something near the top or the bottom. */
    function scroll() {
      if (!drag.current?.moving) return
      const by = y > innerHeight - 70 ? 10 : y < 90 ? -10 : 0
      if (by) {
        scrollBy(0, by)
        update()
      }
      frame = requestAnimationFrame(scroll)
    }
    function move(event: PointerEvent) {
      const held = drag.current
      if (!held || event.pointerId !== held.pointer) return
      y = event.clientY
      if (!held.moving) {
        if (Math.hypot(event.clientX - held.x, y - held.y) < 6) return
        held.moving = true
        getSelection()?.removeAllRanges()
        frame = requestAnimationFrame(scroll)
      }
      event.preventDefault()
      update()
      setShown((before) => before && { ...before, x: event.clientX })
    }
    function stop(event?: PointerEvent) {
      const held = drag.current
      if (!held || (event && event.pointerId !== held.pointer)) return
      cancelAnimationFrame(frame)
      drag.current = undefined
      setShown(undefined)
      if (!held.moving || event?.type !== 'pointerup') return
      const { groups, onSave } = now.current
      onSave(look(list.current!, groups, held.what, event.clientY).next, held.what)
    }
    const escape = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && stop()
    addEventListener('pointermove', move)
    addEventListener('pointerup', stop)
    addEventListener('pointercancel', stop)
    addEventListener('keydown', escape)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', stop)
      removeEventListener('pointercancel', stop)
      removeEventListener('keydown', escape)
    }
  }, [])

  const keyOf = (what: Moved) => what.field ?? what.group
  const isPicked = (what: Moved) => picked !== undefined && keyOf(picked) === keyOf(what)

  function focusOn(what: Moved) {
    const handle = list.current?.querySelector<HTMLElement>(
      `[data-handle="${CSS.escape(keyOf(what))}"]`,
    )
    if (handle !== document.activeElement) handle?.focus()
  }

  // In another group it is another element, which does not have the focus yet.
  useEffect(() => {
    if (!picked) return
    focusOn(picked)
  }, [groups, picked])

  function putBack(what: Moved) {
    setPicked(undefined)
    onPreview()
    onPicked('back', what, groups)
  }

  useEffect(() => {
    if (!picked) return
    const elsewhere = () => putBack(picked)
    addEventListener('pointerdown', elsewhere)
    return () => removeEventListener('pointerdown', elsewhere)
  })

  const handle = (what: Moved, label: string) => ({
    'data-handle': keyOf(what),
    'aria-pressed': isPicked(what),
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.button || drag.current || picked) return
      const { pointerId: pointer, clientX: x, clientY: y } = event
      drag.current = { what, label, pointer, x, y, moving: false }
    },
    onClick: (event: MouseEvent) => {
      // Only Enter, the space bar and a screen reader. A mouse drags.
      if (event.detail) return
      if (!isPicked(what)) {
        setPicked(what)
        onPicked('picked', what, groups)
        return
      }
      setPicked(undefined)
      onSave(groups, what)
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!isPicked(what)) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        // It may be another element again, in the group where it was.
        flushSync(() => putBack(what))
        return focusOn(what)
      }
      const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : undefined
      if (!step) return
      event.preventDefault()
      const next =
        what.field !== undefined
          ? stepField(groups, what.field, step)
          : stepGroup(groups, what.group, step)
      if (next === groups) return
      onPreview(next)
      onPicked('moved', what, next)
    },
    // Not when React moves the element to its new place.
    onBlur: (event: { relatedTarget: EventTarget | null }) =>
      isPicked(what) && event.relatedTarget && putBack(what),
  })

  return { list, shown, handle, isPicked }
}
