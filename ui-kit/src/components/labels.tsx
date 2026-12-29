import {
  CheckIcon,
  ClockIcon,
  PencilSimpleIcon,
  PlayIcon,
  ProhibitIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { cx, Glyph, type Icon, type Tone } from './base.tsx';
import { useLanguage, useText } from './language.tsx';
import { sure } from './sure.ts';

const avatarColours = ['#f6c9c2', '#f0d9b0', '#c9ddcf', '#dccfe8', '#f3c6d8', '#e3d3c6'];

/** Someone's first letters in a circle. The same person always gets the same colour. */
export function Avatar({
  name,
  size = 36,
  off,
}: {
  name: string;
  size?: number;
  /** For someone who can no longer sign in. */ off?: boolean;
}) {
  const words = name.trim().split(/\s+/);
  const letters = [...(words[0] ?? '')]
    .slice(0, 1)
    .concat(words.length > 1 ? [...sure(words.at(-1))].slice(0, 1) : []);
  const hash = [...name].reduce((sum, letter) => (sum * 31 + sure(letter.codePointAt(0))) >>> 0, 7);
  return (
    <span
      aria-hidden
      // Not as text, so a button with a picture and a name in it is only called by that name.
      data-letters={letters.join('')}
      className="inline-grid shrink-0 place-items-center rounded-full leading-none font-bold text-ink uppercase before:content-[attr(data-letters)]"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.37),
        background: off ? '#dfdadc' : avatarColours[hash % avatarColours.length],
      }}
    />
  );
}

/** Someone's picture and name, with one line about them. */
export function Person({
  name,
  note,
  detail,
  size = 40,
  off,
}: {
  name: string;
  /** Right behind the name, such as "(you)". */
  note?: string;
  detail?: ReactNode;
  size?: number;
  off?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar name={name} size={size} off={off} />
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold">
          <bdi>{name}</bdi>
          {note && <span className="font-normal text-text-muted"> {note}</span>}
        </span>
        {detail && (
          <span className="block truncate text-small text-text-muted">
            <bdi>{detail}</bdi>
          </span>
        )}
      </span>
    </span>
  );
}

/** How many people, such as "148 waiting". Fully round, because it is about people. */
export function PeoplePill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-surface-strong ps-2 pe-2.5 text-small font-semibold whitespace-nowrap">
      <span className="size-[7px] rounded-full bg-link" />
      {children}
    </span>
  );
}

/** One person inside a field or a sentence. */
export function PersonChip({ name, onRemove }: { name: string; onRemove?: () => void }) {
  const text = useText();
  return (
    <span
      className={cx(
        'inline-flex h-8 items-center gap-2 rounded-full bg-surface-strong ps-[3px] text-[13.5px] font-semibold whitespace-nowrap',
        onRemove ? 'pe-1' : 'pe-3',
      )}
    >
      <Avatar name={name} size={26} />
      <bdi>{name}</bdi>
      {onRemove && (
        <RemoveButton
          label={text.remove(name)}
          onClick={onRemove}
          className="-mx-px rounded-full"
        />
      )}
    </span>
  );
}

export interface StatusProps {
  tone: Tone | 'live' | 'draft';
  /** Replaces the usual icon of this tone. */
  icon?: Icon;
  /** With a background. Use it for a status that stands alone, never for a whole column. */
  filled?: boolean;
  children: ReactNode;
}

const statusIcons = {
  live: PlayIcon,
  draft: PencilSimpleIcon,
  good: CheckIcon,
  wait: ClockIcon,
  bad: WarningIcon,
  quiet: ProhibitIcon,
};

const statusText = {
  live: 'text-success',
  draft: 'text-text-muted',
  good: 'text-success',
  wait: 'text-warning',
  bad: 'text-danger',
  quiet: 'text-text-muted',
};

const statusFill = {
  live: 'bg-[light-dark(#4a0d2b,#fbefec)] text-[light-dark(#fbefec,#2a0718)]',
  draft: 'shadow-[inset_0_0_0_1px_var(--color-edge)]',
  good: 'bg-success-tint text-on-success-tint',
  wait: 'bg-warning-tint text-on-warning-tint',
  bad: 'bg-danger-tint text-on-danger-tint',
  quiet: 'bg-surface-strong',
};

