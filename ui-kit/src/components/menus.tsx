import {
  ArrowElbowDownLeftIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CaretDownIcon,
  CaretUpDownIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  QuestionIcon,
} from '@phosphor-icons/react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type ToggleEvent,
} from 'react';
import { flushSync } from 'react-dom';

import { cx, Glyph, IconTile, type Icon } from './base.tsx';
import { Avatar, Key } from './labels.tsx';
import { readsRightToLeft, useText } from './language.tsx';
import { sure } from './sure.ts';

/** Put these on the button that opens something. */
export interface TriggerProps {
  popoverTarget: string;
  'aria-haspopup'?: 'menu' | 'dialog' | 'listbox';
}

export const floating =
  'm-0 rounded-float border-0 bg-float text-text shadow-float forced-colors:border';

/**
 * Something that opens next to a button. The browser closes it on Escape or a click outside
 * and keeps it above everything else (`popover`). This only decides where it goes.
 */
export function Floating({
  id,
  align = 'start',
  asWide,
  onOpen,
  onClose,
  className,
  children,
  ...props
}: {
  id: string;
  align?: 'start' | 'end';
  /** At least as wide as the button, for a list that belongs to a field. */
  asWide?: boolean;
  onOpen?: (panel: HTMLElement) => void;
  onClose?: () => void;
  className?: string;
  children: ReactNode;
  role?: string;
  tabIndex?: number;
  'aria-label'?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  onMouseDown?: (event: MouseEvent<HTMLElement>) => void;
}) {
  function toggled(event: ToggleEvent<HTMLElement>) {
    if (event.newState !== 'open') {
      return onClose?.();
    }
    const panel = event.currentTarget;
    const button = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`);
    if (button) {
      const around = button.getBoundingClientRect();
      if (asWide) {
        panel.style.minWidth = `${around.width}px`;
      }
      place(panel, around, align);
    }
    onOpen?.(panel);
  }
  return (
    <div
      {...props}
      id={id}
      popover="auto"
      data-surface="white"
      onToggle={toggled}
      onBlur={(event) => {
        // Leaving with Tab closes it, so it never covers what comes next. A click on an option in a
        // dialog gives the focus to that dialog, and that is not leaving.
        const { currentTarget: panel, relatedTarget: next } = event;
        if (next && !panel.contains(next) && !next.contains(panel)) {
          panel.hidePopover();
        }
      }}
      className={cx(floating, className)}
    >
      {children}
    </div>
  );
}

function place(panel: HTMLElement, button: DOMRect, align: 'start' | 'end') {
  const gap = 8;
  // One that is higher than the window scrolls.
  panel.style.maxHeight = panel.style.overflowY = '';
  const most = innerHeight - 2 * gap;
  if (panel.offsetHeight > most) {
    panel.style.maxHeight = `${most}px`;
    panel.style.overflowY = 'auto';
  }
  const { offsetWidth: width, offsetHeight: height } = panel;
  const toTheRight = (align === 'end') !== readsRightToLeft(panel);
  const left = toTheRight ? button.right - width : button.left;
  const below = button.bottom + gap;
  const above = button.top - gap - height;
  // Without room below or above the button, it covers the button. The page may not scroll.
  const top =
    below + height <= innerHeight
      ? below
      : above >= 0
        ? above
        : Math.max(gap, innerHeight - height - gap);
  panel.style.position = 'absolute';
  panel.style.inset = 'auto';
  panel.style.left = `${scrollX + Math.max(gap, Math.min(left, innerWidth - width - gap))}px`;
  panel.style.top = `${scrollY + top}px`;
}

/** For something high. Where it does not fit, it moves up over its button. */
export function keepInView(panel: HTMLElement) {
  const { top, bottom } = panel.getBoundingClientRect();
  const over = Math.min(bottom + 8 - innerHeight, top - 8);
  if (over > 0) {
    panel.style.top = `${parseFloat(panel.style.top) - over}px`;
  }
}

export type MenuItem =
  | {
      label: string;
      icon?: Icon;
      onSelect: () => void;
      /** For a choice out of a few: whether this is the one. */
      checked?: boolean;
      /** For things you switch on and off by themselves. The menu stays open, so you can do several. */
      several?: boolean;
      /** For deleting. Put it last. */
      danger?: boolean;
      disabled?: boolean;
    }
  | MenuPart
  | 'divider';

/** Items behind an item, for when there are many. They take the place of the others in the menu. */
export interface MenuPart {
  label: string;
  icon?: Icon;
  items: MenuItem[];
}

/** One out of a few as a row of icons, with its label above them. The menu stays open, so you see what it does. */
export interface MenuRow<T extends string = string> {
  label: string;
  options: { value: T; label: string; icon: Icon }[];
  value: T;
  /** A method, so that rows with other kinds of values fit in one menu. */
  onChange(value: T): void;
}

/** Items that belong together, with a heading above them. */
export interface MenuGroup {
  group: string;
  items: MenuItem[];
}

export interface MenuProps {
  // Every row has its own kind of value, which only matters to that row.
  items: (MenuItem | MenuRow | MenuGroup)[];
  align?: 'start' | 'end';
  /** Something above the items, such as whose menu this is. */
  header?: ReactNode;
  /** The button that opens the menu: `trigger={(open) => <Button {...open}>More</Button>}` */
  trigger: (open: TriggerProps) => ReactNode;
}

export function Menu({ items: all, align, header, trigger }: MenuProps) {
  const id = useId();
  const text = useText();
  /** The parts that are open, each by its place among the parts of the one before it. */
  const [path, setPath] = useState<number[]>([]);
  const opened: MenuPart[] = [];
  for (const place of path) {
    const next = partsOf(opened.at(-1)?.items ?? all)[place];
    if (next) {
      opened.push(next);
    }
  }
  const part = opened.at(-1);
  const items = part?.items ?? all;
  const panel = useRef<HTMLElement>(null);

  /** Opens a part, or goes back to the item that opened it. */
  function show(next: number[]) {
    const element = sure(panel.current);
    const isBack = next.length < path.length;
    // So the menu does not jump away from the pointer.
    element.style.minWidth = `${element.offsetWidth}px`;
    flushSync(() => setPath(next));
    element.style.maxHeight = `${innerHeight - 16}px`;
    element.style.overflowY = 'auto';
    element.scrollTop = 0;
    keepInView(element);
    const goal = isBack
      ? element.querySelectorAll<HTMLElement>('[data-part]')[sure(path.at(-1))]
      : menuItems(element)[1];
    goal?.focus();
  }
  const back = () => show(path.slice(0, -1));
  function press(event: KeyboardEvent<HTMLElement>) {
    const { activeElement: at } = document;
    const [into, out] = readsRightToLeft(event.currentTarget)
      ? ['ArrowLeft', 'ArrowRight']
      : ['ArrowRight', 'ArrowLeft'];
    if (event.key === into && at instanceof HTMLElement && at.dataset.part !== undefined) {
      event.preventDefault();
      return at.click();
    }
    if (event.key === out && part) {
      event.preventDefault();
      return back();
    }
    moveWithArrows(event);
  }
  const draw = (item: MenuItem, key: number) =>
    isPart(item) ? (
      <Part key={key} part={item} onOpen={() => show([...path, partsOf(items).indexOf(item)])} />
    ) : (
      <Item key={key} item={item} />
    );
  return (
    <>
      {trigger({ popoverTarget: id, 'aria-haspopup': 'menu' })}
      <Floating
        id={id}
        role="menu"
        align={align}
        aria-label={part?.label}
        onClose={() => setPath([])}
        // A menu with only a row is as narrow as its icons.
        className={cx(
          'p-1.5',
          items.some((item) => item !== 'divider' && !('options' in item)) && 'min-w-52',
        )}
        onOpen={(element) => {
          panel.current = element;
          (
            element.querySelector<HTMLElement>(
              '[role=menuitemradio][aria-checked=true]:not([data-row] *)',
            ) ?? stops(element)[0]
          )?.focus();
        }}
        onKeyDown={press}
      >
        {header && !part && (
          <div className="mb-1.5 border-b border-line px-3 pt-2.5 pb-3">{header}</div>
        )}
        {part && (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label={text.backFrom(part.label)}
              onClick={back}
              className={cx(itemLook, 'text-text-muted')}
            >
              <Glyph icon={CaretLeftIcon} size={15} mirror />
              <bdi>{part.label}</bdi>
            </button>
            <Item item="divider" />
          </>
        )}
        {items.map((item, index) =>
          item !== 'divider' && 'options' in item ? (
            // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
            <Row key={index} {...item} />
          ) : item !== 'divider' && 'group' in item ? (
            // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
            <div key={index} role="group" aria-label={item.group}>
              <p aria-hidden className="px-3 pt-2 pb-1 text-small text-text-muted">
                {item.group}
              </p>
              {item.items.map(draw)}
            </div>
          ) : (
            draw(item, index)
          ),
        )}
      </Floating>
    </>
  );
}

/** In the order in which they show, also those in a group. */
const partsOf = (items: MenuProps['items']): MenuPart[] =>
  items.flatMap((item) =>
    item === 'divider' ? [] : 'group' in item ? partsOf(item.items) : isPart(item) ? item : [],
  );

const isPart = (item: MenuItem | MenuRow): item is MenuPart =>
  item !== 'divider' && 'items' in item;

const itemLook =
  'flex h-[38px] w-full items-center gap-[11px] rounded-control px-3 text-start font-medium -outline-offset-2 hover:bg-surface-strong focus:bg-surface-strong max-sm:h-11';

function Part({ part: { label, icon }, onOpen }: { part: MenuPart; onOpen: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      data-part
      tabIndex={-1}
      onClick={onOpen}
      className={itemLook}
    >
      {icon && <Glyph icon={icon} size={17} className="text-text-muted" />}
      <span className="grow">
        <bdi>{label}</bdi>
      </span>
      <Glyph icon={CaretRightIcon} size={13} mirror className="text-text-muted" />
    </button>
  );
}

function Item({ item }: { item: Exclude<MenuItem, MenuPart> }) {
  if (item === 'divider') {
    return <div role="separator" className="my-1.5 h-px bg-line" />;
  }
  return (
    <button
      type="button"
      role={
        item.checked === undefined
          ? 'menuitem'
          : item.several
            ? 'menuitemcheckbox'
            : 'menuitemradio'
      }
      aria-checked={item.checked}
      tabIndex={-1}
      disabled={item.disabled}
      onClick={(event) => {
        // First, because the item may be gone after it, and the focus with it.
        if (!item.several) {
          event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
        }
        item.onSelect();
      }}
      className={cx(itemLook, item.disabled ? 'text-disabled-text' : item.danger && 'text-danger')}
    >
      {item.icon && (
        <Glyph icon={item.icon} size={17} className={item.danger ? '' : 'text-text-muted'} />
      )}
      <span className="grow">
        <bdi>{item.label}</bdi>
      </span>
      {item.checked && <Glyph icon={CheckIcon} size={15} className="text-link" />}
    </button>
  );
}

function Row({ label, options, value, onChange }: MenuRow) {
  return (
    <div data-row role="group" aria-label={label} className="px-1.5 pt-1 pb-1.5">
      <p aria-hidden className="mb-1.5 text-small font-semibold text-text-muted">
        {label}
      </p>
      <span role="none" className="flex rounded-[9px] bg-surface-strong p-[3px]">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={option.value === value}
            aria-label={option.label}
            title={option.label}
            tabIndex={-1}
            onClick={() => onChange(option.value)}
            className={cx(
              'grid h-8 min-w-9 grow place-items-center rounded-[7px] max-sm:h-11 max-sm:min-w-11',
              option.value === value
                ? 'bg-[light-dark(#fff,#fbefec)] text-ink shadow-[0_0_0_1px_light-dark(var(--color-control-border),transparent),0_1px_3px_rgb(42_7_24/0.22)] forced-colors:border'
                : 'hover:bg-quiet-pressed',
            )}
          >
            <Glyph icon={option.icon} size={17} />
          </button>
        ))}
      </span>
    </div>
  );
}

export interface QuickChoiceProps<T extends string> {
  /** Says what is chosen and for whom. Not visible, but read aloud: "Role of Lotte Smit". */
  label: string;
  options: { value: T; label: string; before?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  /** Two arrows for one out of a list of names, one arrow for a step up or down. */
  caret?: 'both' | 'down';
  /** For a value that means nothing is chosen. */
  quiet?: boolean;
}

/** One out of a few that you change right in a table, without the look of a field. */
export function QuickChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  caret = 'both',
  quiet,
}: QuickChoiceProps<T>) {
  const chosen = options.find((option) => option.value === value);
  return (
    <Menu
      items={options.map((option) => ({
        label: option.label,
        checked: option.value === value,
        onSelect: () => option.value !== value && onChange(option.value),
      }))}
      trigger={(open) => (
        <button
          type="button"
          {...open}
          aria-label={`${label}: ${chosen?.label ?? ''}`}
          className={cx(
            '-ms-1.5 inline-flex min-h-[38px] items-center gap-2 rounded-control px-1.5 text-start font-semibold hover:bg-surface-strong max-sm:min-h-11',
            quiet && 'text-text-muted',
          )}
        >
          {chosen?.before}
          <bdi>{chosen?.label}</bdi>
          <Glyph
            icon={caret === 'both' ? CaretUpDownIcon : CaretDownIcon}
            size={caret === 'both' ? 14 : 12}
          />
        </button>
      )}
    />
  );
}

function menuItems(panel: Element) {
  return [...panel.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')];
}

/** The row of icons that this is in. */
const rowOf = (item: Element | null) => item?.closest('[data-row]');

/** Where up and down stop: every action, and in a row only the one you are on or that is chosen. */
function stops(panel: HTMLElement) {
  const at = document.activeElement;
  return menuItems(panel).filter((item) => {
    const row = rowOf(item);
    return !row || item === at || (row !== rowOf(at) && item.ariaChecked === 'true');
  });
}

function moveWithArrows(event: KeyboardEvent<HTMLElement>) {
  // Back to the button first, so Tab goes on from there.
  if (event.key === 'Tab') {
    return event.currentTarget.hidePopover();
  }
  const row = rowOf(document.activeElement);
  if (row && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault();
    const options = menuItems(row);
    const forward = (event.key === 'ArrowRight') !== readsRightToLeft(row);
    const from = options.indexOf(document.activeElement as HTMLElement);
    return options.at((from + (forward ? 1 : -1)) % options.length)?.focus();
  }
  const items = stops(event.currentTarget);
  const now = items.indexOf(document.activeElement as HTMLElement);
  const next = { ArrowDown: (now + 1) % items.length, ArrowUp: now - 1, Home: 0, End: -1 }[
    event.key
  ];
  if (next === undefined) {
    return;
  }
  event.preventDefault();
  items.at(next)?.focus();
}

export interface PopoverProps {
  /** Says what opens, for screen readers. */
  label: string;
  align?: 'start' | 'end';
  /** Starts in the first field, for a panel that is there to type in. */
  toField?: boolean;
  onClose?: () => void;
  trigger: (open: TriggerProps) => ReactNode;
  children: ReactNode;
}

/** A small panel next to a button, for a few fields or an explanation. */
export function Popover({ label, align, toField, onClose, trigger, children }: PopoverProps) {
  const id = useId();
  return (
    <>
      {trigger({ popoverTarget: id, 'aria-haspopup': 'dialog' })}
      <Floating
        id={id}
        role="dialog"
        tabIndex={-1}
        aria-label={label}
        align={align}
        onOpen={(panel) => {
          keepInView(panel);
          const field = toField && panel.querySelector<HTMLElement>('input, [contenteditable]');
          if (!field) {
            return panel.focus();
          }
          field.focus();
          // What is there is selected, so typing replaces it.
          if (field instanceof HTMLInputElement) {
            field.select();
          } else {
            getSelection()?.selectAllChildren(field);
          }
        }}
        onClose={onClose}
        className="max-h-[calc(100dvh-16px)] w-[340px] max-w-[calc(100vw-16px)] overflow-y-auto p-[18px]"
      >
        {children}
      </Floating>
    </>
  );
}

/** A question mark with an explanation behind it. */
export function Explain({
  label,
  children,
}: {
  /** What it explains. */ label: string;
  children: ReactNode;
}) {
  const text = useText();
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
  );
}

/** Says why something is not possible yet, when you point at it or reach it with the keyboard. */
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  const id = useId();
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
        className="invisible absolute start-0 top-full z-10 mt-2 w-max max-w-56 rounded-md bg-toast px-2.5 py-1.5 text-small font-medium text-white group-hover/why:visible group-focus/why:visible before:absolute before:inset-x-0 before:-top-2 before:h-2 in-data-[tips=off]:invisible!"
      >
        {text}
      </span>
    </span>
  );
}

export interface FoundItem {
  id: string;
  title: string;
  detail?: string;
  icon?: Icon;
  /** Shows the letters of a person instead of an icon. */
  person?: boolean;
  onSelect: () => void;
}

export interface FindAnythingProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQuery: (query: string) => void;
  groups: { title: string; items: FoundItem[] }[];
}

/** Keeps the option you reach with the arrow keys in view. */
export function useActiveInView(id: string | undefined) {
  useEffect(() => {
    if (id) {
      document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
    }
  }, [id]);
}

/** Tells a screen reader how many things a search found. */
export function FoundCount({ count }: { count: number }) {
  const text = useText();
  return (
    <span role="status" className="sr-only">
      {count === 0 ? text.nothingFound : text.found(count)}
    </span>
  );
}

/** The option that Enter picks. The ring also shows without colour. */
export const activeOption =
  'bg-surface-strong shadow-[inset_0_0_0_2px_var(--color-action)] forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight]';

/** The search that opens with ⌘K. */
export function FindAnything({ open, onClose, query, onQuery, groups }: FindAnythingProps) {
  const text = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState(0);
  const id = useId();
  const items = groups.flatMap((group) => group.items);
  const current = Math.min(active, items.length - 1);

  useActiveInView(items[current] && `${id}-${items[current].id}`);

  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
    } else {
      dialog.current?.close();
    }
  }, [open]);

  function select(item: FoundItem) {
    onClose();
    item.onSelect();
  }

  function pressed(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      setActive((current + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      setActive((current - 1 + items.length) % items.length);
    } else if (event.key === 'Enter' && items[current]) {
      select(items[current]);
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- A click next to the window closes it, and so does Escape.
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
          // eslint-disable-next-line jsx-a11y/no-autofocus -- Someone opens this window to search.
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={items[current] && `${id}-${items[current].id}`}
          aria-label={text.findAnything}
          placeholder={text.findPlaceholder}
          value={query}
          onChange={(event) => {
            setActive(0);
            onQuery(event.target.value);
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
                  const on = item === items[current];
                  return (
                    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- The focus stays in the field, which has the keys and says what is active.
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
                  );
                })}
              </div>
            ),
        )}
      </div>
    </dialog>
  );
}
