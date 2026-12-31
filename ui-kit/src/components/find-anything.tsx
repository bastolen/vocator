import { ArrowElbowDownLeftIcon, CaretRightIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';

import { Button } from './actions.tsx';
import { cx, Glyph, IconTile, type Icon } from './base.tsx';
import { Avatar, Key } from './labels.tsx';
import { useLanguage, useText } from './language.tsx';
import { floating, useActiveInView } from './menus.tsx';

export interface FoundItem {
  id: string;
  title: string;
  detail?: string;
  icon?: Icon;
  /** Shows the letters of a person instead of an icon. */
  person?: boolean;
  /** The screen that it opens. It is then a link, which people can also open in a new tab. */
  to?: string;
  /** For the step in the history, together with `to`. */
  state?: unknown;
  /** Goes to a whole list, below the results. It is not one of the results. */
  isMore?: boolean;
  onSelect?: () => void;
}

export interface FoundGroup {
  title: string;
  items: FoundItem[];
}

export interface FindAnythingProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQuery: (query: string) => void;
  groups: FoundGroup[];
  /** Where a text matches, as where each part starts and ends. Those parts are bold and underlined. */
  marks?: (text: string) => [start: number, end: number][];
  /** While it still searches. What was found before stays, and Enter waits for the new results. */
  busy?: boolean;
  /** How many results there are, when not every line is one. Leave it out before someone searches. */
  count?: number;
  /** Something that went wrong, such as a group that could not be searched. */
  problem?: ReactNode;
  /**
   * On a phone, an open window is often a step in the history, so the back gesture closes it. A choice
   * then takes the place of that step, and does not call `onClose`.
   */
  isStep?: boolean;
}

/** The search for everything, which opens with ⌘K. On a phone it fills the screen. */
export function FindAnything({ open, ...props }: FindAnythingProps) {
  // Each time it opens, it starts anew.
  return open && <Window {...props} />;
}