/** How something is doing: always an icon and a word. */
export function Status({ tone, icon, filled, children }: StatusProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 align-middle text-small font-semibold whitespace-nowrap',
        filled ? cx('h-[26px] rounded-[6px] ps-2 pe-2.5', statusFill[tone]) : statusText[tone],
      )}
    >
      <Glyph icon={icon ?? statusIcons[tone]} size={filled ? 14 : 15} />
      {children}
    </span>
  );
}

/** A word someone put on a contact. One colour for all, so it never looks like a status. */
export function Tag({
  children,
  onRemove,
  change,
  wrap,
}: {
  children: string;
  onRemove?: () => void;
  /** In a list of what changed. Says it to a screen reader too. */
  change?: 'added' | 'removed';
  /** Shows all of a long name, on more lines when it has to. */
  wrap?: boolean;
}) {
  const text = useText();
  return (
    <span
      className={cx(
        'inline-flex items-center gap-0.5 rounded-tag ps-2 text-[12.5px] font-medium',
        change === 'removed'
          ? 'text-text-muted line-through shadow-[inset_0_0_0_1px_var(--color-edge)]'
          : 'bg-surface-strong',
        wrap
          ? 'min-h-[22px] max-w-full py-0.5 leading-[18px] wrap-anywhere'
          : cx('whitespace-nowrap', onRemove ? 'h-[26px]' : 'h-[22px]'),
        onRemove ? 'pe-0.5' : 'pe-2',
      )}
    >
      <bdi aria-hidden={change && true}>{children}</bdi>
      {change && <span className="sr-only">{text[change](children)}</span>}
      {onRemove && (
        <RemoveButton label={text.remove(children)} onClick={onRemove} className="-mx-px" />
      )}
    </span>
  );
}

/** Points at something new or says where it comes from, such as "Plugin". */
export function Label({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-[22px] items-center rounded-tag px-2 text-[12.5px] font-medium whitespace-nowrap shadow-[inset_0_0_0_1px_var(--color-edge)]">
      {children}
    </span>
  );
}

/** A filter that is on. */
export function FilterChip({
  field,
  children,
  onRemove,
}: {
  /** What is filtered, such as "City". */ field: string;
  children: ReactNode;
  onRemove: () => void;
}) {
  const text = useText();
  return (
    <span className="inline-flex h-[38px] items-center gap-1.5 rounded-control bg-selected ps-[13px] pe-1 whitespace-nowrap shadow-[inset_0_0_0_1px_light-dark(#ddbecb,#8d5a6f)] max-sm:h-11">
      <b className="font-semibold">{field}</b>
      <bdi>{children}</bdi>
      <RemoveButton
        label={text.removeFilter(field)}
        onClick={onRemove}
        size={30}
        className="text-link"
      />
    </span>
  );
}

/** How many there are behind a tab or a menu item. */
export function Count({ children, on }: { children: number; on?: boolean }) {
  const { number } = useLanguage();
  return (
    <span
      className={cx(
        'inline-flex h-5 items-center rounded-tag px-1.5 text-[12.5px] font-semibold',
        on ? 'bg-action text-on-action' : 'bg-surface-strong',
      )}
    >
      {number(children)}
    </span>
  );
}

/** A key on the keyboard. */
export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 items-center rounded-[4px] bg-surface-strong px-1.5 font-sans text-xs font-semibold text-text-muted">
      {children}
    </kbd>
  );
}

/** How active someone was, one dot per week, oldest first. 0 is nothing, 3 is a lot. */
export function Activity({ weeks }: { weeks: number[] }) {
  const text = useText();
  const active = weeks.filter((week) => week > 0).length;
  return (
    <svg
      role="img"
      aria-label={text.activeWeeks(active, weeks.length)}
      width={weeks.length * 10.5}
      height="14"
      className="shrink-0 rtl:-scale-x-100"
    >
      {weeks.map((week, index) => (
        <circle
          // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
          key={index}
          cx={index * 10.5 + 5.25}
          cy="7"
          r={[1.4, 3, 4.2, 5.2][Math.max(0, Math.min(3, Math.round(week)))]}
          className={week > 0 ? 'fill-link' : 'fill-control-border'}
        />
      ))}
    </svg>
  );
}

function RemoveButton({
  label,
  onClick,
  size = 24,
  className,
}: {
  label: string;
  onClick: () => void;
  size?: number;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cx('grid place-items-center rounded-[4px] hover:bg-quiet-pressed', className)}
      style={{ width: size, height: size }}
    >
      <Glyph icon={XIcon} size={12} />
    </button>
  );
}
