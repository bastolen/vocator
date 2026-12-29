import { DotsSixVerticalIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';

import { cx, IconButton } from '@vocator/ui-kit';

import { sure } from './sure.ts';
import { useNewest } from './use-newest.ts';

interface Drag<What> {
  what: What;
  label: string;
  pointer: number;
  x: number;
  y: number;
  moving: boolean;
}

interface Landing<Layout> {
  next: Layout;
  line: { left: number; top: number; width: number };
}

interface Shown<What, Layout> extends Landing<Layout> {
  what: What;
  label: string;
  x: number;
  y: number;
}

/** The things with `data-<what>`, with their place on the screen. */
export const boxes = (within: ParentNode, what: string) =>
  [...within.querySelectorAll<HTMLElement>(`[data-${what}]`)].map((element) => ({
    element,
    id: sure(element.dataset[what]),
    box: element.getBoundingClientRect(),
  }));

/** How many of these are above the pointer. */
export const countAbove = (all: { box: DOMRect }[], y: number) =>
  all.filter(({ box }) => box.top + box.height / 2 < y).length;

/** What someone drags, next to the pointer, and a line where it lands. */
export function DragShown({ shown }: { shown?: Shown<unknown, unknown> }) {
  if (!shown) {
    return null;
  }
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50">
      <div
        className="absolute h-1 rounded-full bg-link forced-colors:bg-[Highlight]"
        style={{ ...shown.line, top: shown.line.top - 2 }}
      />
      <div
        dir="auto"
        className="absolute flex max-w-72 items-center gap-2 truncate rounded-control bg-float px-3 py-2.5 font-semibold shadow-panel outline-2 outline-link"
        style={{ left: shown.x + 14, top: shown.y + 14 }}
      >
        {shown.label}
      </div>
    </div>
  );
}

export function DragHandle({
  isPicked,
  ...props
}: Omit<ComponentProps<typeof IconButton>, 'icon'> & { isPicked: boolean }) {
  return (
    <IconButton
      {...props}
      icon={DotsSixVerticalIcon}
      // A finger on it moves the thing, and not the page.
      className={cx(
        '-ms-2 shrink-0 cursor-grab touch-none',
        isPicked && 'bg-action text-on-action',
      )}
    />
  );
}

/**
 * Moves parts of a page by their handle: with a mouse, a pen or a finger, and with the keyboard.
 * There Enter picks something up, the arrow keys move it, Enter puts it down, and Escape puts it back.
 */
export function useDrag<What, Layout>({
  layout,
  keyOf,
  look,
  step,
  onPreview,
  onSave,
  onPicked,
}: {
  layout: Layout;
  /** What the handle and its thing are found by. */
  keyOf: (what: What) => string;
  /** Where it lands when someone drops it here, and the line that shows that. */
  look: (list: HTMLElement, layout: Layout, what: What, x: number, y: number) => Landing<Layout>;
  /** The next order for an arrow key. The same one when it is at the end, and none for a key that does nothing. */
  step: (layout: Layout, what: What, key: string) => Layout | undefined;
  /** Shows another order that is not saved yet, and without one what is saved. */
  onPreview: (layout?: Layout) => void;
  onSave: (layout: Layout, what: What) => void;
  /** For who cannot see it: what someone picked up, moved or put back. */
  onPicked: (state: 'picked' | 'moved' | 'back', what: What, layout: Layout) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag<What>>(undefined);
  const [shown, setShown] = useState<Shown<What, Layout>>();
  const [picked, setPicked] = useState<What>();
  const now = useNewest({ layout, look, onSave });

  useEffect(() => {
    let x = 0;
    let y = 0;
    let frame = 0;
    const update = () => {
      const { what, label } = sure(drag.current);
      const { layout, look } = now.current;
      setShown({ what, label, x, y, ...look(sure(list.current), layout, what, x, y) });
    };
    /** Scrolls while someone holds something near the top or the bottom. */
    function scroll() {
      if (!drag.current?.moving) {
        return;
      }
      // In a dialog, that is what scrolls.
      const dialog = list.current?.closest('dialog');
      const { top, bottom } = dialog?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
      const by = y > bottom - 70 ? 10 : y < top + 90 ? -10 : 0;
      if (by) {
        (dialog ?? window).scrollBy(0, by);
        update();
      }
      frame = requestAnimationFrame(scroll);
    }
    function move(event: PointerEvent) {
      const held = drag.current;
      if (!held || event.pointerId !== held.pointer) {
        return;
      }
      x = event.clientX;
      y = event.clientY;
      if (!held.moving) {
        if (Math.hypot(x - held.x, y - held.y) < 6) {
          return;
        }
        held.moving = true;
        getSelection()?.removeAllRanges();
        frame = requestAnimationFrame(scroll);
      }
      event.preventDefault();
      update();
    }
    function stop(event?: PointerEvent) {
      const held = drag.current;
      if (!held || (event && event.pointerId !== held.pointer)) {
        return;
      }
      cancelAnimationFrame(frame);
      drag.current = undefined;
      setShown(undefined);
      if (!held.moving || event?.type !== 'pointerup') {
        return;
      }
      const { layout, look, onSave } = now.current;
      onSave(
        look(sure(list.current), layout, held.what, event.clientX, event.clientY).next,
        held.what,
      );
    }
    const escape = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && stop();
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('keydown', escape);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      removeEventListener('keydown', escape);
    };
  }, [now]);

  const isPicked = (what: What) => picked !== undefined && keyOf(picked) === keyOf(what);

  function focusOn(what: What) {
    const handle = list.current?.querySelector<HTMLElement>(
      `[data-handle="${CSS.escape(keyOf(what))}"]`,
    );
    if (handle !== document.activeElement) {
      handle?.focus();
    }
  }

  const focusNow = useNewest(focusOn);
  // In another group it is another element, which does not have the focus yet.
  useEffect(() => {
    if (!picked) {
      return;
    }
    focusNow.current(picked);
  }, [layout, picked, focusNow]);

  function putBack(what: What) {
    setPicked(undefined);
    onPreview();
    onPicked('back', what, layout);
  }

  useEffect(() => {
    if (!picked) {
      return;
    }
    const elsewhere = () => putBack(picked);
    addEventListener('pointerdown', elsewhere);
    return () => removeEventListener('pointerdown', elsewhere);
  });

  const handle = (what: What, label: string) => ({
    'data-handle': keyOf(what),
    'aria-pressed': isPicked(what),
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.button || drag.current || picked) {
        return;
      }
      const { pointerId: pointer, clientX: x, clientY: y } = event;
      drag.current = { what, label, pointer, x, y, moving: false };
    },
    onClick: (event: MouseEvent) => {
      // Only Enter, the space bar and a screen reader. A mouse drags.
      if (event.detail) {
        return;
      }
      if (!isPicked(what)) {
        setPicked(what);
        onPicked('picked', what, layout);
        return;
      }
      setPicked(undefined);
      onSave(layout, what);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!isPicked(what)) {
        return;
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        // It may be another element again, in the group where it was.
        flushSync(() => putBack(what));
        return focusOn(what);
      }
      const next = step(layout, what, event.key);
      if (!next) {
        return;
      }
      event.preventDefault();
      if (next === layout) {
        return;
      }
      onPreview(next);
      onPicked('moved', what, next);
    },
    // Not when React moves the element to its new place.
    onBlur: (event: { relatedTarget: EventTarget | null }) =>
      isPicked(what) && event.relatedTarget && putBack(what),
  });

  return { list, shown, handle, isPicked };
}
