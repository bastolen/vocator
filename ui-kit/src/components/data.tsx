import {
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CaretUpIcon,
  CheckIcon,
  CopyIcon,
} from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button, IconButton } from './actions.tsx'
import { cx, Glyph, IconTile, type Icon } from './base.tsx'
import { Checkbox } from './fields.tsx'
import { Avatar } from './labels.tsx'
import { useLanguage, useText } from './language.tsx'

export interface Column<T> {
  /** Unique, and what `sort` refers to. */
  id: string
  title: string
  /** Only reads the title aloud, for a column with nothing but buttons. */
  hideTitle?: boolean
  cell: (row: T) => ReactNode
  /** Numbers go right, so they line up. */
  align?: 'right'
  sortable?: boolean
  /** Part of the width, such as `36%`. */
  width?: string
  /** Leaves this column out on a phone. */
  hideOnPhone?: boolean
}

export interface TableProps<T> {
  /** Says what is in the table, for screen readers. */
  label: string
  columns: Column<T>[]
  rows: T[]
  rowId: (row: T) => string
  /** A short name for a row, such as the contact's name. */
  rowLabel?: (row: T) => string
  /** The ids of the selected rows. Leave it out for a table without selection. */
  selected?: string[]
  onSelect?: (ids: string[]) => void
  sort?: { id: string; down: boolean }
  onSort?: (sort: { id: string; down: boolean }) => void
  /** Shown instead of rows, usually an `Empty`. */
  empty?: ReactNode
  /** Higher rows, for people with their picture. */
  roomy?: boolean
}

