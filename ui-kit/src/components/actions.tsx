import { CaretDownIcon, CircleNotchIcon, XIcon } from '@phosphor-icons/react';
import { useState, type ComponentProps, type FocusEvent, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';

import { cx, Glyph, type Icon } from './base.tsx';
import { useText } from './language.tsx';
import { Menu, type MenuItem } from './menus.tsx';

const button =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold whitespace-nowrap no-underline forced-colors:border';

const kinds = {
  main: 'bg-action text-on-action hover:bg-action-hover active:bg-action-pressed',
  second:
    'text-text shadow-[inset_0_0_0_1px_var(--color-edge)] hover:bg-surface-tint hover:shadow-[inset_0_0_0_1px_var(--color-control-border)] active:bg-surface-strong',
  quiet: 'text-link hover:bg-quiet-hover active:bg-quiet-pressed',
  danger: 'bg-danger-fill text-white hover:bg-danger-hover active:bg-danger-pressed',
};

const sizes = {
  small: 'h-8 px-[11px] text-[13.5px]',
  normal: 'h-[38px] px-[15px] text-body max-sm:h-11 max-sm:text-[15px]',
  large: 'h-[46px] px-5 text-base',
};

const off = 'cursor-default text-disabled-text';

/**
 * A button that switches off while it has the focus, such as Save once it is saved, would throw the
 * focus away: a keyboard or a screen reader starts at the top of the page again. So it only says that
 * it is off, and does nothing, until the focus goes somewhere else.
 */
function useStaysReachable(props: ComponentProps<'button'>): ComponentProps<'button'> {
  const [focused, setFocused] = useState(false);
  const waits = props.disabled && focused;
  return {
    ...props,
    ...(waits && {
      disabled: false,
      'aria-disabled': true,
      onClick: (event) => event.preventDefault(),
    }),
    onFocus: (event) => {
      setFocused(true);
      props.onFocus?.(event);
    },
    onBlur: (event) => {
      setFocused(false);
      props.onBlur?.(event);
    },
  };
}

/** Goes around buttons that go away once they are used, and keeps the focus where they were. */
export function KeepPlace({ show, children }: { show: boolean; children: ReactNode }) {
  const [focused, setFocused] = useState(false);
  if (!show) {
    return focused ? (
      <span
        ref={(place) => place?.focus({ preventScroll: true })}
        tabIndex={-1}
        className="sr-only"
        onBlur={() => setFocused(false)}
      />
    ) : null;
  }
  return (
    <div
      className="contents"
      onFocus={() => setFocused(true)}
      onBlur={({ currentTarget, relatedTarget }: FocusEvent) =>
        setFocused(currentTarget.contains(relatedTarget as Node | null))
      }
    >
      {children}
    </div>
  );
}

export interface ButtonProps extends ComponentProps<'button'> {
  /** main: what you came to do, one per screen. danger: only inside a dialog. */
  kind?: 'main' | 'second' | 'quiet' | 'danger';
  size?: 'small' | 'normal' | 'large';
  icon?: Icon;
  /** Shows a turning icon and ignores clicks while something is being done. */
  busy?: boolean;
  /** Makes it a link to another screen, such as `/contacts`. */
  to?: string;
}

export function Button({
  kind = 'main',
  size = 'normal',
  icon,
  busy,
  to,
  className,
  children,
  ...props
}: ButtonProps) {
  const { disabled } = props;
  const reachable = useStaysReachable(props);
  const look = cx(
    button,
    sizes[size],
    disabled ? cx(off, kind !== 'quiet' && 'bg-surface-strong') : kinds[kind],
    className,
  );
  const inside = (
    <>
      {busy ? (
        <Glyph icon={CircleNotchIcon} size={17} className="animate-spin" />
      ) : (
        icon && <Glyph icon={icon} size={17} />
      )}
      {children}
    </>
  );
  if (to) {
    return (
      <Link
        to={to}
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        className={look}
      >
        {inside}
      </Link>
    );
  }
  return (
    // eslint-disable-next-line react/button-has-type -- Whoever uses it gives the type.
    <button
      {...reachable}
      aria-busy={busy || undefined}
      onClick={busy ? (event) => event.preventDefault() : reachable.onClick}
      className={look}
    >
      {inside}
    </button>
  );
}

export interface IconButtonProps extends ComponentProps<'button'> {
  icon: Icon;
  /** Says what the button does. Shown when you point at it, and read aloud. */
  label: string;
  /** The keys that do the same, as in `⌘B`. Shown after the label. Say them in `aria-keyshortcuts` too. */
  keys?: string;
  /** With a border, for a button that stands alone. */
  outlined?: boolean;
  /** For an arrow: turns it around where people read from right to left. */
  mirror?: boolean;
  /** Makes it a link to another screen. It is marked there, and on the screens below it. */
  to?: string;
}

export function IconButton({
  to,
  icon,
  label,
  keys,
  outlined,
  mirror,
  className,
  ...props
}: IconButtonProps) {
  const reachable = useStaysReachable(props);
  const look = cx(
    button,
    'group/tip relative size-[38px] max-sm:size-11',
    props.disabled
      ? off
      : outlined
        ? kinds.second
        : 'hover:bg-surface-strong active:bg-quiet-pressed',
    className,
  );
  const inside = (
    <>
      <Glyph icon={icon} mirror={mirror} />
      <TipText>
        {label}
        {keys && <bdi className="ms-2 opacity-75">{keys}</bdi>}
      </TipText>
    </>
  );
  if (to) {
    return (
      <NavLink
        to={to}
        aria-label={label}
        className={cx(look, 'text-text aria-[current=page]:bg-surface-strong')}
      >
        {inside}
      </NavLink>
    );
  }
  return (
    <button type="button" {...reachable} aria-label={label} className={look}>
      {inside}
    </button>
  );
}

/**
 * The small dark label under a button. Not on a touch screen: there the focus often goes to a button by
 * itself, such as in a dialog that opens, and the label would stay in front of what is below it.
 */
export function TipText({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="absolute top-full left-1/2 z-10 mt-2 hidden w-max max-w-56 -translate-x-1/2 animate-[appear_0.15s_0.3s_both] rounded-md bg-toast px-2.5 py-1.5 text-start text-small font-medium whitespace-normal text-white group-hover/tip:block before:absolute before:inset-x-0 before:-top-2 before:h-2 in-data-[tips=off]:hidden! pointer-fine:group-focus-visible/tip:block"
    >
      {children}
    </span>
  );
}

export interface SplitButtonProps extends Omit<ButtonProps, 'to' | 'size' | 'kind'> {
  /** The variants behind the arrow. */
  items: MenuItem[];
  /** What the arrow does, for screen readers. */
  moreLabel?: string;
}

export function SplitButton({ items, moreLabel, children, ...props }: SplitButtonProps) {
  const text = useText();
  return (
    <span className="inline-flex gap-px">
      <Button {...props} className="rounded-e-none">
        {children}
      </Button>
      <Menu
        items={items}
        align="end"
        trigger={(open) => (
          <button
            type="button"
            aria-label={moreLabel ?? text.moreWays}
            {...open}
            className={cx(button, kinds.main, 'rounded-s-none px-[11px]')}
          >
            <Glyph icon={CaretDownIcon} size={15} />
          </button>
        )}
      />
    </span>
  );
}

export interface SegmentedProps<T extends string> {
  /** Says what you are choosing. Not visible, but read aloud. */
  label: string;
  options: { value: T; label: string; icon?: Icon }[];
  value: T;
  onChange: (value: T) => void;
  /** Shows the label of an icon only when someone points at it. For icons that everyone knows. */
  iconsOnly?: boolean;
}

/** One of a few, to switch how you look at something. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  iconsOnly,
}: SegmentedProps<T>) {
  return (
    <span
      role="group"
      aria-label={label}
      className={cx(
        'inline-flex max-w-full flex-wrap rounded-[9px] bg-surface-strong p-[3px]',
        iconsOnly ? 'w-52' : 'w-fit',
      )}
    >
      {options.map((option) => {
        const on = option.value === value;
        // By day, only the line makes it stand out enough from the choices next to it.
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            aria-label={iconsOnly ? option.label : undefined}
            onClick={() => onChange(option.value)}
            className={cx(
              'group/tip relative flex h-8 items-center gap-2 rounded-[7px] whitespace-nowrap max-sm:h-10',
              iconsOnly ? 'min-w-8 grow justify-center' : 'px-4',
              on
                ? 'bg-[light-dark(#fff,#fbefec)] font-semibold text-ink shadow-[0_0_0_1px_light-dark(var(--color-control-border),transparent),0_1px_3px_rgb(42_7_24/0.22)] forced-colors:border'
                : 'font-medium',
            )}
          >
            {option.icon && <Glyph icon={option.icon} size={iconsOnly ? 18 : 16} />}
            {iconsOnly ? <TipText>{option.label}</TipText> : option.label}
          </button>
        );
      })}
    </span>
  );
}

export interface BulkBarProps {
  /** Such as "3 people selected". */
  label: string;
  /** Buttons for what you can do with the selection. */
  children: ReactNode;
  onClose: () => void;
}

