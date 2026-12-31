import { CaretDownIcon, CaretRightIcon, CheckIcon, ListIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, NavLink } from 'react-router';

import { cx, Glyph, type Icon } from './base.tsx';
import { Count } from './labels.tsx';
import { readsRightToLeft, useLanguage, useText } from './language.tsx';
import { floating, Menu } from './menus.tsx';
import { sure } from './sure.ts';
import { useNewest } from './use-newest.ts';

export interface TabsProps<T extends string> {
  label: string;
  tabs: {
    id: T;
    title: string;
    count?: number;
    icon?: Icon;
    /** How many things in it need a change, so someone finds them when another tab is open. */
    errors?: number;
  }[];
  value: T;
  onChange: (id: T) => void;
  /** The top edge of a panel, with tabs of the same width. `SidePanel` does this for its own tabs. */
  edge?: boolean;
  /** For more than a few tabs: the ones that do not fit go into a menu at the end. */
  more?: boolean;
  /** What belongs to the chosen tab. */
  children?: ReactNode;
}

/** Parts of the same thing. For other screens, use `SideMenu`. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  edge,
  more,
  children,
}: TabsProps<T>) {
  const id = useId();
  const text = useText();
  const { shown, hidden, row, ruler } = useRoom(tabs, value, more);
  const hiddenErrors = hidden.reduce((total, { errors = 0 }) => total + errors, 0);
  const focus = (tab: T) => document.getElementById(`${id}-${tab}`)?.focus();

  function pressed(event: KeyboardEvent<HTMLElement>) {
    const forward = readsRightToLeft(event.currentTarget) ? -1 : 1;
    const now = shown.findIndex((tab) => tab.id === value);
    const next = {
      ArrowRight: (now + forward) % shown.length,
      ArrowLeft: (now - forward) % shown.length,
      Home: 0,
      End: -1,
    }[event.key];
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    const tab = sure(shown.at(next));
    onChange(tab.id);
    focus(tab.id);
  }

  const sizes = edge
    ? 'min-h-12 px-2.5 outline-offset-[-5px]'
    : 'min-h-10 px-0.5 outline-offset-[-2px] max-sm:min-h-11';
  const inside = (tab: (typeof tabs)[number]) => (
    <>
      {tab.icon && (
        <Glyph
          icon={tab.icon}
          size={17}
          className={cx('shrink-0', tab.id === value && 'text-link')}
        />
      )}
      {edge ? <span className="truncate">{tab.title}</span> : tab.title}
      {tab.count !== undefined && <Count on={tab.id === value}>{tab.count}</Count>}
      {Boolean(tab.errors) && <Errors count={sure(tab.errors)} />}
    </>
  );
  return (
    <div className={edge ? 'flex min-h-0 flex-col' : undefined}>
      <div ref={row} className={cx('flex border-b border-line', more && 'relative')}>
        {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- The tabs inside it have the focus. */}
        <div
          role="tablist"
          aria-label={label}
          onKeyDown={pressed}
          className={cx('flex min-w-0 grow', edge ? 'shrink-0' : 'gap-6 overflow-x-auto')}
        >
          {shown.map((tab) => {
            const on = tab.id === value;
            return (
              <button
                key={tab.id}
                id={`${id}-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={children ? `${id}-panel` : undefined}
                tabIndex={on ? 0 : -1}
                // A long name does not always fit there.
                title={edge ? tab.title : undefined}
                onClick={() => onChange(tab.id)}
                className={cx(
                  'flex items-center gap-2 font-semibold whitespace-nowrap',
                  sizes,
                  // Names of different lengths get the room that they need.
                  edge && ['min-w-0 justify-center', more ? 'flex-auto' : 'flex-1'].join(' '),
                  on
                    ? 'shadow-[inset_0_-2px_0_var(--color-link)]'
                    : 'text-text-muted hover:text-text',
                )}
              >
                {inside(tab)}
              </button>
            );
          })}
        </div>
        {hidden.length > 0 && (
          <Menu
            align="end"
            items={hidden.map((tab) => ({
              label: tab.errors
                ? `${tab.title} (${text.thingsToChange(tab.errors, String(tab.errors))})`
                : tab.title,
              onSelect: () => {
                onChange(tab.id);
                // It gets a place between the others first.
                requestAnimationFrame(() => focus(tab.id));
              },
            }))}
            trigger={(open) => (
              <button
                {...open}
                type="button"
                className={cx(
                  'flex shrink-0 items-center gap-1.5 font-semibold whitespace-nowrap text-text-muted hover:text-text',
                  sizes,
                  !edge && 'ms-6',
                )}
              >
                {text.more}
                {hiddenErrors > 0 && <Errors count={hiddenErrors} />}
                <Glyph icon={CaretDownIcon} size={14} />
              </button>
            )}
          />
        )}
        {more && (
          // How wide every tab wants to be, with the button for the menu at the end.
          <div aria-hidden className="invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
            <div ref={ruler} className={cx('flex w-max', !edge && 'gap-6')}>
              {tabs.map((tab) => (
                <span
                  key={tab.id}
                  className={cx('flex items-center gap-2 font-semibold whitespace-nowrap', sizes)}
                >
                  {inside(tab)}
                </span>
              ))}
              <span className={cx('flex items-center gap-1.5 font-semibold', sizes)}>
                {text.more}
                {tabs.some(({ errors }) => errors) && <Errors count={1} />}
                <Glyph icon={CaretDownIcon} size={14} />
              </span>
            </div>
          </div>
        )}
      </div>
      {children && (
        <div
          id={`${id}-panel`}
          role="tabpanel"
          // In a panel, the first field or button in it is the next stop.
          tabIndex={edge ? undefined : 0}
          aria-labelledby={`${id}-${value}`}
          className={
            edge
              ? 'relative flex min-h-0 grow flex-col gap-5 overflow-y-auto p-5'
              : 'mt-3 rounded-control pt-2'
          }
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** Which tabs fit. The chosen one always does: it takes the last place when it was in the menu. */
function useRoom<Tab extends { id: string }>(tabs: Tab[], value: string, more?: boolean) {
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState<string[]>();
  const key = JSON.stringify(tabs.map(({ id }) => id));

  useLayoutEffect(() => {
    if (!more) {
      return;
    }
    const ids: string[] = JSON.parse(key);
    const measure = () => {
      const spans = [...sure(ruler.current).children].map(
        (child) => child.getBoundingClientRect().width,
      );
      const gap = parseFloat(getComputedStyle(sure(ruler.current)).columnGap) || 0;
      const button = sure(spans.pop());
      const width = sure(row.current).clientWidth;
      const ofAll = (some: string[]) =>
        some.reduce((total, id) => total + sure(spans[ids.indexOf(id)]) + gap, 0);
      let next = ids;
      if (ofAll(ids) - gap > width) {
        const others = ids.filter((id) => id !== value);
        const room = width - button - ofAll([value]);
        let count = others.length;
        while (count && ofAll(others.slice(0, count)) > room) {
          count--;
        }
        const kept = others.slice(0, count);
        next = ids.filter((id) => id === value || kept.includes(id));
      }
      setFits((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
    };
    measure();
    // Another font or language makes the names wider too.
    const watcher = new ResizeObserver(measure);
    watcher.observe(sure(row.current));
    watcher.observe(sure(ruler.current));
    return () => watcher.disconnect();
  }, [key, value, more]);

  const isShown = ({ id }: Tab) => !more || !fits || id === value || fits.includes(id);
  return {
    ...{ row, ruler },
    shown: tabs.filter(isShown),
    hidden: tabs.filter((tab) => !isShown(tab)),
  };
}

function Errors({ count }: { count: number }) {
  const text = useText();
  const { number } = useLanguage();
  return (
    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-tag bg-danger-tint px-1.5 text-[12.5px] font-semibold text-on-danger-tint">
      <span aria-hidden>{number(count)}</span>
      <span className="sr-only">{text.thingsToChange(count, number(count))}</span>
    </span>
  );
}

export interface LinkTabsProps {
  label: string;
  tabs: {
    to: string;
    title: string;
    /** Stays marked on the screens below this one. */
    withBelow?: boolean;
  }[];
}

/** The screens of one page, each with an address of its own. For parts of one screen, use `Tabs`. */
export function LinkTabs({ label, tabs }: LinkTabsProps) {
  return (
    <nav aria-label={label} className="flex gap-6 overflow-x-auto border-b border-line">
      {tabs.map(({ to, title, withBelow }) => (
        <NavLink
          key={to}
          to={to}
          end={!withBelow}
          className="flex min-h-10 shrink-0 items-center px-0.5 font-semibold whitespace-nowrap text-text-muted no-underline outline-offset-[-2px] hover:text-text aria-[current=page]:text-text aria-[current=page]:shadow-[inset_0_-2px_0_var(--color-link)] max-sm:min-h-11"
        >
          <bdi>{title}</bdi>
        </NavLink>
      ))}
    </nav>
  );
}

export interface SideMenuItem {
  to: string;
  title: string;
  icon?: Icon;
  /** Instead of an icon, such as an `Avatar` of 22 pixels. */
  before?: ReactNode;
  /** Stays marked on the screens below this one. */
  withBelow?: boolean;
}

export interface SideMenuProps {
  label: string;
  groups: { title?: string; items: SideMenuItem[] }[];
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
  );
}

export interface TopMenuItem {
  to: string;
  title: string;
  icon?: Icon;
  /** Whether this is the screen someone is on, or one above it. */
  on?: boolean;
}

export interface TopMenuGroup {
  title: string;
  items: TopMenuItem[];
}

export interface TopMenuProps {
  /** The Vocator mark. */
  logo: ReactNode;
  /** Screens, and categories with screens in a submenu. */
  items: (TopMenuItem | TopMenuGroup)[];
  /** Search, settings and the account menu, on the right. */
  children?: ReactNode;
}

/** The first thing the Tab key reaches: a way past the menu. `to` is the id of the content. */
export function SkipLink({ to }: { to: string }) {
  const text = useText();
  return (
    <a
      href={`#${to}`}
      onClick={(event) => {
        event.preventDefault();
        document.getElementById(to)?.focus();
      }}
      className="fixed start-3 top-3 z-50 -translate-y-24 rounded-control bg-action px-4 py-2.5 font-semibold text-on-action no-underline focus:translate-y-0"
    >
      {text.skip}
    </a>
  );
}

const inTopMenu = (on?: boolean) =>
  cx(
    'flex h-9 items-center gap-1.5 rounded-control px-[13px] text-[14.5px] font-medium whitespace-nowrap no-underline -outline-offset-2 hover:text-white',
    on
      ? 'bg-surface-strong text-white shadow-[inset_0_-2px_0_var(--color-petal)]'
      : 'text-petal aria-expanded:bg-surface-strong aria-expanded:text-white',
  );

/** The bar at the top of Vocator. Vocator shows it itself, plugins add items to it. */
export function TopMenu({ logo, items, children }: TopMenuProps) {
  const text = useText();
  const [open, setOpen] = useState<number>();
  return (
    <header data-surface="wine" className="flex min-h-16 items-center gap-6 px-6 max-sm:px-4">
      {logo}
      <nav aria-label={text.mainMenu} className="min-w-0 grow py-1">
        <ul className="flex flex-wrap items-center gap-0.5">
          {items.map((item, index) =>
            'items' in item ? (
              <Submenu
                // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
                key={index}
                {...item}
                open={open === index}
                // Only one is open, and another one can be open already when this one closes.
                onOpen={(isOpen) =>
                  setOpen((now) => (isOpen ? index : now === index ? undefined : now))
                }
              />
            ) : (
              <li key={item.to}>
                <Link
                  to={item.to}
                  aria-current={item.on ? 'page' : undefined}
                  className={inTopMenu(item.on)}
                >
                  <bdi>{item.title}</bdi>
                </Link>
              </li>
            ),
          )}
        </ul>
      </nav>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </header>
  );
}

/** Opens when you point at it, reach it with the keyboard or tap it. */
function Submenu({
  title,
  items,
  open,
  onOpen,
}: TopMenuGroup & { open: boolean; onOpen: (open: boolean) => void }) {
  const id = useId();
  const whole = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Whether the focus only comes back to the button, which does not open it. */
  const comesBack = useRef(false);
  const now = useNewest(onOpen);

  function set(isOpen: boolean) {
    clearTimeout(timer.current);
    onOpen(isOpen);
  }
  /** Not at once, for a pointer that only passes by or takes a short cut to an item. */
  function soon(isOpen: boolean) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => now.current(isOpen), isOpen ? 80 : 250);
  }
  function goBack() {
    comesBack.current = true;
    sure(button.current).focus();
    comesBack.current = false;
  }

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) {
      return;
    }
    const box = sure(panel.current);
    box.style.translate = '';
    const { left, right } = box.getBoundingClientRect();
    const by =
      Math.max(0, 8 - left) - Math.max(0, right - document.documentElement.clientWidth + 8);
    if (by) {
      box.style.translate = `${by}px`;
    }

    const close = () => {
      clearTimeout(timer.current);
      now.current(false);
    };
    function pressed(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') {
        return;
      }
      const at = document.activeElement;
      if (at !== button.current && sure(whole.current).contains(at)) {
        goBack();
      }
      close();
    }
    function tapped(event: PointerEvent) {
      if (!sure(whole.current).contains(event.target as Node)) {
        close();
      }
    }
    document.addEventListener('keydown', pressed);
    document.addEventListener('pointerdown', tapped);
    return () => {
      document.removeEventListener('keydown', pressed);
      document.removeEventListener('pointerdown', tapped);
    };
  }, [open, now]);

  function move(event: KeyboardEvent<HTMLElement>) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!by) {
      return;
    }
    event.preventDefault();
    if (!open) {
      return set(true);
    }
    const stops = [sure(button.current), ...sure(panel.current).querySelectorAll('a')];
    const at = stops.indexOf(document.activeElement as HTMLAnchorElement);
    sure(stops[(at + by + stops.length) % stops.length]).focus();
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- A mouse also opens it, and the button does the same.
    <li
      ref={whole}
      className="relative"
      onPointerEnter={(event) => event.pointerType === 'mouse' && soon(true)}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse') {
          return;
        }
        // Someone who uses the keyboard does not lose it because the mouse moved.
        if (sure(whole.current).querySelector(':focus-visible')) {
          clearTimeout(timer.current);
        } else {
          soon(false);
        }
      }}
      onBlur={({ relatedTarget }) => {
        if (relatedTarget && !sure(whole.current).contains(relatedTarget)) {
          set(false);
        }
      }}
      onKeyDown={move}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        // A click or a tap focuses it too, and `onClick` is for those.
        onFocus={({ currentTarget }) =>
          !comesBack.current && currentTarget.matches(':focus-visible') && set(true)
        }
        // For a mouse it is open already.
        onClick={({ nativeEvent }) =>
          set(!open || (nativeEvent as PointerEvent).pointerType === 'mouse')
        }
        className={inTopMenu(items.some(({ on }) => on))}
      >
        <bdi>{title}</bdi>
        <Glyph icon={CaretDownIcon} size={12} className={cx(open && 'rotate-180')} />
      </button>
      {/* The space above the list belongs to it, so the pointer can cross it. */}
      <div ref={panel} id={id} hidden={!open} className="absolute start-0 top-full z-30 pt-2">
        <ul data-surface="white" className={cx(floating, 'min-w-52 p-1.5')}>
          {items.map(({ to, title, icon, on }) => (
            <li key={to}>
              <Link
                to={to}
                aria-current={on ? 'page' : undefined}
                onClick={() => {
                  goBack();
                  set(false);
                }}
                className="group/item flex min-h-[38px] items-center gap-[11px] rounded-control px-3 font-medium whitespace-nowrap text-text no-underline -outline-offset-2 hover:bg-surface-strong aria-[current=page]:font-semibold pointer-coarse:min-h-11"
              >
                {icon && (
                  <Glyph
                    icon={icon}
                    size={17}
                    className="text-text-muted group-aria-[current=page]/item:text-link"
                  />
                )}
                <bdi className="grow">{title}</bdi>
                {on && <Glyph icon={CheckIcon} size={15} className="text-link" />}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export interface TabBarProps {
  /** The screens people use most. With the menu, there is room for five. */
  items?: { to: string; title: string; icon: Icon; on?: boolean }[];
  /** The button at the end, which opens a `Dialog` with everything else. */
  menu: { open: boolean; onOpen: () => void };
}

/**
 * Says on the page that the keyboard of a phone is open, for `in-data-keyboard:`. An iPhone puts what
 * sticks to the bottom right above the keyboard, where it takes the room of what someone types in.
 */
function useKeyboard() {
  useEffect(() => {
    const view = window.visualViewport;
    const root = document.documentElement;
    if (!view) {
      return;
    }
    const look = () => {
      // Zooming in makes it smaller too. The bars of the browser are less high than any keyboard.
      const hidden = root.clientHeight - view.height * view.scale;
      root.toggleAttribute('data-keyboard', hidden > 150);
    };
    look();
    view.addEventListener('resize', look);
    return () => {
      view.removeEventListener('resize', look);
      root.removeAttribute('data-keyboard');
    };
  }, []);
}

/** The menu at the bottom of a phone, instead of the `TopMenu`. Vocator shows it itself. */
export function TabBar({ items = [], menu }: TabBarProps) {
  const text = useText();
  useKeyboard();
  const place =
    'flex min-h-[62px] min-w-14 flex-col items-center justify-center gap-1 rounded-control px-0.5 text-xs font-medium no-underline -outline-offset-4';
  return (
    <nav
      aria-label={text.mainMenu}
      data-tab-bar
      data-surface="wine"
      className="sticky bottom-0 z-20 mt-auto flex justify-around px-1.5 pb-[max(16px,env(safe-area-inset-bottom))] in-data-keyboard:static sm:hidden"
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
  );
}

/** Where you are in something with a few steps, such as an import. */
export function Steps({
  label,
  steps,
  current,
}: {
  label: string;
  steps: string[];
  /** Counted from 0. */ current: number;
}) {
  const text = useText();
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
  );
}

/** Hides what few people need, behind a line you can press. */
export function More({
  title,
  children,
  open,
  onToggle,
  flush,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  /** Says when someone opens or closes it, for example to remember that. */
  onToggle?: (open: boolean) => void;
  /** Uses the whole width for what is inside, for a narrow panel. */
  flush?: boolean;
}) {
  return (
    <details
      open={open}
      onToggle={onToggle && ((event) => onToggle(event.currentTarget.open))}
      className="group/more border-y border-line"
    >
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
  );
}

export interface AccordionItem {
  id: string;
  title: ReactNode;
  /** What is chosen or found inside, so nobody has to open it to know. */
  summary?: ReactNode;
  children: ReactNode;
}

/** Parts of a screen under each other, which you open one by one. More than one can be open. */
export function Accordion({
  items,
  heading: Heading = 'h3',
}: {
  items: AccordionItem[];
  /** One level below the heading above it. */
  heading?: 'h2' | 'h3' | 'h4';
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
  );
}
