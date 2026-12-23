import { CaretRightIcon, CheckIcon } from '@phosphor-icons/react'
import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import { cx, Glyph, type Icon } from './base.tsx'
import { Count } from './labels.tsx'
import { readsRightToLeft, useText } from './language.tsx'

export interface TabsProps<T extends string> {
  label: string
  tabs: { id: T; title: string; count?: number }[]
  value: T
  onChange: (id: T) => void
  /** What belongs to the chosen tab. */
  children?: ReactNode
}

/** Parts of the same thing. For other screens, use `SideMenu`. */
export function Tabs<T extends string>({ label, tabs, value, onChange, children }: TabsProps<T>) {
  const id = useId()

  function pressed(event: KeyboardEvent<HTMLElement>) {
    const forward = readsRightToLeft(event.currentTarget) ? -1 : 1
    const now = tabs.findIndex((tab) => tab.id === value)
    const next = {
      ArrowRight: (now + forward) % tabs.length,
      ArrowLeft: (now - forward) % tabs.length,
      Home: 0,
      End: -1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const tab = tabs.at(next)!
    onChange(tab.id)
    document.getElementById(`${id}-${tab.id}`)?.focus()
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={pressed}
        className="flex gap-6 overflow-x-auto border-b border-line"
      >
        {tabs.map((tab) => {
          const on = tab.id === value
          return (
            <button
              key={tab.id}
              id={`${id}-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={on && children ? `${id}-panel` : undefined}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(tab.id)}
              className={cx(
                'flex min-h-10 items-center gap-2 px-0.5 font-semibold whitespace-nowrap outline-offset-[-2px] max-sm:min-h-11',
                on
                  ? 'shadow-[inset_0_-2px_0_var(--color-link)]'
                  : 'text-text-muted hover:text-text',
              )}
            >
              {tab.title}
              {tab.count !== undefined && <Count on={on}>{tab.count}</Count>}
            </button>
          )
        })}
      </div>
      {children && (
        <div
          id={`${id}-panel`}
          role="tabpanel"
          tabIndex={0}
          aria-labelledby={`${id}-${value}`}
          className="mt-3 rounded-control pt-2"
        >
          {children}
        </div>
      )}
    </div>
  )
}

export interface SideMenuProps {
  label: string
  groups: { title?: string; items: { to: string; title: string; icon?: Icon }[] }[]
}

/** The list of screens inside one part of Vocator, such as Settings. */
export function SideMenu({ label, groups }: SideMenuProps) {
  return (
    <nav
      aria-label={label}
      className="flex w-62 shrink-0 flex-col gap-4 bg-surface-tint p-4 max-sm:w-full"
    >
      {groups.map((group, index) => (
        <div key={group.title ?? index}>
          {group.title && (
            <p className="px-3 py-1.5 text-small font-medium text-text-muted">{group.title}</p>
          )}
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className="flex min-h-10 items-center gap-3 rounded-control px-3 font-medium text-text no-underline hover:bg-surface-strong aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:shadow-[0_0_0_1px_var(--color-line)] max-sm:min-h-11"
            >
              {item.icon && <Glyph icon={item.icon} className="text-text-muted" />}
              {item.title}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

export interface TopMenuProps {
  /** The Vocator mark. */
  logo: ReactNode
  items: { to: string; title: string }[]
  /** Items that plugins added. They come after a line. */
  pluginItems?: { to: string; title: string }[]
  /** Search, settings and the account menu, on the right. */
  children?: ReactNode
}

/** The first thing the Tab key reaches: a way past the menu. `to` is the id of the content. */
export function SkipLink({ to }: { to: string }) {
  const text = useText()
  return (
    <a
      href={`#${to}`}
      onClick={(event) => {
        event.preventDefault()
        document.getElementById(to)?.focus()
      }}
      className="fixed top-3 start-3 z-50 -translate-y-24 rounded-control bg-action px-4 py-2.5 font-semibold text-on-action no-underline focus:translate-y-0"
    >
      {text.skip}
    </a>
  )
}

/** The bar at the top of Vocator. Vocator shows it itself, plugins add an item to it. */
export function TopMenu({ logo, items, pluginItems = [], children }: TopMenuProps) {
  const text = useText()
  const link = (item: { to: string; title: string }) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.to === '/'}
      className="flex h-9 items-center rounded-control px-[13px] text-[14.5px] font-medium whitespace-nowrap text-petal no-underline -outline-offset-2 hover:text-white aria-[current=page]:bg-surface-strong aria-[current=page]:text-white aria-[current=page]:shadow-[inset_0_-2px_0_var(--color-petal)]"
    >
      {item.title}
    </NavLink>
  )
  return (
    <header data-surface="wine" className="flex h-16 items-center gap-6 px-6 max-sm:px-4">
      {logo}
      <nav
        aria-label={text.mainMenu}
        className="flex min-w-0 grow items-center gap-0.5 overflow-x-auto py-1"
      >
        {items.map(link)}
        {pluginItems.length > 0 && <span className="mx-2.5 h-5 w-px shrink-0 bg-line" />}
        {pluginItems.map(link)}
      </nav>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </header>
  )
}

/** Where you are in something with a few steps, such as an import. */
export function Steps({
  label,
  steps,
  current,
}: {
  label: string
  steps: string[]
  /** Counted from 0. */ current: number
}) {
  const text = useText()
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === current ? 'step' : undefined}
          className={cx(
            'flex items-center gap-2.5',
            index > current && 'text-text-muted',
            index === current && 'font-semibold',
          )}
        >
          <span
            className={cx(
              'grid size-6 place-items-center rounded-tag text-small font-semibold',
              index < current
                ? 'bg-surface-strong text-link'
                : index === current
                  ? 'bg-action text-on-action'
                  : 'shadow-[inset_0_0_0_1px_var(--color-edge)]',
            )}
          >
            {index < current ? <Glyph icon={CheckIcon} size={13} /> : index + 1}
          </span>
          {step}
          {index < current && <span className="sr-only">, {text.done}</span>}
          {index < steps.length - 1 && (
            <span aria-hidden className="ms-1 h-px w-8 bg-edge max-sm:hidden" />
          )}
        </li>
      ))}
    </ol>
  )
}

/** Hides what few people need, behind a line you can press. */
export function More({
  title,
  children,
  open,
}: {
  title: string
  children: ReactNode
  open?: boolean
}) {
  return (
    <details open={open} className="group/more border-y border-line">
      <summary className="flex min-h-12 list-none items-center gap-2.5 font-semibold [&::-webkit-details-marker]:hidden">
        <Glyph
          mirror
          icon={CaretRightIcon}
          size={14}
          className="text-link transition-transform group-open/more:rotate-90 rtl:group-open/more:-rotate-90"
        />
        {title}
      </summary>
      <div className="pb-5 ps-6">{children}</div>
    </details>
  )
}