/** Appears at the bottom of a list once something in it is selected. */
export function BulkBar({ label, children, onClose }: BulkBarProps) {
  const text = useText();
  return (
    <div
      role="region"
      aria-label={label}
      data-surface="wine"
      data-sticky
      // On a phone it stays above the `TabBar`.
      className="sticky bottom-6 z-10 mx-auto flex w-max max-w-full flex-wrap items-center gap-1 rounded-float py-2 ps-[18px] pe-2 shadow-float max-sm:bottom-[calc(72px+max(16px,env(safe-area-inset-bottom)))] max-sm:in-data-keyboard:bottom-3"
    >
      <span role="status" className="me-3 text-[15px] font-semibold">
        {label}
      </span>
      {children}
      <IconButton icon={XIcon} label={text.clearSelection} onClick={onClose} />
    </div>
  );
}

/** A link inside a sentence. */
export interface TextLinkProps extends ComponentProps<typeof Link> {
  /** On its own, so not in a sentence. The line under it only shows when you point at it. */
  alone?: boolean;
}

export function TextLink({ alone, ...props }: TextLinkProps) {
  return (
    <Link
      {...props}
      className={cx(
        'font-semibold underline-offset-3',
        alone ? 'no-underline hover:underline' : 'underline',
        !props.className?.includes('text-text') && 'text-link hover:text-action-hover',
        props.className,
      )}
    />
  );
}
