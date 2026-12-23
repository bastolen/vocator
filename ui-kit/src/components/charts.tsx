import type { ReactNode } from 'react'
import { cx } from './base.tsx'
import { useLanguage, useText } from './language.tsx'

export interface BarsProps {
  /** Says what the chart shows, in one sentence. Read aloud instead of the picture. */
  label: string
  bars: { label: string; value: number }[]
  /** A dotted line, such as what you may send that day. One value per bar. */
  limit?: number[]
  /** The bar to look at. The last one when left out. */
  highlight?: number
  height?: number
}

/** A number per day or per hour. */
export function Bars({ label, bars, limit, highlight = bars.length - 1, height = 180 }: BarsProps) {
  const text = useText()
  const { number } = useLanguage()
  const top = Math.max(1, ...bars.map((bar) => bar.value), ...(limit ?? []))
  const step = 100 / bars.length
  const y = (value: number) => height - (value / top) * (height - 4)
  return (
    <figure aria-label={label} className="m-0">
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        role="presentation"
        className="block overflow-visible rtl:-scale-x-100"
      >
        {bars.map((bar, index) => (
          <rect
            key={index}
            x={index * step + step * 0.18}
            width={step * 0.64}
            y={y(bar.value)}
            height={height - y(bar.value)}
            className={index === highlight ? 'fill-link' : 'fill-bar'}
          >
            <title>{`${bar.label}: ${number(bar.value)}`}</title>
          </rect>
        ))}
        {limit && (
          <path
            d={limit
              .map(
                (value, index) =>
                  `${index ? 'L' : 'M'}${index * step} ${y(value)}H${(index + 1) * step}`,
              )
              .join('')}
            fill="none"
            className="stroke-text-muted"
            strokeWidth="2"
            strokeDasharray="2 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <figcaption className="flex justify-between border-t border-line pt-1.5 text-small text-text-muted">
        <span>{bars[0]?.label}</span>
        <span>{bars.at(-1)?.label}</span>
      </figcaption>
      <details className="mt-1 text-small">
        <summary className="w-max rounded-tag py-1 text-link">{text.showNumbers}</summary>
        <table className="mt-1 w-full max-w-xs text-start">
          <tbody>
            {bars.map((bar, index) => (
              <tr key={index} className="border-t border-line">
                <th scope="row" className="py-1 font-normal">
                  {bar.label}
                </th>
                <td className="py-1 text-end font-semibold">{number(bar.value)}</td>
                {limit && (
                  <td className="py-1 text-end text-text-muted">
                    {text.outOfLimit(number(limit[index] ?? 0))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/** Compares a few things. The longest bar is the largest number. */
export function Ranking({
  label,
  items,
}: {
  label: string
  items: { label: string; value: number; highlight?: boolean }[]
}) {
  const { number } = useLanguage()
  const top = Math.max(1, ...items.map((item) => item.value))
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={item.label}
          className="grid grid-cols-[minmax(0,1fr)_1.4fr_auto] items-center gap-4"
        >
          <span className="truncate">{item.label}</span>
          <span className="h-2 rounded-[2px] bg-surface-strong">
            <span
              className={cx(
                'block h-full min-w-0.5 rounded-[2px]',
                item.highlight ? 'bg-link' : 'bg-bar',
              )}
              style={{ width: `${(100 * item.value) / top}%` }}
            />
          </span>
          <b className="min-w-10 text-end font-semibold">{number(item.value)}</b>
        </li>
      ))}
    </ul>
  )
}

/** One dot per person, or per group of people. Only for people. */
export function PeopleDots({
  label,
  filled,
  open = 0,
  called,
  perRow = 20,
  size = 11,
}: {
  label: string
  /** People we know, or who did it. */ filled: number
  /** The others. */ open?: number
  /** The one dot to look at, counted from 0. */ called?: number
  perRow?: number
  size?: number
}) {
  const total = filled + open
  const pitch = size * 1.55
  const columns = Math.min(perRow, total)
  return (
    <svg
      role="img"
      aria-label={label}
      width={columns * pitch}
      height={Math.ceil(total / perRow) * pitch}
      className="block max-w-full rtl:-scale-x-100"
    >
      {Array.from({ length: total }, (_, index) => {
        const isCalled = index === called
        return (
          <circle
            key={index}
            cx={(index % perRow) * pitch + pitch / 2}
            cy={Math.floor(index / perRow) * pitch + pitch / 2}
            r={isCalled ? size * 0.7 : index < filled ? size / 2 : size / 2 - 0.75}
            strokeWidth="1.5"
            className={
              isCalled
                ? 'fill-call'
                : index < filled
                  ? 'fill-link'
                  : 'fill-none stroke-[light-dark(#a93a6c,#c2527f)]'
            }
          />
        )
      })}
    </svg>
  )
}

export interface FlowStep {
  /** How many people came here. */
  people: number
  next?: FlowStep[]
}

/** The shape of a campaign: the thicker the line, the more people. A draft is a thin line with open squares. */
export function Flow({
  label,
  start,
  draft,
  height = 90,
}: {
  label: string
  start: FlowStep
  draft?: boolean
  height?: number
}) {
  const width = 600
  const gap = 12
  const depth = (step: FlowStep): number => 1 + Math.max(0, ...(step.next ?? []).map(depth))
  const ends = (step: FlowStep): number =>
    step.next?.length ? step.next.reduce((sum, next) => sum + ends(next), 0) : 1
  const across = (width - (draft ? 14 : 5)) / Math.max(1, depth(start) - 1)
  const scale = (height - gap * (ends(start) - 1)) / Math.max(1, start.people)
  const thickness = (step: FlowStep) => (draft ? 2 : Math.max(1.5, step.people * scale))
  const room = (step: FlowStep): number =>
    Math.max(
      draft ? 12 : thickness(step),
      (step.next ?? []).reduce((sum, next) => sum + room(next), 0) +
        gap * Math.max(0, (step.next?.length ?? 0) - 1),
    )

  const lines: ReactNode[] = []
  const marks: ReactNode[] = []
  function draw(step: FlowStep, x: number, top: number) {
    const middle = top + room(step) / 2
    const own = thickness(step)
    marks.push(
      draft ? (
        <rect
          key={marks.length}
          x={x + 1}
          y={middle - 6}
          width="12"
          height="12"
          rx="3"
          className="fill-surface stroke-link"
          strokeWidth="2"
        />
      ) : (
        <rect
          key={marks.length}
          x={x}
          y={middle - own / 2}
          width="5"
          height={own}
          rx="1.5"
          className="fill-[light-dark(#8e1b4f,#f8cfc6)]"
        />
      ),
    )
    const next = step.next ?? []
    let from = middle - next.reduce((sum, child) => sum + thickness(child), 0) / 2
    let childTop =
      middle -
      (next.reduce((sum, child) => sum + room(child), 0) + gap * Math.max(0, next.length - 1)) / 2
    for (const child of next) {
      const size = thickness(child)
      const y1 = from + size / 2
      const y2 = childTop + room(child) / 2
      const x1 = x + (draft ? 7 : 5)
      const x2 = x + across + (draft ? 7 : 0)
      const half = (x1 + x2) / 2
      lines.push(
        <path
          key={lines.length}
          d={`M${x1} ${y1}C${half} ${y1} ${half} ${y2} ${x2} ${y2}`}
          fill="none"
          strokeWidth={size}
          className={draft ? 'stroke-control-border' : 'stroke-[light-dark(#c07898,#b8487b)]'}
        />,
      )
      draw(child, x + across, childTop)
      from += size
      childTop += room(child) + gap
    }
  }
  draw(start, 0, (height - room(start)) / 2)

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} ${height}`}
      className="block h-auto w-full rtl:-scale-x-100"
    >
      {lines}
      {marks}
    </svg>
  )
}
