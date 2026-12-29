import type { Place } from '../editor/tree.ts';
import type { Drop, look } from '../emails/use-drag.ts';
import { sure } from '../sure.ts';

/** A place on the canvas, such as `/0` on the first line and `split/1/0` on a path. */
export const placeKey = ({ row = '', column = 0, index }: Place) =>
  row ? `${row}/${column}/${index}` : `/${index}`;

const toPlace = (key: string): Place => {
  const parts = key.split('/');
  const index = Number(parts.pop());
  const [row, column] = parts;
  return row ? { row, column: Number(column), index } : { index };
};

/** Where a step lands on the canvas: at the place that is closest to the pointer. */
export const lookAlong: typeof look = (canvas, _steps, _drag, x, y): Drop | undefined => {
  const over = document.elementFromPoint(x, y);
  // What lies over the canvas is no place for a step.
  if (!over || !canvas.contains(over)) {
    return;
  }
  const places = [...canvas.querySelectorAll<HTMLElement>('[data-place]')].map((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const [middle, line] = [left + width / 2, top + height / 2];
    return { element, middle, line, far: Math.hypot(x - middle, y - line) };
  });
  const closest = places.toSorted((one, other) => one.far - other.far)[0];
  if (!closest) {
    return;
  }
  const height = 100;
  const { element, middle, line } = closest;
  return {
    to: toPlace(sure(element.dataset.place)),
    line: { left: middle - 2, top: line - height / 2, width: 4, height },
  };
};