/** Where the results come from decides what is in it. This has the keys, and says what is active. */
function Window({
  onClose,
  query,
  onQuery,
  groups,
  marks,
  busy = false,
  count,
  problem,
  isStep,
}: Omit<FindAnythingProps, 'open'>) {
  const text = useText();
  const { number } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState<string>();
  /** Someone pressed Enter before the results were there. */
  const [waits, setWaits] = useState(false);
  const id = useId();
  const items = groups.flatMap((group) => group.items);
  const current = items.find((item) => item.id === active) ?? items[0];
  const optionId = (item: FoundItem) => `${id}-${item.id}`;
  const results = count ?? items.length;
  const isSearching = query.trim() !== '';
  const said = !isSearching
    ? ''
    : results
      ? text.results(results, number(results))
      : text.nothingFound;

  useActiveInView(current ? optionId(current) : undefined);

  // Closing gives the focus back to where it was, also when the screen takes the window away.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  /** The same as a click, so a link goes where it always goes. */
  const choose = (item: FoundItem) => document.getElementById(optionId(item))?.click();
  const chooseFirst = useEffectEvent(() => current && choose(current));

  useEffect(() => {
    if (waits && !busy) {
      chooseFirst();
    }
  }, [waits, busy]);

  function chosen(item: FoundItem) {
    if (!isStep) {
      onClose();
    }
    item.onSelect?.();
  }

  /** The arrows go round, Enter chooses and with ⌘ or Ctrl it opens a new tab. The rest is typing. */
  function pressed(event: KeyboardEvent) {
    // Enter also chooses a word in Japanese and Chinese.
    if (event.nativeEvent.isComposing) {
      return;
    }
    const at = current ? items.indexOf(current) : -1;
    if (event.key === 'ArrowDown') {
      setActive(items[(at + 1) % items.length]?.id);
    } else if (event.key === 'ArrowUp') {
      setActive(items.at(at <= 0 ? -1 : at - 1)?.id);
    } else if (event.key === 'Enter') {
      if (busy) {
        setWaits(true);
      } else if (current?.to && (event.metaKey || event.ctrlKey)) {
        const link = document.getElementById(optionId(current));
        window.open((link as HTMLAnchorElement).href, '_blank', 'noopener');
      } else if (current) {
        choose(current);
      }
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
      // Escape, and the back gesture of a phone.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A browser can also close it without asking. This comes a moment late, when it may be gone already.
      onClose={({ currentTarget: own }) => own.isConnected && !own.open && onClose()}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className={cx(
        floating,
        'mx-auto mt-23 w-[620px] max-w-[calc(100vw-24px)] flex-col overflow-hidden p-0 open:flex',
        'max-h-[calc(100dvh-116px)]',
        'max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none',
        'max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)]',
      )}
    >
      <div className="flex h-[60px] shrink-0 items-center gap-3 border-b border-line px-5 max-sm:px-4 max-sm:pe-2">
        <Glyph icon={MagnifyingGlassIcon} size={20} className="text-link" />
        <input
          // eslint-disable-next-line jsx-a11y/no-autofocus -- Someone opens this window to search.
          autoFocus
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={current && optionId(current)}
          aria-autocomplete="list"
          aria-label={text.findAnything}
          placeholder={text.findAnything}
          value={query}
          maxLength={200}
          // What someone searches for stays between them and Vocator.
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          onChange={(event) => {
            setActive(undefined);
            setWaits(false);
            onQuery(event.target.value);
          }}
          onKeyDown={pressed}
          className="min-w-0 grow bg-transparent text-lg outline-none placeholder:text-text-muted"
        />
        <span className="max-sm:hidden">
          <Key>{text.escapeKey}</Key>
        </span>
        <span className="sm:hidden">
          <Button kind="quiet" onClick={onClose}>
            {text.close}
          </Button>
        </span>
      </div>
      <span role="status" className="sr-only">
        {!busy && said}
      </span>
      <div className="min-h-0 grow overflow-y-auto overscroll-contain p-2">
        {isSearching && !busy && results === 0 && (
          <p className="px-3 py-4 text-text-muted">{text.fewerLetters}</p>
        )}
        {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- The focus stays in the field, which has the keys and says what is active. */}
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={text.findAnything}
          aria-busy={busy}
          // The focus stays in the field.
          onMouseDown={(event) => event.preventDefault()}
        >
          {groups.map(
            (group) =>
              group.items.length > 0 && (
                <div key={group.title} role="group" aria-label={group.title}>
                  <p
                    aria-hidden
                    className="px-3 pt-2.5 pb-1.5 text-small font-semibold text-text-muted"
                  >
                    <bdi>{group.title}</bdi>
                  </p>
                  {group.items.map((item) => (
                    <Option
                      key={item.id}
                      id={optionId(item)}
                      {...{ item, marks, isStep }}
                      on={item === current}
                      onPoint={() => setActive(item.id)}
                      onChosen={() => chosen(item)}
                    />
                  ))}
                </div>
              ),
          )}
        </div>
        {problem && (
          <p role="status" className="px-3 py-3 text-small text-text-muted">
            {problem}
          </p>
        )}
      </div>
      <div
        aria-hidden
        className="flex h-[42px] shrink-0 items-center gap-1.5 border-t border-line px-5 text-small text-text-muted max-sm:hidden"
      >
        <Key>↑</Key>
        <Key>↓</Key>
        <span className="me-3">{text.chooseKey}</span>
        <Key>
          <Glyph mirror icon={ArrowElbowDownLeftIcon} size={12} />
        </Key>
        <span className="grow">{text.open}</span>
        {said}
      </div>
    </dialog>
  );
}

/** One line. With an address it is a link, and without one it only calls `onSelect`. */
function Option({
  id,
  item,
  on,
  marks,
  isStep,
  onPoint,
  onChosen,
}: {
  id: string;
  item: FoundItem;
  on: boolean;
  marks: FindAnythingProps['marks'];
  isStep?: boolean;
  onPoint: () => void;
  onChosen: () => void;
}) {
  const text = useText();
  const { title, detail, icon, person, isMore, to, state } = item;
  const props = {
    id,
    role: 'option',
    'aria-selected': on,
    tabIndex: -1,
    onPointerMove: onPoint,
    className: cx(
      'flex cursor-pointer items-center gap-3 rounded-lg px-3 text-text no-underline',
      isMore ? 'min-h-10 max-sm:min-h-11' : 'min-h-[52px]',
      // The word "Open" shows it without colour.
      on &&
        'bg-surface-strong forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight]',
    ),
  };
  const inside = (
    <>
      {isMore ? (
        <span className="grid w-[34px] shrink-0 place-items-center text-link">
          <Glyph mirror icon={CaretRightIcon} size={15} />
        </span>
      ) : person ? (
        <Avatar name={title} size={34} />
      ) : (
        icon && <IconTile icon={icon} size={34} />
      )}
      <span className="min-w-0 grow py-1">
        <span className={cx('block truncate font-semibold', isMore && 'text-link')}>
          <bdi>{isMore ? title : <Marked text={title} marks={marks} />}</bdi>
        </span>
        {detail && (
          <span className="block truncate text-small text-text-muted">
            <bdi>
              <Marked text={detail} marks={marks} />
            </bdi>
          </span>
        )}
      </span>
      {on && (
        <span
          aria-hidden
          className="flex items-center gap-1.5 text-small text-text-muted max-sm:hidden"
        >
          {text.open} <Glyph mirror icon={ArrowElbowDownLeftIcon} size={15} />
        </span>
      )}
    </>
  );
  if (to === undefined) {
    return (
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- The field has the focus and the keys.
      <div {...props} role="option" aria-selected={on} onClick={onChosen}>
        {inside}
      </div>
    );
  }
  return (
    <Link
      {...{ ...props, to, state }}
      replace={isStep}
      // A new tab leaves the window open, to open more than one.
      onClick={({ metaKey, ctrlKey, shiftKey }) => !(metaKey || ctrlKey || shiftKey) && onChosen()}
    >
      {inside}
    </Link>
  );
}

function Marked({ text, marks }: { text: string; marks: FindAnythingProps['marks'] }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const [start, end] of marks?.(text) ?? []) {
    parts.push(
      text.slice(from, start),
      <mark
        key={start}
        className="bg-transparent font-bold text-inherit underline decoration-link decoration-2 underline-offset-[3px]"
      >
        {text.slice(start, end)}
      </mark>,
    );
    from = end;
  }
  return (
    <>
      {parts}
      {text.slice(from)}
    </>
  );
}

/** Opens `FindAnything` from the top bar. Give it the key too, such as ⌘K. */
export function FindButton({
  keys,
  ...props
}: { keys: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'>) {
  const text = useText();
  return (
    <button
      type="button"
      {...props}
      aria-haspopup="dialog"
      className="flex h-9 items-center gap-2.5 rounded-control bg-wine-deep px-3 text-petal hover:text-white lg:w-[220px]"
    >
      <Glyph icon={MagnifyingGlassIcon} size={17} />
      <span className="grow text-start text-[14.5px] max-lg:sr-only">{text.findAnything}</span>
      <span aria-hidden className="max-lg:hidden">
        <Key>
          <bdi dir="ltr">{keys}</bdi>
        </Key>
      </span>
    </button>
  );
}

/** The same on a phone, at the top of the menu. It looks like a field, and opens the search. */
export function FindField({ onClick }: { onClick: () => void }) {
  const text = useText();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onClick}
      className="flex h-11 w-full items-center gap-2.5 rounded-control border border-control-border px-3 text-start text-base text-text-muted"
    >
      <Glyph icon={MagnifyingGlassIcon} size={18} className="text-link" />
      {text.findAnything}
    </button>
  );
}
