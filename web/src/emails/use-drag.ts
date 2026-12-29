import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

import {
  find,
  fits,
  fitsBeside,
  isBox,
  type Beside,
  type Node,
  type Place,
} from '../editor/tree.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import type { Added } from './blocks.ts';

/** Moving a block with a mouse, a pen or a finger. The keyboard has its own way, see editor.tsx. */

/**
 * A block that is there, a kind of block to add, or a pattern with these blocks. A kind of a plugin is
 * not a text.
 */
export type Dragged<Kind = Added> =
  { id: string } | { type: Kind } | { pattern: string; types: string[] };
export type Target = Place | Beside;

export interface Drop {
  to: Target;
  /** The line that shows where it lands, in the window. */
  line: { left: number; top: number; width: number; height: number };
}

interface Drag {
  what: Dragged<unknown>;
  label: string;
  pointer: number;
  /** Where it started. */
  x: number;
  y: number;
  moving: boolean;
}

const isColumns = ({ type }: Node) => type === 'columns';

const blocksIn = (list: Element) => [...list.querySelectorAll(':scope > li > [data-block]')];

/** What is under the pointer. `from` is where it started. */
export function look(
  canvas: HTMLElement,
  blocks: Node[],
  { what, x: from }: Pick<Drag, 'what' | 'x'>,
  x: number,
  y: number,
): Drop | undefined {
  const end = document.elementFromPoint(x, y)?.closest('[data-end]')?.getBoundingClientRect();
  if (end) {
    // Over the dashed line that is there.
    const { left, top, width, height } = end;
    const line = { left, top: top + height / 2 - 2, width, height: 4 };
    return { to: { index: blocks.length }, line };
  }
  const around = canvas.getBoundingClientRect();
  if (x < around.left - 40 || x > around.right + 40) {
    return;
  }
  const own = 'id' in what ? find(blocks, what.id) : undefined;
  const kind = 'type' in what && (typeof what.type === 'string' ? what.type : 'plugin');
  const types = 'types' in what ? [...what.types] : kind ? [kind] : [];
  const all = own ? [...types, own.block] : types;
  const allFit = (row: string) => all.every((what) => fits(blocks, what, { row }));
  const rtl = getComputedStyle(canvas).direction === 'rtl';
  // On a phone the columns are under each other, so there is nothing beside a block.
  const wide = matchMedia('(min-width: 640px)').matches;

  const overIn = (list: Element) => {
    const over = blocksIn(list).find((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return y > top && y < bottom;
    }) as HTMLElement | undefined;
    return { over, target: over && find(blocks, sure(over.dataset.block))?.block };
  };
  let list: HTMLElement = canvas;
  let { over, target } = overIn(list);
  /** Goes into the group or the cover that is there. */
  const enter = () => {
    while (over && target && isBox(target) && target !== own?.block && allFit(target.id)) {
      const { left, right, top, bottom } = over.getBoundingClientRect();
      // Near its top and bottom is before and after it.
      if (y <= top + 8 || y >= bottom - 8) {
        return;
      }
      // Something can come next to a cover, and that starts at its sides.
      if (target.type === 'cover' && (x < left + 24 || x > right - 24)) {
        return;
      }
      list = sure(over.querySelector<HTMLElement>('[data-row]'));
      ({ over, target } = overIn(list));
    }
  };
  enter();
  const isClosed = target && !isColumns(target) && !fitsBeside(blocks, target.type, target.id);
  // Whether it can be in a column next to it.
  const isLeaf = target && all.every((what) => fitsBeside(blocks, what, sure(target).id));
  // In a column there is no place for more columns.
  const inColumn = list.dataset.column !== undefined;
  // Not those of a cover in one of the columns.
  const columnsIn = (element: HTMLElement) => [
    ...element.querySelectorAll<HTMLElement>(`[data-row="${element.dataset.block}"][data-column]`),
  ];
  if (over && target && !isClosed && !inColumn && target !== own?.block && isLeaf && wide) {
    const box = over.getBoundingClientRect();
    const inside = y > box.top + box.height * 0.15 && y < box.bottom - box.height * 0.15;
    const beside = (at: number, left: number): Drop => ({
      to: { beside: sure(sure(over).dataset.block), at },
      line: { left: left - 2, top: box.top, width: 4, height: box.height },
    });
    if (inside && !isColumns(target)) {
      const edge = Math.min(120, box.width * 0.2);
      // Someone who only moves it up or down can be near the side too.
      if (!own || own.place.column !== undefined || Math.abs(x - from) > 40) {
        if (x < box.left + edge) {
          return beside(rtl ? 1 : 0, box.left);
        }
        if (x > box.right - edge) {
          return beside(rtl ? 0 : 1, box.right);
        }
      }
    } else if (isColumns(target) && columnsIn(over).length < 4) {
      const columns = columnsIn(over).map((element) => element.getBoundingClientRect());
      if (rtl) {
        columns.reverse();
      }
      const lines = [
        sure(columns[0]).left,
        ...columns.slice(1).map(({ left }, index) => (left + sure(columns[index]).right) / 2),
        sure(columns.at(-1)).right,
      ];
      const near = lines.findIndex((line) => Math.abs(x - line) < 14);
      if (near >= 0) {
        return beside(rtl ? columns.length - near : near, sure(lines[near]));
      }
    }
  }

  if (isLeaf && over && target && isColumns(target)) {
    const column = columnsIn(over).find((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return x >= left - 8 && x <= right + 8 && y >= top - 4 && y <= bottom + 4;
    });
    if (column) {
      list = column;
      ({ over, target } = overIn(list));
      enter();
    }
  }
  const boxes = blocksIn(list).map((element) => element.getBoundingClientRect());
  const before = boxes.findIndex(({ top, height }) => y < top + height / 2);
  const index = before < 0 ? boxes.length : before;
  const { left, width, top } = list.getBoundingClientRect();
  const place = boxes[index]?.top ?? boxes.at(-1)?.bottom ?? top + 4;
  const { row, column } = list.dataset;
  const to: Place = { index, ...(row && { row }), ...(column && { column: Number(column) }) };
  return { to, line: { left, top: place - 2, width, height: 4 } };
}

