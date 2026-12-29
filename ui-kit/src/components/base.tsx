import type { Icon } from '@phosphor-icons/react';

export type { Icon };

/** Joins class names and leaves out the empty ones. */
export function cx(...names: (string | false | null | undefined)[]) {
  return names.filter(Boolean).join(' ');
}

/** An icon the way Vocator draws them: Phosphor, bold. Hidden from screen readers, so put a word next to it. */
export function Glyph({
  icon: Icon,
  size = 18,
  mirror,
  className,
}: {
  icon: Icon;
  size?: number;
  /** For an arrow: turns it around where people read from right to left. */
  mirror?: boolean;
  className?: string;
}) {
  return (
    <Icon
      size={size}
      weight="bold"
      className={cx('shrink-0', mirror && 'rtl:-scale-x-100', className)}
      aria-hidden
    />
  );
}

const root = typeof document === 'undefined' ? undefined : document.documentElement;

// Escape hides the small explanations at buttons, until you point at or reach something else.
root?.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    root.dataset.tips = 'off';
  }
});
for (const moved of ['pointerover', 'focusin']) {
  root?.addEventListener(moved, () => delete root.dataset.tips);
}

export type Tone = 'good' | 'wait' | 'bad' | 'quiet';

/** A small square with an icon, for steps, messages and list items. */
export function IconTile({
  icon,
  tone = 'quiet',
  size = 38,
}: {
  icon: Icon;
  tone?: Tone | 'wine';
  size?: number;
}) {
  const colours = {
    good: 'bg-success-tint text-on-success-tint',
    wait: 'bg-warning-tint text-on-warning-tint',
    bad: 'bg-danger-tint text-on-danger-tint',
    quiet: 'bg-surface-strong text-link',
    wine: 'bg-wine text-petal',
  };
  return (
    <span
      className={cx('grid shrink-0 place-items-center', colours[tone])}
      style={{ width: size, height: size, borderRadius: size < 46 ? 9 : size < 60 ? 11 : 14 }}
    >
      <Glyph icon={icon} size={Math.round(size * 0.48)} />
    </span>
  );
}