/** People and things in rows. The first column says which row it is. */
export function Table<T>({
  label,
  columns,
  rows,
  rowId,
  rowLabel = rowId,
  selected,
  onSelect,
  sort,
  onSort,
  empty,
  roomy,
}: TableProps<T>) {
  const text = useText()
  const frame = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    if (!frame.current) return
    const watcher = new ResizeObserver(([entry]) =>
      setScrolls(entry!.target.scrollWidth > entry!.target.clientWidth),
    )
    watcher.observe(frame.current)
    return () => watcher.disconnect()
  }, [])

  if (rows.length === 0 && empty) return empty
  const all = selected?.length === rows.length && rows.length > 0
  return (
    <div
      ref={frame}
      // Only then a stop for the keyboard, so the arrow keys can scroll it.
      {...(scrolls && { role: 'region', 'aria-label': label, tabIndex: 0 })}
      className="relative overflow-x-auto rounded-card shadow-[0_0_0_1px_var(--color-line)]"
    >
      <table aria-label={label} className="w-full border-collapse text-start">
        <thead>
          <tr className="h-[38px] bg-surface-tint text-small whitespace-nowrap text-text-muted">
            {onSelect && (
              <th className="w-12 ps-4">
                <Checkbox
                  hideLabel
                  label={text.selectAll}
                  checked={all}
                  onChange={() => onSelect(all ? [] : rows.map(rowId))}
                />
              </th>
            )}
            {columns.map((column) => {
              const sorted = sort?.id === column.id
              return (
                <th
                  key={column.id}
                  scope="col"
                  style={{ width: column.width }}
                  aria-sort={sorted ? (sort.down ? 'descending' : 'ascending') : undefined}
                  className={cx(
                    'px-3 font-medium first:ps-6 last:pe-6',
                    column.align === 'right' && 'text-end',
                    column.hideOnPhone && 'max-sm:hidden',
                  )}
                >
                  {column.sortable && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort({ id: column.id, down: sorted ? !sort.down : false })}
                      className={cx(
                        'inline-flex items-center gap-1 rounded-tag py-1 hover:text-text',
                        sorted && 'font-semibold text-text',
                      )}
                    >
                      {column.title}
                      <Glyph
                        icon={sorted && sort.down ? CaretDownIcon : CaretUpIcon}
                        size={12}
                        className={sorted ? '' : 'opacity-0'}
                      />
                    </button>
                  ) : (
                    <span className={cx(column.hideTitle && 'sr-only')}>{column.title}</span>
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = rowId(row)
            const on = selected?.includes(id)
            return (
              <tr
                key={id}
                className={cx(
                  roomy ? 'h-[70px]' : 'h-[58px]',
                  'border-t border-line',
                  on && 'bg-selected',
                )}
              >
                {onSelect && (
                  <td className="ps-4">
                    <Checkbox
                      hideLabel
                      label={text.select(rowLabel(row))}
                      checked={on}
                      onChange={() =>
                        onSelect(
                          on
                            ? selected!.filter((other) => other !== id)
                            : [...(selected ?? []), id],
                        )
                      }
                    />
                  </td>
                )}
                {columns.map((column, index) => {
                  const look = cx(
                    'px-3 py-2 first:ps-6 last:pe-6',
                    column.align === 'right' && 'text-end',
                    column.hideOnPhone && 'max-sm:hidden',
                  )
                  return index === 0 ? (
                    <th key={column.id} scope="row" className={cx(look, 'font-normal')}>
                      {column.cell(row)}
                    </th>
                  ) : (
                    <td key={column.id} className={look}>
                      {column.cell(row)}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Goes through a long list. */
export function Pages({
  page,
  pageSize,
  total,
  onPage,
}: {
  /** Counted from 1. */ page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
}) {
  const text = useText()
  const { number } = useLanguage()
  const last = Math.max(1, Math.ceil(total / pageSize))
  const from = Math.min(total, (page - 1) * pageSize + 1)
  return (
    <nav aria-label={text.pages} className="flex items-center justify-end gap-1">
      <span role="status" className="me-2 text-text-muted">
        {text.range(number(from), number(Math.min(total, page * pageSize)), number(total))}
      </span>
      <IconButton
        outlined
        mirror
        icon={CaretLeftIcon}
        label={text.pageBefore}
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      />
      <IconButton
        outlined
        mirror
        icon={CaretRightIcon}
        label={text.nextPage}
        disabled={page >= last}
        onClick={() => onPage(page + 1)}
      />
    </nav>
  )
}

/** What we know about one thing: a name and a value per line. */
export function Details({ items }: { items: { name: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line">
      {items.map((item) => (
        <div
          key={item.name}
          className="grid grid-cols-[minmax(110px,1fr)_2fr] items-center gap-3 py-2.5"
        >
          <dt className="text-text-muted">{item.name}</dt>
          <dd className="min-w-0 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export interface TimelineEvent {
  id: string
  title: ReactNode
  detail?: ReactNode
  /** Such as "09:42". */
  time: string
  icon?: Icon
  /** Who did it. Shows their letters instead of an icon. */
  person?: string
  /** Next to the time, such as an `IconButton` with a menu. */
  actions?: ReactNode
}

/** What happened, newest first, under a heading per day. */
export function Timeline({
  days,
  heading: Heading = 'h3',
}: {
  days: { title: string; events: TimelineEvent[] }[]
  /** `h2` right under the title of a screen, so no level is left out. */
  heading?: 'h2' | 'h3'
}) {
  return (
    <div className="flex flex-col gap-6">
      {days.map((day) => (
        <section key={day.title}>
          <Heading className="mb-1 font-semibold text-text-muted">{day.title}</Heading>
          <ol>
            {day.events.map((event) => (
              <li key={event.id} className="flex items-start gap-3.5 py-2.5">
                {event.person ? (
                  <Avatar name={event.person} size={38} />
                ) : (
                  event.icon && <IconTile icon={event.icon} />
                )}
                <div className="min-w-0 grow">
                  <p className="font-semibold break-words">{event.title}</p>
                  {event.detail && (
                    <div className="text-small break-words text-text-muted">{event.detail}</div>
                  )}
                </div>
                {/* As high as the first line, and before the time, so all times stay in one line. */}
                {event.actions && <div className="-my-2 -me-2 shrink-0">{event.actions}</div>}
                <time className="shrink-0 text-small text-text-muted">{event.time}</time>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}

/** One number that matters, with the word that says what it is. */
export function Figure({
  value,
  label,
  detail,
  to,
}: {
  value: string
  label: string
  detail?: ReactNode
  to?: string
}) {
  const inside = (
    <>
      <span className="block font-display text-[34px] leading-[38px] font-bold tracking-[-0.012em] rtl:tracking-normal text-text">
        {value}
      </span>
      <span className="block text-[15px] text-text-muted">{label}</span>
      {detail && <span className="mt-1.5 block">{detail}</span>}
    </>
  )
  return to ? (
    <Link to={to} className="block rounded-control no-underline">
      {inside}
    </Link>
  ) : (
    <div>{inside}</div>
  )
}

/** Something to copy exactly: a snippet, a key or an address. */
export function Code({ children, label }: { children: string; label?: string }) {
  const text = useText()
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(children)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className="flex items-start gap-3 rounded-card bg-surface-tint py-2 pe-2 ps-4">
      <pre
        dir="ltr"
        className="min-w-0 grow overflow-x-auto py-2.5 font-mono text-small break-words whitespace-pre-wrap"
      >
        <code>{children}</code>
      </pre>
      <Button kind="quiet" icon={copied ? CheckIcon : CopyIcon} onClick={copy} type="button">
        <span aria-live="polite">{copied ? text.copied : (label ?? text.copy)}</span>
      </Button>
    </div>
  )
}
