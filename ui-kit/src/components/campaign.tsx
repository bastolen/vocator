import { ClockIcon, PlusIcon, WarningIcon, WarningOctagonIcon } from '@phosphor-icons/react';
import type { ComponentProps, ReactNode } from 'react';

import { cx, Glyph, type Icon } from './base.tsx';
import { useLanguage, useText } from './language.tsx';

export interface StepCardProps extends Omit<ComponentProps<'button'>, 'title' | 'children'> {
  icon: Icon;
  /** What kind of step it is, such as "Email". */
  kind: string;
  /** The name the user gave it. */
  title: string;
  /** When it happens, such as "After 2 days". Without it, it is right away. */
  when?: string;
  /** What came of it, such as "58% opened". Only in a live campaign. */
  result?: string;
  selected?: boolean;
  /** What is missing or wrong. It is read aloud, and the step gets a mark. */
  problem?: string;
  /** What someone has to know about a step that is right, such as "Can't be undone". */
  warning?: string;
}

// Not an outline: that shows where the keyboard is.
const ring =
  'relative after:pointer-events-none after:absolute after:-inset-1.5 after:rounded-[16px] after:border-3 after:border-[light-dark(#8e1b4f,#fbefec)] focus-visible:outline-offset-8';
const edge = (problem?: string) =>
  problem
    ? 'shadow-[0_0_0_2px_var(--color-danger)] forced-colors:border-2'
    : 'shadow-[0_0_0_1px_var(--color-edge)] forced-colors:border';

function Problem({ children }: { children?: string }) {
  if (!children) {
    return null;
  }
  return (
    <span className="absolute -end-2 -top-2 grid size-5 place-items-center rounded-full bg-float text-danger">
      <Glyph icon={WarningOctagonIcon} size={20} />
      <span className="sr-only">{children}</span>
    </span>
  );
}

function When({ children }: { children?: string }) {
  if (!children) {
    return null;
  }
  return (
    <span className="mt-1.5 flex items-start gap-1.5 text-start text-small leading-[17px] font-normal text-text-muted">
      <Glyph icon={ClockIcon} size={14} className="mt-px shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </span>
  );
}

/** A campaign step that does something for a person. White, also on wine. */
export function StepCard({
  icon,
  kind,
  title,
  when,
  result,
  selected,
  problem,
  warning,
  className,
  ...props
}: StepCardProps) {
  return (
    <button
      type="button"
      data-surface="white"
      aria-pressed={selected}
      {...props}
      className={cx(
        'relative flex min-h-[86px] w-[152px] flex-col rounded-[10px] bg-float px-3.5 pt-3 pb-2.5 text-start text-text',
        edge(problem),
        selected && ring,
        className,
      )}
    >
      <span className="flex items-center gap-2 text-small text-text-muted">
        <Glyph icon={icon} size={15} className="shrink-0 text-link" />
        {kind}
      </span>
      <span className="mt-0.5 line-clamp-2 leading-[18px] font-semibold wrap-anywhere">
        <bdi>{title}</bdi>
      </span>
      <When>{when}</When>
      {warning && (
        <span className="mt-1.5 flex items-start gap-1.5 text-small leading-[17px] font-medium text-danger">
          <Glyph icon={WarningIcon} size={14} className="mt-px shrink-0" />
          <span className="min-w-0 wrap-anywhere">{warning}</span>
        </span>
      )}
      {result && <span className="mt-auto pt-0.5 text-small text-text-muted">{result}</span>}
      <Problem>{problem}</Problem>
    </button>
  );
}

const mostDots = 21;

/** One dot for each person, or for a few of them when there are many. */
function Dots({ count }: { count: number }) {
  const shown = count > mostDots ? Math.ceil(count / Math.ceil(count / mostDots)) : count;
  if (!shown) {
    return null;
  }
  return (
    <span aria-hidden className="flex w-[66px] flex-wrap gap-[3px]">
      {Array.from({ length: shown }, (_, index) => (
        <span
          key={index}
          className="size-[6.5px] rounded-full bg-[light-dark(#8e1b4f,#f7cfc6)] in-data-[surface=wine]:bg-[#f7cfc6] forced-colors:bg-[CanvasText]"
        />
      ))}
    </span>
  );
}

/** A campaign step that waits or splits. Smaller, because nothing is sent. */
export function StepTile({
  icon,
  kind,
  title,
  when,
  waiting,
  selected,
  problem,
  className,
  ...props
}: Omit<StepCardProps, 'kind' | 'result' | 'warning'> & {
  /** What kind of step it is, for who cannot see the icon. */
  kind?: string;
  /** How many people wait here now. */
  waiting?: number;
}) {
  const text = useText();
  const { number } = useLanguage();
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-pressed={selected}
        {...props}
        className={cx(
          'relative grid min-h-[72px] max-w-[132px] min-w-[86px] place-content-center justify-items-center gap-1.5 rounded-[10px] bg-raised px-2 py-2 text-center leading-[17px] font-semibold in-data-[surface=wine]:shadow-none',
          edge(problem),
          selected && ring,
          className,
        )}
      >
        <Glyph icon={icon} size={20} className="text-link" />
        {kind && <span className="sr-only">{kind}</span>}
        <span className="line-clamp-4 wrap-anywhere">
          <bdi>{title}</bdi>
        </span>
        <When>{when}</When>
        <Problem>{problem}</Problem>
      </button>
      {/* Below it, so the line to the step stays in the middle. */}
      {waiting !== undefined && (
        <span className="absolute start-1/2 top-full flex w-max -translate-x-1/2 flex-col items-center gap-1.5 pt-2 text-small font-semibold rtl:translate-x-1/2">
          <Dots count={waiting} />
          {text.waiting(number(waiting))}
        </span>
      )}
    </span>
  );
}

/** A step someone can add to a campaign. Plugins add theirs to the same shelf. */
export function StepChoice({
  icon,
  title,
  ...props
}: Omit<ComponentProps<'button'>, 'title' | 'className'> & {
  icon: Icon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      {...props}
      className="grid min-h-[74px] w-[90px] shrink-0 content-center justify-items-center gap-2 rounded-[9px] bg-surface-tint px-2 text-center leading-[17px] font-medium hover:bg-surface-strong forced-colors:border"
    >
      <Glyph icon={icon} size={20} className="text-link" />
      {title}
    </button>
  );
}

/**
 * A button that adds a step at this place: at the end of a path, or with `between` on the line to the
 * next step. That one is small, and only shows when someone points at it or comes there with Tab.
 */
export function StepPlus({
  between,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'children'> & { between?: boolean; 'aria-label': string }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'relative grid shrink-0 place-items-center text-link after:absolute after:-inset-2',
        between
          ? 'size-6 rounded-full bg-float opacity-0 shadow-[0_0_0_1px_var(--color-control-border)] group-hover/line:opacity-100 hover:bg-surface-tint focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100'
          : 'size-8 rounded-control border-[1.5px] border-dashed border-control-border bg-float hover:bg-surface-tint',
        className,
      )}
    >
      <Glyph icon={PlusIcon} size={between ? 14 : 16} />
    </button>
  );
}
