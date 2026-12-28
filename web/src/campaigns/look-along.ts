import type { Drop, look } from '../emails/use-drag.ts'

/** Where a step lands on the canvas: between two steps, or after the last one. */
export const lookAlong: typeof look = (canvas, _steps, _drag, x, y): Drop | undefined => {
  const over = document.elementFromPoint(x, y)
  // What lies over the canvas is no place for a step.
  if (!over || !canvas.contains(over)) return
  const rtl = getComputedStyle(canvas).direction === 'rtl'
  const boxes = [...canvas.querySelectorAll('[data-step]')].map((step) =>
    step.getBoundingClientRect(),
  )
  // The start is always the first one.
  const steps = boxes.slice(1)
  const before = steps.findIndex(({ left, width }) =>
    rtl ? x > left + width / 2 : x < left + width / 2,
  )
  const index = before < 0 ? steps.length : before
  const last = boxes[index]!
  const next = steps[index]
  const middle = next
    ? rtl
      ? (last.left + next.right) / 2
      : (last.right + next.left) / 2
    : rtl
      ? last.left - 20
      : last.right + 20
  const height = 100
  const top = last.top + last.height / 2 - height / 2
  return { to: { index }, line: { left: middle - 2, top, width: 4, height } }
}
