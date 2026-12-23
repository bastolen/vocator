import { ArrowElbowDownLeftIcon, MagnifyingGlassIcon, QuestionIcon } from '@phosphor-icons/react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type ToggleEvent,
} from 'react'
import { cx, Glyph, IconTile, type Icon } from './base.tsx'
import { Avatar, Key } from './labels.tsx'
import { readsRightToLeft, useText } from './language.tsx'

/** Put these on the button that opens something. */
export interface TriggerProps {
  popoverTarget: string
  'aria-haspopup'?: 'menu' | 'dialog' | 'listbox'
}

export const floating = 'm-0 rounded-float border-0 bg-float text-text shadow-float'

/**
 * Something that opens next to a button. The browser closes it on Escape or a click outside
 * and keeps it above everything else (`popover`). This only decides where it goes.
 */
export function Floating({
  id,
  align = 'start',
  onOpen,
  onClose,
  className,
  children,
  ...props
}: {
  id: string
  align?: 'start' | 'end'
  onOpen?: (panel: HTMLElement) => void
  onClose?: () => void
  className?: string
  children: ReactNode
  role?: string
  tabIndex?: number
  'aria-label'?: string
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
}) {
  function toggled(event: ToggleEvent<HTMLElement>) {
    if (event.newState !== 'open') return onClose?.()
    const panel = event.currentTarget
    const button = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`)
    if (button) place(panel, button.getBoundingClientRect(), align)
    onOpen?.(panel)
  }
  return (
    <div
      {...props}
      id={id}
      popover="auto"
      data-surface="white"
      onToggle={toggled}
      onBlur={(event) => {
        // Leaving with Tab closes it, so it never covers what comes next.
        const panel = event.currentTarget
        if (event.relatedTarget && !panel.contains(event.relatedTarget)) panel.hidePopover()
      }}
      className={cx(floating, className)}
    >
      {children}
    </div>
  )
}

function place(panel: HTMLElement, button: DOMRect, align: 'start' | 'end') {
  const { offsetWidth: width, offsetHeight: height } = panel
  const gap = 8
  const toTheRight = (align === 'end') !== readsRightToLeft(panel)
  const left = toTheRight ? button.right - width : button.left
  const below = button.bottom + gap
  const fits = below + height <= innerHeight || button.top < height + gap
  panel.style.position = 'absolute'
  panel.style.inset = 'auto'
  panel.style.left = `${scrollX + Math.max(gap, Math.min(left, innerWidth - width - gap))}px`
  panel.style.top = `${scrollY + (fits ? below : button.top - height - gap)}px`
}

export type MenuItem =
  | {
      label: string
      icon?: Icon
      onSelect: () => void
      /** For deleting. Put it last. */
      danger?: boolean
      disabled?: boolean
    }
  | 'divider'

export interface MenuProps {
  items: MenuItem[]
  align?: 'start' | 'end'
  /** The button that opens the menu: `trigger={(open) => <Button {...open}>More</Button>}` */
  trigger: (open: TriggerProps) => ReactNode
}

export function Menu({ items, align, trigger }: MenuProps) {
  const id = useId()
  return (
    <>
      {trigger({ popoverTarget: id, 'aria-haspopup': 'menu' })}
      <Floating
        id={id}
        role="menu"
        align={align}
        className="min-w-52 p-1.5"
        onOpen={(panel) => focusItem(panel, 0)}
        onKeyDown={moveWithArrows}
      >
        {items.map((item, index) =>
          item === 'divider' ? (
            <div key={index} role="separator" className="my-1.5 h-px bg-line" />
          ) : (
            <button
              key={index}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              popoverTarget={id}
              popoverTargetAction="hide"
              onClick={item.onSelect}
              className={cx(
                'flex h-[38px] w-full items-center gap-[11px] rounded-control px-3 text-start font-medium -outline-offset-2 hover:bg-surface-strong focus:bg-surface-strong max-sm:h-11',
                item.disabled ? 'text-disabled-text' : item.danger && 'text-danger',
              )}
            >
              {item.icon && (
                <Glyph
                  icon={item.icon}
                  size={17}
                  className={item.danger ? '' : 'text-text-muted'}
                />
              )}
              {item.label}
            </button>
          ),
        )}
      </Floating>
    </>
  )
}

function menuItems(panel: HTMLElement) {
  return [...panel.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')]
}

function focusItem(panel: HTMLElement, index: number) {
  menuItems(panel).at(index)?.focus()
}

function moveWithArrows(event: KeyboardEvent<HTMLElement>) {
  // Back to the button first, so Tab goes on from there.
  if (event.key === 'Tab') return event.currentTarget.hidePopover()
  const items = menuItems(event.currentTarget)
  const now = items.indexOf(document.activeElement as HTMLElement)
  const next = { ArrowDown: (now + 1) % items.length, ArrowUp: now - 1, Home: 0, End: -1 }[
    event.key
  ]
  if (next === undefined) return
  event.preventDefault()
  items.at(next)?.focus()
}

export interface PopoverProps {
  /** Says what opens, for screen readers. */
  label: string
  align?: 'start' | 'end'
  trigger: (open: TriggerProps) => ReactNode
  children: ReactNode
}

/** A small panel next to a button, for a few fields or an explanation. */
export function Popover({ label, align, trigger, children }: PopoverProps) {
  const id = useId()
  return (
    <>
      {trigger({ popoverTarget: id, 'aria-haspopup': 'dialog' })}
      <Floating
        id={id}
        role="dialog"
        tabIndex={-1}
        aria-label={label}
        align={align}
        onOpen={(panel) => panel.focus()}
        className="w-[340px] max-w-[calc(100vw-16px)] p-[18px]"
      >
        {children}
      </Floating>
    </>
  )
}

/** A question mark with an explanation behind it. */
export function Explain({
  label,
  children,
}: {
  /** What it explains. */ label: string
  children: ReactNode
}) {
  const text = useText()
  return (
    <Popover
      label={label}
      trigger={(open) => (
        <button
          type="button"
          {...open}
          aria-label={text.whatDoesItMean(label)}
          className="grid size-7 place-items-center rounded-control bg-surface-strong text-link hover:bg-quiet-pressed"
        >
          <Glyph icon={QuestionIcon} size={17} />
        </button>
      )}
    >
      {children}
    </Popover>
  )
}

/** Says why something is not possible yet, when you point at it or reach it with the keyboard. */
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  const id = useId()
  return (
    <span
      role="group"
      tabIndex={0}
      aria-labelledby={`${id}-what`}
      aria-describedby={id}
      className="group/why relative inline-flex rounded-control"
    >
      <span id={`${id}-what`}>{children}</span>
      <span
        id={id}
        role="tooltip"
        className="invisible absolute top-full start-0 z-10 mt-2 w-max max-w-56 rounded-md bg-toast px-2.5 py-1.5 text-small font-medium text-white group-hover/why:visible group-focus/why:visible before:absolute before:inset-x-0 before:-top-2 before:h-2 in-data-[tips=off]:invisible!"
      >
        {text}
      </span>
    </span>
  )
}

export interface FoundItem {
  id: string
  title: string
  detail?: string
  icon?: Icon
  /** Shows the letters of a person instead of an icon. */
  person?: boolean
  onSelect: () => void
}

export interface FindAnythingProps {
  open: boolean
  onClose: () => void
  query: string
  onQuery: (query: string) => void
  groups: { title: string; items: FoundItem[] }[]
}

/** Keeps the option you reach with the arrow keys in view. */
export function useActiveInView(id: string | undefined) {
  useEffect(() => {
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
  }, [id])
}

/** Tells a screen reader how many things a search found. */
export function FoundCount({ count }: { count: number }) {
  const text = useText()
  return (
    <span role="status" className="sr-only">
      {count === 0 ? text.nothingFound : text.found(count)}
    </span>
  )
}

/** The option that Enter picks. The ring also shows without colour. */
export const activeOption = 'bg-surface-strong shadow-[inset_0_0_0_2px_var(--color-action)]'

/** The search that opens with ⌘K. */
export function FindAnything({ open, onClose, query, onQuery, groups }: FindAnythingProps) {
  const text = useText()
  const dialog = useRef<HTMLDialogElement>(null)
  const [active, setActive] = useState(0)
  const id = useId()
  const items = groups.flatMap((group) => group.items)
  const current = Math.min(active, items.length - 1)

  useActiveInView(items[current] && `${id}-${items[current].id}`)

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])

  function select(item: FoundItem) {
    onClose()
    item.onSelect()
  }

  function pressed(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') setActive((current + 1) % items.length)
    else if (event.key === 'ArrowUp') setActive((current - 1 + items.length) % items.length)
    else if (event.key === 'Enter' && items[current]) select(items[current])
    else return
    event.preventDefault()
  }

  return (
    <dialog
      ref={dialog}
      data-surface="white"
      aria-label={text.findAnything}
      // This comes a moment late, when it may already be open again.
      onClose={(event) => !event.currentTarget.open && onClose()}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className={cx(
        floating,
        'mx-auto mt-[12vh] w-[560px] max-w-[calc(100vw-24px)] overflow-hidden',
      )}
    >
      <div className="flex h-[60px] items-center gap-3 border-b border-line px-5">
        <Glyph icon={MagnifyingGlassIcon} size={20} className="text-link" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={items[current] && `${id}-${items[current].id}`}
          aria-label={text.findAnything}
          placeholder={text.findPlaceholder}
          value={query}
          onChange={(event) => {
            setActive(0)
            onQuery(event.target.value)
          }}
          onKeyDown={pressed}
          className="min-w-0 grow bg-transparent text-lg outline-none placeholder:text-text-muted"
        />
        <Key>{text.escapeKey}</Key>
      </div>
      {open && <FoundCount count={items.length} />}
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label={text.findAnything}
        className="max-h-[50vh] overflow-y-auto p-2"
      >
        {items.length === 0 && <p className="px-3 py-4 text-text-muted">{text.fewerLetters}</p>}
        {groups.map(
          (group) =>
            group.items.length > 0 && (
              <div key={group.title} role="group" aria-label={group.title}>
                <p aria-hidden className="px-3 pt-2.5 pb-1.5 text-small text-text-muted">
                  {group.title}
                </p>
                {group.items.map((item) => {
                  const on = item === items[current]
                  return (
                    <div
                      key={item.id}
                      id={`${id}-${item.id}`}
                      role="option"
                      aria-selected={on}
                      onClick={() => select(item)}
                      onPointerMove={() => setActive(items.indexOf(item))}
                      className={cx(
                        'flex min-h-[52px] cursor-pointer items-center gap-3 rounded-lg px-3',
                        on && activeOption,
                      )}
                    >
                      {item.person ? (
                        <Avatar name={item.title} size={34} />
                      ) : (
                        item.icon && <IconTile icon={item.icon} size={34} />
                      )}
                      <span className="min-w-0 grow">
                        <span className="block truncate font-semibold">
                          <bdi>{item.title}</bdi>
                        </span>
                        {item.detail && (
                          <span className="block truncate text-small text-text-muted">
                            <bdi>{item.detail}</bdi>
                          </span>
                        )}
                      </span>
                      {on && (
                        <span className="flex items-center gap-1.5 text-small text-text-muted">
                          {text.open} <Glyph mirror icon={ArrowElbowDownLeftIcon} size={15} />
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            ),
        )}
      </div>
    </dialog>
  )
}
