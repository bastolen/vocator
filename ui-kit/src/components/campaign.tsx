import type { ReactNode } from 'react'
import { cx, Glyph, type Icon } from './base.tsx'
import { useLanguage, useText } from './language.tsx'

export interface StepCardProps {
  icon: Icon
  /** What kind of step it is, such as "Email". */
  kind: string
  /** The name the user gave it. */
  title: string
  /** What came of it, such as "58% opened". Only in a live campaign. */
  result?: string
  selected?: boolean
  onClick?: () => void
}

// Not an outline: that shows where the keyboard is.
const ring =
  'relative after:pointer-events-none after:absolute after:-inset-1.5 after:rounded-[16px] after:border-3 after:border-[light-dark(#8e1b4f,#fbefec)] focus-visible:outline-offset-8'

/** A campaign step that does something for a person. White, also on wine. */
export function StepCard({ icon, kind, title, result, selected, onClick }: StepCardProps) {
  return (
    <button
      type="button"
      data-surface="white"
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        'flex min-h-[86px] w-[152px] flex-col rounded-[10px] bg-float px-3.5 pt-3 pb-2.5 text-start text-text shadow-[0_0_0_1px_var(--color-edge)]',
        selected && ring,
      )}
    >
      <span className="flex items-center gap-2 text-small text-text-muted">
        <Glyph icon={icon} size={15} className="text-link" />
        {kind}
      </span>
      <span className="mt-0.5 line-clamp-2 leading-[18px] font-semibold">{title}</span>
      {result && <span className="mt-auto pt-0.5 text-small text-text-muted">{result}</span>}
    </button>
  )
}

/** A campaign step that waits or splits. Smaller, because nothing is sent. */
export function StepTile({
  icon,
  title,
  waiting,
  selected,
  onClick,
}: Omit<StepCardProps, 'kind' | 'result'> & {
  /** How many people wait here now. */ waiting?: number
}) {
  const text = useText()
  const { number } = useLanguage()
  return (
    <span className="inline-flex flex-col items-center gap-2">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onClick}
        className={cx(
          'grid min-h-[72px] w-[86px] place-content-center justify-items-center gap-1.5 rounded-[10px] bg-raised px-2 text-center leading-[17px] font-semibold shadow-[0_0_0_1px_var(--color-edge)] in-data-[surface=wine]:shadow-none',
          selected && ring,
        )}
      >
        <Glyph icon={icon} size={20} className="text-link" />
        {title}
      </button>
      {waiting !== undefined && (
        <span className="text-small font-semibold">{text.waiting(number(waiting))}</span>
      )}
    </span>
  )
}

/** A step someone can add to a campaign. Plugins add theirs to the same shelf. */
export function StepChoice({
  icon,
  title,
  ...props
}: {
  icon: Icon
  title: string
  onClick?: () => void
  draggable?: boolean
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      {...props}
      className="grid min-h-[74px] w-[90px] content-center justify-items-center gap-2 rounded-[9px] bg-surface-tint px-2 text-center leading-[17px] font-medium hover:bg-surface-strong"
    >
      <Glyph icon={icon} size={20} className="text-link" />
      {title}
    </button>
  )
}
