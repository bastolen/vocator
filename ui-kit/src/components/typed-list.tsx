import { useEffect, useLayoutEffect, useRef } from 'react';

import { cx } from './base.tsx';
import { FoundCount, useActiveInView } from './menus.tsx';
import { optionId, Options, type Option } from './select.tsx';
import { sure } from './sure.ts';
import { useNewest } from './use-newest.ts';

export interface TypedListProps {
  id: string;
  /** The element where someone writes. It keeps the focus and says which choice is active. */
  editor: () => HTMLElement | null;
  /** What someone typed so far. The list is below it, or above it where there is no room. */
  at: Range;
  label: string;
  options: Option[];
  /** The place of the choice that Enter takes. */
  active: number;
  onActive: (index: number) => void;
  onChoose: (value: string) => void;
  /** One line at the bottom, for more that someone can type. */
  note?: string;
}

/** Choices that show while someone types in a text. Whoever uses it handles the keys. */
export function TypedList({
  id,
  editor,
  at,
  label,
  options,
  active,
  onActive,
  onChoose,
  note,
}: TypedListProps) {
  const list = useRef<HTMLDivElement>(null);
  const activeId = optionId(id, active);
  useActiveInView(activeId);

  const find = useNewest(editor);
  useEffect(() => {
    const element = find.current();
    if (!element) {
      return;
    }
    element.setAttribute('aria-controls', id);
    element.setAttribute('aria-activedescendant', activeId);
    return () => {
      element.removeAttribute('aria-controls');
      element.removeAttribute('aria-activedescendant');
    };
  }, [activeId, id, find]);

  useLayoutEffect(() => {
    const element = sure(list.current);
    element.showPopover();
    const place = () => {
      const box = at.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height, style } = element;
      const below = box.bottom + 6;
      const top = below + height > innerHeight - 8 ? Math.max(8, box.top - height - 6) : below;
      const rtl = getComputedStyle(element).direction === 'rtl';
      const left = rtl ? box.right - width : box.left;
      style.top = `${top}px`;
      style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
    };
    place();
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
    };
  }, [at, options.length]);

  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- The focus stays in the field, which has the keys and says what is active. */}
      <div
        ref={list}
        id={id}
        popover="manual"
        role="listbox"
        aria-label={label}
        dir={document.documentElement.dir}
        lang={document.documentElement.lang}
        data-surface="white"
        // The focus stays in the text.
        onMouseDown={(event) => event.preventDefault()}
        className={cx(
          'v-tools fixed inset-auto m-0 max-h-72 w-60 max-w-[calc(100vw-16px)] overflow-y-auto',
          'rounded-control border border-control-border bg-float p-1 text-start font-sans text-body text-text shadow-panel',
        )}
      >
        <p aria-hidden className="px-3 pt-2 pb-1 text-small font-normal text-text-muted">
          {label}
        </p>
        <Options
          id={id}
          options={options}
          value=""
          active={active}
          onActive={onActive}
          onChoose={({ value }) => onChoose(value)}
        />
        {note && (
          <p
            aria-hidden
            className="mt-1 border-t border-line px-3 pt-2 pb-1.5 text-small font-normal wrap-anywhere text-text-muted"
          >
            {note}
          </p>
        )}
      </div>
      <FoundCount count={options.length} />
    </>
  );
}