export function useDrag<Kind = Added>({
  canvas,
  scroller,
  blocks,
  lookAt = look,
  sideways,
  onDrop,
}: {
  canvas: { current: HTMLElement | null };
  /** What is around the canvas. It scrolls, unless the whole page does. */
  scroller: { current: HTMLElement | null };
  blocks: Node[];
  /** Finds where something lands, for blocks that are not under each other. */
  lookAt?: typeof look;
  /** For a canvas that goes from left to right. It then scrolls at the sides. */
  sideways?: boolean;
  onDrop: (what: Dragged<Kind>, to: Target) => void;
}) {
  const drag = useRef<Drag>(undefined);
  const [shown, setShown] = useState<{ drag: Drag; x: number; y: number; drop?: Drop }>();
  const now = useNewest({ blocks, onDrop, lookAt });

  useEffect(() => {
    const at = { x: 0, y: 0 };
    let frame = 0;

    function update() {
      const { x, y } = at;
      const drop = now.current.lookAt(
        sure(canvas.current),
        now.current.blocks,
        sure(drag.current),
        x,
        y,
      );
      setShown({ drag: sure(drag.current), x, y, drop });
    }
    /** Scrolls while someone holds a block near the top or the bottom. */
    function scroll() {
      if (!drag.current?.moving) {
        return;
      }
      const own = sure(scroller.current);
      if (sideways) {
        const { left, right } = own.getBoundingClientRect();
        const by = at.x > right - 40 ? 10 : at.x < left + 40 ? -10 : 0;
        if (by) {
          own.scrollBy(by, 0);
          update();
        }
        frame = requestAnimationFrame(scroll);
        return;
      }
      const scrolls = getComputedStyle(own).overflowY === 'auto';
      const { left, right, top, bottom } = own.getBoundingClientRect();
      const [first, last] = scrolls ? [top + 40, bottom - 40] : [90, innerHeight - 70];
      // Next to the email is where someone takes a new block.
      const isOver = !scrolls || (at.x > left - 40 && at.x < right + 40);
      const by = !isOver ? 0 : at.y > last ? 10 : at.y < first ? -10 : 0;
      if (by) {
        (scrolls ? own : window).scrollBy(0, by);
        update();
      }
      frame = requestAnimationFrame(scroll);
    }
    function move(event: PointerEvent) {
      const now = drag.current;
      if (!now || event.pointerId !== now.pointer) {
        return;
      }
      Object.assign(at, { x: event.clientX, y: event.clientY });
      if (!now.moving) {
        if (Math.hypot(at.x - now.x, at.y - now.y) < 6) {
          return;
        }
        now.moving = true;
        getSelection()?.removeAllRanges();
        frame = requestAnimationFrame(scroll);
      }
      event.preventDefault();
      update();
    }
    function stop(event?: PointerEvent) {
      const last = drag.current;
      if (!last || (event && event.pointerId !== last.pointer)) {
        return;
      }
      cancelAnimationFrame(frame);
      drag.current = undefined;
      setShown(undefined);
      if (!last.moving) {
        return;
      }
      // The browser makes a click of it, but nobody clicked.
      const ignore = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      addEventListener('click', ignore, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', ignore, { capture: true }));
      if (event?.type !== 'pointerup') {
        return;
      }
      const { lookAt, blocks } = now.current;
      const drop = lookAt(sure(canvas.current), blocks, last, event.clientX, event.clientY);
      if (drop) {
        now.current.onDrop(last.what as Dragged<Kind>, drop.to);
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current?.moving) {
        return;
      }
      event.stopPropagation();
      stop();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('keydown', escape, true);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      removeEventListener('keydown', escape, true);
    };
  }, [canvas, scroller, sideways, now]);

  const grab = (event: ReactPointerEvent, what: Dragged<Kind>, label: string) => {
    if (event.button) {
      return;
    }
    event.stopPropagation();
    const { pointerId: pointer, clientX: x, clientY: y } = event;
    drag.current = { what, label, pointer, x, y, moving: false };
    // A finger stays with the handle, so the page does not scroll with it.
    if (event.pointerType !== 'mouse') {
      event.currentTarget.releasePointerCapture?.(pointer);
    }
  };
  return { grab, shown };
}
