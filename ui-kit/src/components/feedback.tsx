import {
  CheckIcon,
  CircleNotchIcon,
  InfoIcon,
  LockSimpleIcon,
  WarningIcon,
  WarningOctagonIcon,
  XIcon,
} from '@phosphor-icons/react';
import { use, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { Button } from './actions.tsx';
import { cx, Glyph, IconTile, type Icon } from './base.tsx';
import { Dot } from './dot.tsx';
import { Avatar } from './labels.tsx';
import { useLanguage, useText } from './language.tsx';
import { DotContext } from './show-dot.ts';
import { sure } from './sure.ts';
import { useNewest } from './use-newest.ts';

export interface NoticeProps {
  tone?: 'info' | 'good' | 'wait' | 'bad';
  title?: string;
  children?: ReactNode;
  /** One small button. */
  action?: ReactNode;
  /** Puts the text on its own line, under the title. */
  stacked?: boolean;
  /** Replaces the usual icon of this tone. */
  icon?: Icon;
}

const notices = {
  info: { look: 'bg-surface-tint', icon: InfoIcon },
  good: { look: 'bg-success-tint text-on-success-tint', icon: CheckIcon },
  wait: { look: 'bg-warning-tint text-on-warning-tint', icon: WarningIcon },
  bad: { look: 'bg-danger-tint text-on-danger-tint', icon: WarningOctagonIcon },
};

/** Stays on the screen as long as it is true. For news about something you just did, use toast(). */
export function Notice({ tone = 'info', title, children, action, stacked, icon }: NoticeProps) {
  const { look, icon: usual } = notices[tone];
  return (
    <div
      role={tone === 'bad' ? 'alert' : undefined}
      className={cx('flex items-start gap-3 rounded-card px-4 py-3.5', look)}
    >
      <Glyph icon={icon ?? usual} size={19} className={tone === 'info' ? 'text-link' : ''} />
      <div className="min-w-0 grow">
        {title && <b className={cx('font-semibold', stacked && 'block text-[15px]')}>{title} </b>}
        {children}
      </div>
      {action && (
        <span data-surface="white" className="-my-1.5 rounded-control">
          {action}
        </span>
      )}
    </div>
  );
}

export interface EmptyProps {
  /** Give one with `dot` too, for who does not want to see Dot. */
  icon?: Icon;
  /**
   * Shows Dot in the place of the icon, unless that is off. Only for a list where nothing was made yet,
   * or with `look` for something that is deleted.
   */
  dot?: boolean | 'look';
  title: string;
  /** Says what will be here, or what to do. */
  children?: ReactNode;
  /** One button that makes the first one. */
  action?: ReactNode;
}

/** What a list shows when there is nothing in it. */
export function Empty({ icon, dot, title, children, action }: EmptyProps) {
  const showsDot = use(DotContext) && dot;
  return (
    <div className="flex flex-col items-center gap-1 rounded-card bg-surface-tint px-6 py-12 text-center">
      {showsDot ? (
        <Dot pose={dot === 'look' ? 'look' : 'call'} className="mb-3 w-[170px]" />
      ) : (
        icon && (
          <span className="mb-3">
            <IconTile icon={icon} size={46} />
          </span>
        )
      )}
      <h2 className="text-subheading font-semibold">{title}</h2>
      {children && (
        <p className="max-w-sm text-[15px] leading-[22px] text-text-muted">{children}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** How far something is. */
export function Progress({
  label,
  value,
  max,
  detail,
}: {
  label: string;
  value: number;
  max: number;
  detail?: ReactNode;
}) {
  const text = useText();
  const { number } = useLanguage();
  return (
    <div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        className="h-2.5 overflow-hidden rounded-[3px] bg-surface-strong forced-colors:border"
      >
        <div
          className="h-full bg-link transition-[width] forced-colors:bg-[Highlight]"
          style={{ width: `${(100 * value) / max}%` }}
        />
      </div>
      <p className="mt-2 flex justify-between gap-4">
        <b className="font-semibold">{text.outOf(number(value), number(max))}</b>
        {detail && <span className="text-text-muted">{detail}</span>}
      </p>
    </div>
  );
}

/**
 * Grey shapes in the place of what is still loading. Shows up only after a moment, so fast screens
 * stay calm.
 */
export function Loading({
  lines = 3,
  kind = 'text',
}: {
  lines?: number;
  /** What will be there. */ kind?: 'text' | 'list' | 'form';
}) {
  const text = useText();
  const bar = 'rounded-tag bg-surface-strong forced-colors:border';
  return (
    <div
      role="status"
      className={cx(
        'flex animate-[appear_0.2s_0.3s_both] flex-col',
        kind === 'text' ? 'gap-3' : 'gap-5',
        kind === 'form' && 'max-w-lg',
      )}
    >
      <span className="sr-only">{text.loading}</span>
      {Array.from({ length: lines }, (_, index) => {
        const width = `${sure([92, 78, 85, 60][index % 4]) / (kind === 'text' ? 1 : 2)}%`;
        if (kind === 'form') {
          return (
            <span key={index} className="flex flex-col gap-1.5">
              <span className={cx(bar, 'h-3.5 w-28')} />
              <span className={cx(bar, 'h-10 rounded-control')} />
            </span>
          );
        }
        if (kind === 'list') {
          return (
            <span key={index} className="flex items-center gap-3.5">
              <span className={cx(bar, 'size-[38px] rounded-[9px]')} />
              <span className="flex grow flex-col gap-2">
                <span className={cx(bar, 'h-3.5')} style={{ width }} />
                <span className={cx(bar, 'h-3 w-1/4')} />
              </span>
            </span>
          );
        }
        return <span key={index} className={cx(bar, 'h-4')} style={{ width }} />;
      })}
    </div>
  );
}

/** What a list or a form shows when it could not be loaded. */
export function Failed({
  title,
  children,
  onRetry,
}: {
  title?: string;
  /** What went wrong and what to do. */ children?: ReactNode;
  onRetry?: () => void;
}) {
  const text = useText();
  return (
    <div role="alert">
      <Empty
        icon={WarningOctagonIcon}
        title={title ?? text.failedTitle}
        action={onRetry && <Button onClick={onRetry}>{text.tryAgain}</Button>}
      >
        {children ?? text.failedText}
      </Empty>
    </div>
  );
}

/** What someone sees who may not open this. */
export function NoAccess({
  title,
  children,
  action,
}: {
  title?: string;
  /** Who can help. */ children?: ReactNode;
  action?: ReactNode;
}) {
  const text = useText();
  return (
    <Empty icon={LockSimpleIcon} title={title ?? text.noAccessTitle} action={action}>
      {children ?? text.noAccessText}
    </Empty>
  );
}

export interface ContentProps<T> {
  state: 'loading' | 'failed' | 'no-access' | 'empty' | 'ready';
  /** What was loaded. */
  data?: T;
  /** What is inside, so that loading already looks like it. */
  kind?: 'text' | 'list' | 'form';
  /** Usually an `Empty` with a button that makes the first one. */
  empty?: ReactNode;
  /** What went wrong, in words that help. */
  problem?: ReactNode;
  /** Vocator itself did not answer. It then says so, instead of `problem`. */
  offline?: boolean;
  /** Loads it again. */
  onRetry?: () => void;
  /** The list or the form. It is only called once everything is there. */
  children: (data: T) => ReactNode;
}

/**
 * Goes around a list or a form that has to be loaded, and shows what is going on until it is
 * there. `useApi` in the plugin kit gives it `state`, `data` and `onRetry`.
 */
export function Content<T>({
  state,
  data,
  kind = 'list',
  empty,
  problem,
  offline,
  onRetry,
  children,
}: ContentProps<T>) {
  const text = useText();
  const frame = useRef<HTMLDivElement>(null);

  function retry() {
    // The button goes away, so the keyboard waits here for what comes.
    frame.current?.focus();
    onRetry?.();
  }

  return (
    <div
      ref={frame}
      tabIndex={-1}
      aria-busy={state === 'loading'}
      className="min-w-0 rounded-control outline-offset-4"
    >
      {state === 'loading' && <Loading kind={kind} />}
      {state === 'failed' && (
        <Failed title={offline ? text.offlineTitle : undefined} onRetry={onRetry && retry}>
          {offline ? text.offlineText : problem}
        </Failed>
      )}
      {state === 'no-access' && <NoAccess />}
      {state === 'empty' && (empty ?? <Empty title={text.emptyTitle} />)}
      {state === 'ready' && children(data as T)}
    </div>
  );
}

export interface ToastOptions {
  kind?: 'done' | 'info' | 'wait' | 'failed' | 'busy';
  title: string;
  detail?: string;
  /** Shows this person's letters instead of an icon. */
  person?: string;
  /** One thing to do, such as Undo. */
  action?: { label: string; onClick: () => void };
  /** For `busy`: how far it is, from 0 to 1. */
  progress?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

/** How many are on the screen at once. The others wait. */
const shown = 3;

/** After this it goes away by itself. What went wrong and what is busy stays. */
const secondsOf = ({ kind, action }: ToastOptions) =>
  kind === 'done' || kind === 'info' || !kind ? (action ? 10 : 5) : undefined;

let toasts: ToastItem[] = [];
let lastId = 0;
const listeners = new Set<() => void>();

function setToasts(next: ToastItem[]) {
  toasts = next;
  listeners.forEach((listener) => listener());
}

/**
 * Shows short news in the corner. Returns functions to change it or take it away:
 *
 *   const news = toast({ kind: 'busy', title: 'Adding contacts' })
 *   news.update({ kind: 'done', title: '2,310 contacts added' })
 */
export function toast(options: ToastOptions) {
  const id = ++lastId;
  // Newer news takes the place of the oldest that goes away by itself.
  const old = toasts.length < shown ? undefined : toasts.find((item) => secondsOf(item));
  setToasts([...toasts.filter((item) => item !== old), { id, ...options }]);
  return {
    update: (next: ToastOptions) =>
      setToasts(toasts.map((item) => (item.id === id ? { id, ...next } : item))),
    close: () => setToasts(toasts.filter((item) => item.id !== id)),
  };
}

/** Vocator shows this once, around all screens. Plugins only call toast(). */
export function Toasts() {
  const text = useText();
  const items = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => toasts,
  );
  const cameFrom = useRef<HTMLElement>(null);
  return (
    <div
      role="region"
      aria-label={text.news}
      aria-live="polite"
      onFocus={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) {
          cameFrom.current = relatedTarget as HTMLElement;
        }
      }}
      className="pointer-events-none fixed start-6 bottom-6 z-50 flex flex-col gap-2 max-sm:inset-x-3 max-sm:bottom-[90px]"
    >
      {items.slice(0, shown).map((item) => (
        <Toast
          key={item.id}
          {...item}
          timed
          onClose={() => {
            if (document.activeElement?.closest('[data-toast]')) {
              cameFrom.current?.focus();
            }
            setToasts(toasts.filter((other) => other.id !== item.id));
          }}
        />
      ))}
    </div>
  );
}

const toastIcons = {
  done: CheckIcon,
  info: InfoIcon,
  wait: WarningIcon,
  failed: WarningOctagonIcon,
  busy: CircleNotchIcon,
};
const toastColours = {
  done: 'text-[#9cdccb] in-data-[on-wine]:bg-success-tint in-data-[on-wine]:text-on-success-tint',
  info: 'text-petal in-data-[on-wine]:bg-surface-strong in-data-[on-wine]:text-link',
  wait: 'text-[#f3c878] in-data-[on-wine]:bg-warning-tint in-data-[on-wine]:text-on-warning-tint',
  failed:
    'text-[light-dark(#ffb59c,#ff7b84)] in-data-[on-wine]:bg-danger-tint in-data-[on-wine]:text-on-danger-tint',
  busy: 'text-petal in-data-[on-wine]:bg-surface-strong in-data-[on-wine]:text-link',
};

export interface ToastProps extends ToastOptions {
  onClose: () => void;
  /** Lets it go away by itself, unless it asks for something. */
  timed?: boolean;
  /** White, for a page on wine. Found out by itself when left out. */
  onWine?: boolean;
}

/** One toast. Use toast() instead, unless you are drawing an example. */
export function Toast({
  kind = 'done',
  title,
  detail,
  person,
  action,
  progress,
  onClose,
  timed,
  onWine,
}: ToastProps) {
  const text = useText();
  const seconds = secondsOf({ kind, title, action });
  const [wine] = useState(() => onWine ?? !!document.querySelector('[data-page=wine]'));
  // Nobody has to be fast: the time stands still while someone is at it, or in another tab.
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [away, setAway] = useState(() => document.hidden);
  const paused = pointed || focused || away;
  const [calm] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const left = useRef(0);
  const close = useNewest(onClose);

  useEffect(() => {
    const look = () => setAway(document.hidden);
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  useEffect(() => {
    left.current = (seconds ?? 0) * 1000;
  }, [seconds]);

  useEffect(() => {
    if (!timed || !seconds || paused) {
      return;
    }
    const started = Date.now();
    const timer = setTimeout(() => close.current(), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [timed, seconds, paused, close]);

  return (
    <div
      data-toast
      data-surface={wine ? 'white' : undefined}
      data-on-wine={wine || undefined}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cx(
        'pointer-events-auto relative flex w-[348px] max-w-full items-start gap-3 overflow-hidden rounded-card py-[13px] ps-3.5 pe-2 shadow-float motion-safe:animate-[rise_0.16s_ease-out] max-sm:w-full',
        wine ? 'bg-float' : 'bg-toast text-white',
      )}
    >
      {person ? (
        <Avatar name={person} size={34} />
      ) : (
        <span
          className={cx(
            'grid size-[34px] shrink-0 place-items-center rounded-lg bg-white/10',
            toastColours[kind],
          )}
        >
          <Glyph icon={toastIcons[kind]} className={kind === 'busy' ? 'animate-spin' : ''} />
        </span>
      )}
      <div className={cx('min-w-0 grow', !detail && 'pt-[7px]')}>
        <p className="font-semibold">
          <bdi>{title}</bdi>
        </p>
        {detail && (
          <p className={cx('mt-px text-small', wine ? 'text-text-muted' : 'text-[#e6cdd5]')}>
            {detail}
          </p>
        )}
        {action && detail && <ToastAction {...action} onClose={onClose} below />}
      </div>
      {action && !detail && <ToastAction {...action} onClose={onClose} />}
      <button
        type="button"
        aria-label={text.close}
        onClick={onClose}
        className={cx(
          'grid h-[34px] w-8 shrink-0 place-items-center rounded-md',
          wine ? 'hover:bg-surface-strong' : 'outline-white hover:bg-white/10',
        )}
      >
        <Glyph icon={XIcon} size={14} />
      </button>
      {progress !== undefined ? (
        <span
          className={cx(
            'absolute start-0 bottom-0 h-[3px] transition-[width]',
            wine ? 'bg-mulberry' : 'bg-petal',
          )}
          style={{ width: `${progress * 100}%` }}
        />
      ) : (
        seconds && (
          // How long it stays. With less motion, it only changes once in a second.
          <span
            data-time-left
            className={cx(
              'absolute start-0 bottom-0 h-[3px] w-full origin-left rtl:origin-right forced-colors:bg-[CanvasText]',
              wine ? 'bg-mulberry' : 'bg-petal',
            )}
            style={
              timed
                ? {
                    ['--stays' as string]: `${seconds}s`,
                    animation: `drain ${seconds}s ${calm ? `steps(${seconds})` : 'linear'} forwards`,
                    animationPlayState: paused ? 'paused' : 'running',
                  }
                : { width: '62%' }
            }
          />
        )
      )}
    </div>
  );
}

function ToastAction({
  label,
  onClick,
  onClose,
  below,
}: {
  label: string;
  onClick: () => void;
  onClose: () => void;
  below?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        onClick();
        onClose();
      }}
      className={cx(
        'shrink-0 font-bold text-petal underline underline-offset-3 outline-white in-data-[on-wine]:text-link',
        below ? 'mt-0.5 h-7' : 'h-[34px] px-1.5',
      )}
    >
      {label}
    </button>
  );
}
