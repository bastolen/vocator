import { CaretRightIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';

import { Button, Dialog, Glyph, Menu, useWords, type Icon } from '@vocator/ui-kit';

import type { useDrag } from '../emails/use-drag.ts';
import { emailWords } from '../emails/words.ts';
import { usePhone } from '../use-phone.ts';
import type { Step } from './tree.ts';

/** Parts around the blocks, which the editor for emails and the builder for forms share. */

/** Shows where someone is. Every step selects what is around it. The first one is everything. */
export function Path({
  steps,
  onSelect,
}: {
  steps: { name: string; step?: Step }[];
  onSelect: (step?: Step) => void;
}) {
  const text = useWords(emailWords);
  return (
    <nav aria-label={text.path} className="shrink-0 pt-2 sm:low:pt-1">
      <ol className="flex flex-wrap items-center text-small">
        {steps.map(({ name, step }, index) => (
          // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
          <li key={index} className="flex items-center">
            {index > 0 && (
              <Glyph icon={CaretRightIcon} size={12} mirror className="text-text-muted" />
            )}
            <button
              type="button"
              aria-current={index === steps.length - 1 || undefined}
              onClick={() => onSelect(step)}
              className="h-7 rounded-tag px-2 text-text-muted hover:bg-quiet-hover hover:text-text aria-current:font-semibold aria-current:text-text max-sm:h-11"
            >
              {name}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * A panel is as high as the editor. When the whole page scrolls, it stays in view. Without `relative`,
 * the hidden texts for screen readers in it do not scroll along, and make the page longer.
 */
export const filled = 'relative shrink-0 overflow-y-auto';
/** This one scrolls inside. */
export const stickyAdder = 'sticky top-20 h-[calc(100dvh-6rem)] shrink-0';
export const sticky = 'sticky top-20 max-h-[calc(100dvh-6rem)] shrink-0 overflow-y-auto';

export interface AddChoice {
  key: string;
  label: string;
  icon: Icon;
  onSelect: () => void;
}

/** A button with everything that someone can add. On a phone that is in a dialog. */
export function AddMenu({
  label,
  short,
  place,
  choices,
}: {
  label: string;
  /** What the button says where there is little room. */
  short: string;
  /** Where the block comes: at the end, or in an empty column or group. */
  place?: 'end' | 'inside';
  choices: AddChoice[];
}) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const line = <span aria-hidden className="grow border-t-[1.5px] border-dashed border-rose/50" />;
  const button = (props: object) =>
    place ? (
      <div dir={document.documentElement.dir} className="flex items-center gap-2">
        {line}
        <button
          {...props}
          type="button"
          // The list of what is missing goes here.
          data-name={place === 'end' ? 'blocks' : undefined}
          className="flex h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] focus-visible:shadow-[0_0_0_5px_#fff] max-sm:h-11"
        >
          <Glyph icon={PlusIcon} size={14} />
          {place === 'end' ? label : short}
        </button>
        {line}
      </div>
    ) : (
      <Button {...props} type="button" kind="second" icon={PlusIcon}>
        {label}
      </Button>
    );
  if (!phone) {
    return <Menu items={choices} trigger={button} />;
  }
  return (
    <>
      {button({ onClick: () => setOpen(true), 'aria-haspopup': 'dialog' })}
      {/* Outside the email, which can have another direction. */}
      {createPortal(
        <Dialog open={open} onClose={() => setOpen(false)} title={label}>
          {open && (
            <ul className="divide-y divide-line">
              {choices.map(({ key, label, icon, onSelect }) => (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelect();
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3 rounded-control text-start text-base font-semibold"
                  >
                    <Glyph icon={icon} size={20} className="text-link" />
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dialog>,
        document.body,
      )}
    </>
  );
}

/** What someone drags, and the line where it lands. */
export function DragShown({
  shown,
  newColumn,
}: Pick<ReturnType<typeof useDrag>, 'shown'> & { newColumn: string }) {
  if (!shown) {
    return null;
  }
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 cursor-grabbing">
      {shown.drop && (
        <span className="absolute rounded-full bg-[#7a1f45]" style={shown.drop.line} />
      )}
      <span
        className="absolute rounded-control bg-toast px-2.5 py-1.5 text-small font-medium text-white"
        style={{ left: shown.x + 14, top: shown.y + 10 }}
      >
        {shown.drag.label}
        {shown.drop && 'beside' in shown.drop.to && `: ${newColumn}`}
      </span>
    </div>
  );
}
