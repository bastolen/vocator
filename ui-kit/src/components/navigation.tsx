import { CaretDownIcon, CaretRightIcon, CheckIcon, ListIcon } from '@phosphor-icons/react'
import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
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

export interface SideMenuItem {
  to: string
  title: string
  icon?: Icon
  /** Instead of an icon, such as an `Avatar` of 22 pixels. */
  before?: ReactNode
  /** Stays marked on the screens below this one. */
  withBelow?: boolean
}

export interface SideMenuProps {
  label: string
  groups: { title?: string; items: SideMenuItem[] }[]
}

/** The list of screens inside one part of Vocator, such as Settings. */
export function SideMenu({ label, groups }: SideMenuProps) {
  return (
    <nav
      aria-label={label}
      className="flex w-62 shrink-0 flex-col gap-3 bg-surface-tint px-4 py-[18px] max-sm:w-full"
    >
      {groups.map((group, index) => (
        <div key={group.title ?? index}>
          {group.title && (
            <p className="px-3 pt-1 pb-1.5 text-small font-semibold text-text-muted">
              {group.title}
            </p>
          )}
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={!item.withBelow}
              className="group/item flex min-h-10 items-center gap-3 rounded-lg px-3 font-medium text-text no-underline hover:bg-surface-strong aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:shadow-[0_0_0_1px_var(--color-line)] max-sm:min-h-11"
            >
              {item.before && <span className="-mx-0.5 flex">{item.before}</span>}
              {item.icon && (
                <Glyph
                  icon={item.icon}
                  className="text-text-muted group-aria-[current=page]/item:text-link"
                />
              )}
              <bdi>{item.title}</bdi>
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
        {items.length > 0 && pluginItems.length > 0 && (
          <span className="mx-2.5 h-5 w-px shrink-0 bg-line" />
        )}
        {pluginItems.map(link)}
      </nav>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </header>
  )
}

export interface TabBarProps {
  /** The screens people use most. With the menu, there is room for five. */
  items?: { to: string; title: string; icon: Icon; on?: boolean }[]
  /** The button at the end, which opens a `Dialog` with everything else. */
  menu: { open: boolean; onOpen: () => void }
}

/** The menu at the bottom of a phone, instead of the `TopMenu`. Vocator shows it itself. */
export function TabBar({ items = [], menu }: TabBarProps) {
  const text = useText()
  const place =
    'flex min-h-[62px] min-w-16 flex-col items-center justify-center gap-1 rounded-control px-1 text-xs font-medium no-underline -outline-offset-4'
  return (
    <nav
      aria-label={text.mainMenu}
      data-surface="wine"
      className="sticky bottom-0 z-20 mt-auto flex justify-around px-1.5 pb-[max(16px,env(safe-area-inset-bottom))] sm:hidden"
    >
      {items.map(({ to, title, icon, on }) => (
        <Link
          key={to}
          to={to}
          aria-current={on ? 'page' : undefined}
          className={cx(place, on ? 'text-white' : 'text-text-muted')}
        >
          <Glyph icon={icon} size={22} />
          {title}
        </Link>
      ))}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        onClick={menu.onOpen}
        className={cx(place, 'text-text')}
      >
        <Glyph icon={ListIcon} size={22} />
        {text.menu}
      </button>
    </nav>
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
  flush,
}: {
  title: string
  children: ReactNode
  open?: boolean
  /** Uses the whole width for what is inside, for a narrow panel. */
  flush?: boolean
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
      <div className={cx('pb-5', !flush && 'ps-6')}>{children}</div>
    </details>
  )
}

export interface AccordionItem {
  id: string
  title: ReactNode
  /** What is chosen or found inside, so nobody has to open it to know. */
  summary?: ReactNode
  children: ReactNode
}

/** Parts of a screen under each other, which you open one by one. More than one can be open. */
export function Accordion({
  items,
  heading: Heading = 'h3',
}: {
  items: AccordionItem[]
  /** One level below the heading above it. */
  heading?: 'h2' | 'h3' | 'h4'
}) {
  return (
    <div className="divide-y divide-line overflow-clip rounded-card shadow-[0_0_0_1px_var(--color-line)]">
      {items.map(({ id, title, summary, children }) => (
        <details key={id} className="group/part">
          <summary className="flex min-h-[62px] cursor-pointer list-none items-center gap-4 px-6 py-3 -outline-offset-2 hover:bg-surface-tint max-sm:px-4 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <Heading className="font-semibold">{title}</Heading>
              {summary && <span className="text-text-muted">{summary}</span>}
            </span>
            <Glyph
              icon={CaretDownIcon}
              size={14}
              className="text-link transition-transform group-open/part:rotate-180"
            />
          </summary>
          <div className="px-6 pt-1 pb-5 max-sm:px-4">{children}</div>
        </details>
      ))}
    </div>
  )
}
