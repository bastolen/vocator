/** Where the small bar of a block goes. Every number is in the window. */

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Around {
  /** The part of the window where the email shows. */
  view: Box;
  /** The middle of the editor, between the panels. The bar never leaves it. */
  middle: Box;
  /** The row above the email, and what is free between its buttons. */
  row: { bottom: number; left: number; right: number };
}

const gap = 8;
const between = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(value, most));

/** Just above the middle of the block. Without room there it goes below it, and in a very high block to the top. */
export function placeBar(
  block: Box,
  bar: { width: number; height: number },
  { view, middle, row }: Around,
) {
  // Someone scrolled away from the block.
  if (block.bottom <= view.top || block.top >= view.bottom) {
    return;
  }
  const start = (block.left + block.right - bar.width) / 2;
  const left = between(start, middle.left, Math.max(middle.left, middle.right - bar.width));
  const above = block.top - gap - bar.height;
  if (above >= row.bottom && above >= gap) {
    return { left, top: above };
  }
  if (above >= middle.top && above >= gap && row.right - row.left >= bar.width) {
    return { left: between(start, row.left, row.right - bar.width), top: above };
  }
  const below = block.bottom + gap;
  if (below + bar.height <= view.bottom) {
    return { left, top: below };
  }
  return { left, top: view.top + gap };
}
