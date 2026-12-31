import {
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CaretUpIcon,
  CheckIcon,
  CopyIcon,
} from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { Button, IconButton } from './actions.tsx';
import { cx, Glyph, IconTile, type Icon } from './base.tsx';
import { Checkbox } from './fields.tsx';
import { Avatar, Tag } from './labels.tsx';
import { useLanguage, useText } from './language.tsx';
import { sure } from './sure.ts';

export interface Column<T> {
  /** Unique, and what `sort` refers to. */
  id: string;
  title: string;
  /** Only reads the title aloud, for a column with nothing but buttons. */
  hideTitle?: boolean;
  cell: (row: T) => ReactNode;
  /** Numbers go right, so they line up. */
  align?: 'right';
  sortable?: boolean;
  /** Part of the width, such as `36%`. */
  width?: string;
  /** Leaves this column out on a phone. */
  hideOnPhone?: boolean;
}

export interface TableProps<T> {
  /** Says what is in the table, for screen readers. */
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowId: (row: T) => string;
  /** A short name for a row, such as the contact's name. */
  rowLabel?: (row: T) => string;
  /** The ids of the selected rows. Leave it out for a table without selection. */
  selected?: string[];
  onSelect?: (ids: string[]) => void;
  sort?: { id: string; down: boolean };
  onSort?: (sort: { id: string; down: boolean }) => void;
  /** Shown instead of rows, usually an `Empty`. */
  empty?: ReactNode;
  /** Higher rows, for people with their picture. */
  roomy?: boolean;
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
  const text = useText();
  const frame = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    if (!frame.current) {
      return;
    }
    const watcher = new ResizeObserver(([entry]) =>
      setScrolls(sure(entry).target.scrollWidth > sure(entry).target.clientWidth),
    );
    watcher.observe(frame.current);
    return () => watcher.disconnect();
  }, []);

  if (rows.length === 0 && empty) {
    return empty;
  }
  const all = selected?.length === rows.length && rows.length > 0;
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
              const sorted = sort?.id === column.id;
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
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = rowId(row);
            const on = selected?.includes(id);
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
                            ? sure(selected).filter((other) => other !== id)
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
                  );
                  return index === 0 ? (
                    <th key={column.id} scope="row" className={cx(look, 'font-normal')}>
                      {column.cell(row)}
                    </th>
                  ) : (
                    <td key={column.id} className={look}>
                      {column.cell(row)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Goes through a long list. */
export function Pages({
  page,
  pageSize,
  total,
  onPage,
}: {
  /** Counted from 1. */ page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const text = useText();
  const { number } = useLanguage();
  const last = Math.max(1, Math.ceil(total / pageSize));
  const from = Math.min(total, (page - 1) * pageSize + 1);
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
  );
}

/** What we know about one thing: a name and a value per line. */
export function Details({ items }: { items: { name: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line">
      {items.map((item, index) => (
        <div
          // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
          key={index}
          className="grid grid-cols-[minmax(110px,1fr)_2fr] items-center gap-3 py-2.5"
        >
          <dt className="text-text-muted">{item.name}</dt>
          <dd className="min-w-0 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface TimelineEvent {
  id: string;
  /** What happened, without who did it when `why` says so. */
  title: ReactNode;
  /** Always visible under the title, such as tags or a line of text. */
  detail?: ReactNode;
  /** Something small that came with it, such as "+5 Donor". At the end of the line, before the time. */
  labels?: string[];
  /** Such as "09:42". */
  time: string;
  icon?: Icon;
  /** Who did it, when the title says so. Shows their letters instead of an icon. */
  person?: string;
  /** Who did it or what caused it, in a place of its own. */
  why?: TimelineReason;
  /** What someone wrote, such as a note. Only the start of a long one shows, with a button for the rest. */
  text?: string;
  /** What people only see after they open it. The names of the buttons say what is in it. */
  fold?: { show: string; hide: string; content: ReactNode };
  /** Next to the time, such as an `IconButton` with a menu. */
  actions?: ReactNode;
}

/** A person with their letters, or something automatic with an icon. */
export type TimelineReason = {
  /** One more line, such as how many contacts changed at once. */
  detail?: ReactNode;
} & ({ person: string } | { icon: Icon; title: ReactNode });

/** So long that it never fits in the three lines that show. */
const isLong = (text = '') => text.length > 280 || text.split('\n').length > 3;

/** Whether there is something to open. For a button that opens everything. */
export const canOpen = ({ fold, text }: TimelineEvent) => Boolean(fold) || isLong(text);

/** What happened, newest first, under a heading per day. */
export function Timeline({
  days,
  heading: Heading = 'h3',
  open,
  onOpen,
}: {
  days: { title: string; events: TimelineEvent[] }[];
  /** `h2` right under the title of a screen, so no level is left out. */
  heading?: 'h2' | 'h3';
  /** The ids of what is open. Leave it out when nothing else opens or closes them. */
  open?: string[];
  onOpen?: (ids: string[]) => void;
}) {
  const [own, setOwn] = useState<string[]>([]);
  const ids = open ?? own;
  const change = onOpen ?? setOwn;
  // The reason has a column in a wide timeline. All days share it, so everything stays in line.
  const hasReasons = days.some(({ events }) => events.some(({ why }) => why));
  const hasLabels = days.some(({ events }) => events.some(({ labels }) => labels?.length));
  const wide = (names: string) => hasReasons && names;
  return (
    <div className="@container">
      <div
        className={cx(
          'flex flex-col gap-6',
          wide('@min-[640px]:grid @min-[640px]:gap-x-3'),
          wide(
            hasLabels
              ? '@min-[640px]:grid-cols-[32px_minmax(0,1fr)_minmax(0,190px)_fit-content(170px)_auto]'
              : '@min-[640px]:grid-cols-[32px_minmax(0,1fr)_minmax(0,210px)_auto]',
          ),
        )}
      >
        {days.map((day) => (
          <section
            key={day.title}
            className={cx(
              wide('@min-[640px]:col-span-full @min-[640px]:grid @min-[640px]:grid-cols-subgrid'),
            )}
          >
            <Heading className="sticky top-0 z-10 col-span-full mb-1 border-b border-line bg-surface py-1.5 font-semibold text-text-muted">
              {day.title}
            </Heading>
            <ol
              className={cx(
                wide('@min-[640px]:col-span-full @min-[640px]:grid @min-[640px]:grid-cols-subgrid'),
              )}
            >
              {day.events.map((event) => (
                <TimelineItem
                  key={event.id}
                  event={event}
                  wide={hasReasons}
                  hasLabels={hasLabels}
                  isOpen={ids.includes(event.id)}
                  onOpen={(isOpen) =>
                    change(isOpen ? [...ids, event.id] : ids.filter((id) => id !== event.id))
                  }
                />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

/** One event in the timeline, with the text and the changes that someone can open. */
function TimelineItem({
  event,
  wide,
  hasLabels,
  isOpen,
  onOpen,
}: {
  event: TimelineEvent;
  wide: boolean;
  /** Whether any line has them, so there is a column for them. */
  hasLabels: boolean;
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
}) {
  const words = useText();
  const id = useId();
  const { why, fold, text } = event;
  const [show, hide] = fold ? [fold.show, fold.hide] : [words.wholeText, words.lessText];
  const under = 'col-start-2 -col-end-1 min-w-0';
  const button = canOpen(event) && (
    <Button
      kind="quiet"
      size="small"
      type="button"
      className="-ms-[11px] mt-0.5"
      aria-expanded={isOpen}
      aria-controls={!fold || isOpen ? `${id}-more` : undefined}
      aria-describedby={`${id}-title`}
      onClick={() => onOpen(!isOpen)}
    >
      {isOpen ? hide : show}
      <Glyph icon={isOpen ? CaretUpIcon : CaretDownIcon} size={12} />
    </Button>
  );
  return (
    <li
      className={cx(
        'grid min-h-[50px] grid-cols-[32px_minmax(0,1fr)_auto] content-start gap-x-3 py-[9px]',
        // The heading of the day stays in view, so it may not cover what the keyboard is at.
        '[&_a]:scroll-mt-14 [&_button]:scroll-mt-14',
        wide && '@min-[640px]:col-span-full @min-[640px]:grid-cols-subgrid',
      )}
    >
      <span className="row-span-2 h-0">
        {event.person ? (
          <Avatar name={event.person} size={32} />
        ) : (
          event.icon && <IconTile icon={event.icon} size={32} />
        )}
      </span>
      <p id={`${id}-title`} className="min-w-0 pt-1.5 font-semibold break-words">
        {event.title}
      </p>
      {why && (
        <div
          className={cx(
            'col-start-2 row-start-2 min-w-0 pt-0.5 text-small',
            wide &&
              '@min-[640px]:col-start-3 @min-[640px]:row-span-2 @min-[640px]:row-start-1 @min-[640px]:pt-1.5',
          )}
        >
          <Reason why={why} />
        </div>
      )}
      <div
        className={cx(
          'col-start-3 row-start-1 flex items-start justify-end gap-1 pt-1.5',
          wide && (hasLabels ? '@min-[640px]:col-start-5' : '@min-[640px]:col-start-4'),
        )}
      >
        {/* As high as the first line, and before the time, so all times stay in one line. */}
        {event.actions && <div className="-my-2">{event.actions}</div>}
        <time className="text-small leading-5 whitespace-nowrap text-text-muted tabular-nums">
          {event.time}
        </time>
      </div>
      {event.labels && event.labels.length > 0 && (
        <div
          className={cx(
            'col-start-2 flex min-w-0 flex-wrap content-start gap-1 pt-1.5',
            wide &&
              '@min-[640px]:col-start-4 @min-[640px]:row-span-2 @min-[640px]:row-start-1 @min-[640px]:justify-end',
          )}
        >
          {event.labels.map((label, index) => (
            // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
            <Tag key={index} wrap>
              {label}
            </Tag>
          ))}
        </div>
      )}
      {(event.detail || (fold && !text)) && (
        <div className={cx(under, wide && '@min-[640px]:col-end-3 @min-[640px]:row-start-2')}>
          {event.detail && (
            <div className="pt-1 text-small break-words text-text-muted">{event.detail}</div>
          )}
          {!text && button}
        </div>
      )}
      {text && (
        <div className={under}>
          <p
            id={fold ? undefined : `${id}-more`}
            dir="auto"
            className="mt-2 max-w-[68ch] rounded-card bg-surface-tint px-3.5 py-2.5 text-[15px] leading-[22px] break-words whitespace-pre-line"
          >
            <span className={cx(isLong(text) && !isOpen && 'line-clamp-3')}>{text}</span>
          </p>
          {button}
        </div>
      )}
      {fold && isOpen && (
        <div id={`${id}-more`} className={cx(under, 'mt-1')}>
          {fold.content}
        </div>
      )}
    </li>
  );
}

function Reason({ why }: { why: TimelineReason }) {
  const words = useText();
  const isPerson = 'person' in why;
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="grid h-5 w-5 shrink-0 place-items-center text-text-muted">
        {isPerson ? <Avatar name={why.person} size={20} /> : <Glyph icon={why.icon} size={16} />}
      </span>
      <div className="min-w-0 leading-5 wrap-anywhere">
        <span className="sr-only">{isPerson ? words.by : words.reason} </span>
        <bdi>{isPerson ? why.person : why.title}</bdi>
        {why.detail && <div className="leading-[18px] text-text-muted">{why.detail}</div>}
      </div>
    </div>
  );
}

/** What changed, in a box: the name, what it is now and what it was. For in the `fold` of a timeline. */
export function Changes({
  items,
}: {
  items: { name: ReactNode; now?: ReactNode; before?: ReactNode }[];
}) {
  return (
    <dl className="@container rounded-card text-small shadow-[0_0_0_1px_var(--color-line)] forced-colors:border">
      {items.map(({ name, now, before }, index) => (
        <div
          // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
          key={index}
          className="grid gap-x-4 border-line px-3.5 py-2 not-first:border-t @min-[440px]:grid-cols-3"
        >
          <dt className="min-w-0 wrap-anywhere text-text-muted">{name}</dt>
          <dd className="min-w-0 font-medium wrap-anywhere">{now}</dd>
          {before && <dd className="min-w-0 wrap-anywhere text-text-muted">{before}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** One number that matters, with the word that says what it is. */
export function Figure({
  value,
  label,
  detail,
  to,
}: {
  value: string;
  label: string;
  detail?: ReactNode;
  to?: string;
}) {
  const inside = (
    <>
      <span className="block font-display text-[34px] leading-[38px] font-bold tracking-[-0.012em] text-text rtl:tracking-normal">
        {value}
      </span>
      <span className="block text-[15px] text-text-muted">{label}</span>
      {detail && <span className="mt-1.5 block">{detail}</span>}
    </>
  );
  return to ? (
    <Link to={to} className="block rounded-control no-underline">
      {inside}
    </Link>
  ) : (
    <div>{inside}</div>
  );
}

/** Something to copy exactly: a snippet, a key or an address. */
export function Code({
  children,
  label,
  stacked,
  lines,
}: {
  children: string;
  label?: string;
  /** With the button below it, where there is little room. */
  stacked?: boolean;
  /** Keeps every line on one line, and scrolls sideways. This is what a screen reader calls it. */
  lines?: string;
}) {
  const text = useText();
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(children);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div
      className={cx(
        'flex rounded-card bg-surface-tint py-2 ps-4 pe-2',
        stacked ? 'flex-col items-stretch *:last:self-end' : 'items-start gap-3',
      )}
    >
      <pre
        dir="ltr"
        // So the keyboard can scroll it.
        {...(lines && { tabIndex: 0, role: 'region', 'aria-label': lines })}
        className={cx(
          'min-w-0 grow overflow-x-auto py-2.5 font-mono text-small',
          lines ? 'whitespace-pre' : 'break-words whitespace-pre-wrap',
        )}
      >
        <code>{children}</code>
      </pre>
      <Button kind="quiet" icon={copied ? CheckIcon : CopyIcon} onClick={copy} type="button">
        <span aria-live="polite">{copied ? text.copied : (label ?? text.copy)}</span>
      </Button>
    </div>
  );
}
