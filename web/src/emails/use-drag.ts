import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Block } from '../../../server/src/email-content.ts'

/** Moving a block with a mouse, a pen or a finger. The keyboard has its own way, see editor.tsx. */

/** A block that is in the email, or a kind of block to add. */
export type Dragged = { id: string } | { type: Block['type'] }

interface Drop {
  /** The index of the block that comes after it. */
  to: number
  /** The line that shows where it lands, in the window. */
  line: { left: number; top: number; width: number; height: number }
}

interface Drag {
  what: Dragged
  label: string
  pointer: number
  /** Where it started. */
  x: number
  y: number
  moving: boolean
}

const blocksIn = (list: Element) => [...list.querySelectorAll(':scope > li > [data-block]')]

/** What is under the pointer. */
function look(canvas: HTMLElement, blocks: Block[], x: number, y: number): Drop | undefined {
  const end = document.elementFromPoint(x, y)?.closest('[data-end]')?.getBoundingClientRect()
  if (end) {
    // Over the dashed line that is there.
    const { left, top, width, height } = end
    const line = { left, top: top + height / 2 - 2, width, height: 4 }
    return { to: blocks.length, line }
  }
  const around = canvas.getBoundingClientRect()
  if (x < around.left - 40 || x > around.right + 40) return
  const boxes = blocksIn(canvas).map((element) => element.getBoundingClientRect())
  const before = boxes.findIndex(({ top, height }) => y < top + height / 2)
  const to = before < 0 ? boxes.length : before
  const { left, width, top } = around
  const place = boxes[to]?.top ?? boxes.at(-1)?.bottom ?? top + 4
  return { to, line: { left, top: place - 2, width, height: 4 } }
}

export function useDrag({
  canvas,
  scroller,
  blocks,
  onDrop,
}: {
  canvas: { current: HTMLElement | null }
  /** What is around the canvas. It scrolls, unless the whole page does. */
  scroller: { current: HTMLElement | null }
  blocks: Block[]
  onDrop: (what: Dragged, to: number) => void
}) {
  const drag = useRef<Drag>(undefined)
  const [shown, setShown] = useState<{ drag: Drag; x: number; y: number; drop?: Drop }>()
  const now = useRef({ blocks, onDrop })
  now.current = { blocks, onDrop }

  useEffect(() => {
    const at = { x: 0, y: 0 }
    let frame = 0

    function update() {
      const { x, y } = at
      const drop = look(canvas.current!, now.current.blocks, x, y)
      setShown({ drag: drag.current!, x, y, drop })
    }
    /** Scrolls while someone holds a block near the top or the bottom. */
    function scroll() {
      if (!drag.current?.moving) return
      const own = scroller.current!
      const scrolls = getComputedStyle(own).overflowY === 'auto'
      const { left, right, top, bottom } = own.getBoundingClientRect()
      const [first, last] = scrolls ? [top + 40, bottom - 40] : [90, innerHeight - 70]
      // Next to the email is where someone takes a new block.
      const isOver = !scrolls || (at.x > left - 40 && at.x < right + 40)
      const by = !isOver ? 0 : at.y > last ? 10 : at.y < first ? -10 : 0
      if (by) {
        ;(scrolls ? own : window).scrollBy(0, by)
        update()
      }
      frame = requestAnimationFrame(scroll)
    }
    function move(event: PointerEvent) {
      const now = drag.current
      if (!now || event.pointerId !== now.pointer) return
      Object.assign(at, { x: event.clientX, y: event.clientY })
      if (!now.moving) {
        if (Math.hypot(at.x - now.x, at.y - now.y) < 6) return
        now.moving = true
        getSelection()?.removeAllRanges()
        frame = requestAnimationFrame(scroll)
      }
      event.preventDefault()
      update()
    }
    function stop(event?: PointerEvent) {
      const last = drag.current
      if (!last || (event && event.pointerId !== last.pointer)) return
      cancelAnimationFrame(frame)
      drag.current = undefined
      setShown(undefined)
      if (!last.moving) return
      // The browser makes a click of it, but nobody clicked.
      const ignore = (click: MouseEvent) => {
        click.stopPropagation()
        click.preventDefault()
      }
      addEventListener('click', ignore, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', ignore, { capture: true }))
      if (event?.type !== 'pointerup') return
      const drop = look(canvas.current!, now.current.blocks, event.clientX, event.clientY)
      if (drop) now.current.onDrop(last.what, drop.to)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current?.moving) return
      event.stopPropagation()
      stop()
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', stop)
    addEventListener('pointercancel', stop)
    addEventListener('keydown', escape, true)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', stop)
      removeEventListener('pointercancel', stop)
      removeEventListener('keydown', escape, true)
    }
  }, [canvas, scroller])

  const grab = (event: ReactPointerEvent, what: Dragged, label: string) => {
    if (event.button) return
    event.stopPropagation()
    const { pointerId: pointer, clientX: x, clientY: y } = event
    drag.current = { what, label, pointer, x, y, moving: false }
    // A finger stays with the handle, so the page does not scroll with it.
    if (event.pointerType !== 'mouse') event.currentTarget.releasePointerCapture?.(pointer)
  }
  return { grab, shown }
}
