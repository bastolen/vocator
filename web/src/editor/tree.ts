import { layouts } from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';

/**
 * What changes when someone moves, adds or removes blocks. It is the same for an email and for a form,
 * and it knows nothing of the screen.
 */

/** A block. Of its kind, this only has to know `columns`, `section` and `cover`. */
export interface Node {
  id: string;
  type: string;
}

/** Columns next to each other. */
interface Row<B> {
  columns: { width: number; blocks: B[] }[];
}

/** Where a block can go: in the document itself, in a group or a cover, or in a column of a row. */
export interface Place {
  /** The group or the cover, or the row with the columns. Without it, the document itself. */
  row?: string;
  column?: number;
  index: number;
}

/** Next to a block, or between the columns of a row. */
export interface Beside {
  beside: string;
  /** Where the new column comes. For a block 0 is before it, and 1 after it. */
  at: number;
}

/** What someone selected: a block, or a column of a row. Nothing is the whole document. */
export interface Step {
  id: string;
  column?: number;
}

/** A list of blocks: the document itself, a group, a cover or a column. */
type Spot = Omit<Place, 'index'>;

const isRow = (block: Node) => block.type === 'columns';
const isCover = (block: Node) => block.type === 'cover';
/** A group or a cover: blocks under each other in a box. */
export const isBox = (block: Node) => block.type === 'section' || isCover(block);
const columnsOf = <B extends Node>(block: B) => (block as unknown as Row<B>).columns;
const blocksOf = <B extends Node>(block: B) => (block as unknown as { blocks: B[] }).blocks;

const listsIn = <B extends Node>(block: B): [B[], Spot][] =>
  isBox(block)
    ? [[blocksOf(block), { row: block.id }]]
    : isRow(block)
      ? columnsOf(block).map(({ blocks }, column) => [blocks, { row: block.id, column }])
      : [];

/** Changes every list, from the inside to the outside. */
function change<B extends Node>(
  blocks: B[],
  edit: (list: B[], spot: Spot) => B[],
  spot: Spot = {},
): B[] {
  const inside = blocks.map((block): B => {
    const lists = listsIn(block).map(([list, spot]) => change(list, edit, spot));
    if (listsIn(block).every(([list], index) => list === lists[index])) {
      return block;
    }
    // `fits` keeps out what cannot be in here.
    if (isBox(block)) {
      return { ...block, blocks: sure(lists[0]) };
    }
    return {
      ...block,
      columns: columnsOf(block).map((one, index) => ({ ...one, blocks: sure(lists[index]) })),
    };
  });
  const same = inside.every((block, index) => block === blocks[index]);
  return edit(same ? blocks : inside, spot);
}

const onlyOutside = ['section', 'pattern', 'step'];

/**
 * A group, a synced pattern and a step of a form are only in the document itself, a row is not in a
 * column, and a cover is not in another cover. For a block that is there, what is in it counts too.
 */
export function fits(blocks: Node[], what: string | Node, { row, column }: Spot) {
  const types = typeof what === 'string' ? [what] : inOrder([what]).map(({ type }) => type);
  const type = sure(types[0]);
  if (onlyOutside.includes(type)) {
    return row === undefined && column === undefined;
  }
  if (type === 'columns' && column !== undefined) {
    return false;
  }
  if (row === undefined || !types.includes('cover')) {
    return true;
  }
  return !pathTo(blocks, { id: row }).some(({ id }) => isCover(sure(find(blocks, id)).block));
}

/** Whether it fits in a column next to a block, or in a new column of a row. */
export const fitsBeside = (blocks: Node[], what: string | Node, beside: string) =>
  fits(blocks, what, { row: find(blocks, beside)?.place.row, column: 0 });

/** The closest place where a block fits: here, or after what it does not fit in. */
export function closestPlace<B extends Node>(
  blocks: B[],
  what: string | NoInfer<B>,
  place: Place,
): Place {
  const around = place.row !== undefined && !fits(blocks, what, place) && find(blocks, place.row);
  if (!around) {
    return place;
  }
  return closestPlace(blocks, what, { ...around.place, index: around.place.index + 1 });
}

interface Found<B> {
  block: B;
  place: Place;
  /** How many blocks are in the same list. */
  count: number;
}

export function find<B extends Node>(
  blocks: B[],
  id: string,
  spot: Spot = {},
): Found<B> | undefined {
  const index = blocks.findIndex((block) => block.id === id);
  if (index >= 0) {
    return { block: sure(blocks[index]), place: { ...spot, index }, count: blocks.length };
  }
  for (const [list, spot] of blocks.flatMap((block) => listsIn(block))) {
    const found = find(list, id, spot);
    if (found) {
      return found;
    }
  }
}

const has = (blocks: Node[], id: string) => blocks.some((block) => block.id === id);

export const replace = <B extends Node>(blocks: B[], next: NoInfer<B>): B[] =>
  change(blocks, (list) =>
    has(list, next.id) ? list.map((block) => (block.id === next.id ? next : block)) : list,
  );

export const insert = <B extends Node>(
  blocks: B[],
  block: NoInfer<B>,
  { index, ...to }: Place,
): B[] =>
  fits(blocks, block, to)
    ? change(blocks, (list, { row, column }) =>
        row === to.row && column === to.column ? list.toSpliced(index, 0, block) : list,
      )
    : blocks;

export const remove = <B extends Node>(blocks: B[], id: string): B[] =>
  change(blocks, (list) => (has(list, id) ? list.filter((block) => block.id !== id) : list));

const equal = <C extends object>(columns: C[]) =>
  columns.map((column) => ({ ...column, width: 1 }));

/**
 * Takes away a column that became empty. A row with one column left becomes normal blocks. A group
 * stays, because someone chose how it looks.
 */
const tidy = <B extends Node>(blocks: B[], from: Place): B[] =>
  change(blocks, (list) =>
    from.row === undefined || !has(list, from.row)
      ? list
      : list.flatMap((block): B[] => {
          if (block.id !== from.row || !isRow(block)) {
            return [block];
          }
          const columns = columnsOf(block);
          if (columns[sure(from.column)]?.blocks.length) {
            return [block];
          }
          const left = columns.filter((_, index) => index !== from.column);
          if (left.length < 2) {
            return left.flatMap(({ blocks }) => blocks);
          }
          return [{ ...block, columns: equal(left) }];
        }),
  );

/** Moves a block to another place. Nothing changes when it cannot be there, or is there already. */
export function moveTo<B extends Node>(blocks: B[], id: string, to: Place): B[] {
  const found = find(blocks, id);
  if (!found || !fits(blocks, found.block, to)) {
    return blocks;
  }
  const { block, place: from } = found;
  const same = from.row === to.row && from.column === to.column;
  // Without the block itself, everything after it is one place earlier.
  const index = same && from.index < to.index ? to.index - 1 : to.index;
  if (same && index === from.index) {
    return blocks;
  }
  const next = insert(remove(blocks, id), block, { ...to, index });
  return from.row !== undefined && !same ? tidy(next, from) : next;
}

/** Puts a block in a new column, next to another block or in a row that is there. */
export function putBeside<B extends Node>(
  blocks: B[],
  block: NoInfer<B>,
  { beside, at }: Beside,
  newId: string,
): B[] {
  if (!fitsBeside(blocks, block, beside) || block.id === beside) {
    return blocks;
  }
  const from = find(blocks, block.id)?.place;
  const found = find(blocks, beside);
  if (!found || found.place.column !== undefined) {
    return blocks;
  }
  // Only what fits in a column can get one next to it.
  if (!isRow(found.block) && !fitsBeside(blocks, found.block, beside)) {
    return blocks;
  }
  if (isRow(found.block) && columnsOf(found.block).length > 3) {
    return blocks;
  }
  const put = (other: B): B => {
    if (other.id !== beside) {
      return other;
    }
    const columns = isRow(other) ? columnsOf(other) : [{ blocks: [other], width: 1 }];
    const wider = columns.toSpliced(at, 0, { width: 1, blocks: [block] });
    const id = isRow(other) ? other.id : newId;
    // A row is a block of every document that has columns.
    return { id, type: 'columns', columns: equal(wider) } as unknown as B;
  };
  const next = change(remove(blocks, block.id), (list) =>
    has(list, beside) ? list.map(put) : list,
  );
  if (from?.column === undefined) {
    return next;
  }
  // The new column can come before the one that the block left.
  const moved = from.row === beside && at <= from.column ? from.column + 1 : from.column;
  return tidy(next, { ...from, column: moved });
}

export const widthsOf = ({ columns }: Row<Node>) => columns.map(({ width }) => width);

/** Another number of columns, or other widths. Blocks of a column that goes away move to the last. */
export function setWidths<R extends Row<Node>>(row: R, widths: number[]): R {
  const kept = row.columns.slice(0, widths.length);
  const rest = row.columns.slice(widths.length).flatMap(({ blocks }) => blocks);
  return {
    ...row,
    columns: widths.map((width, index) => {
      const blocks = kept[index]?.blocks ?? [];
      return {
        ...kept[index],
        ...{ width, blocks: index === widths.length - 1 ? [...blocks, ...rest] : blocks },
      };
    }),
  };
}

/** The widths that come closest to an edge that someone drags. `share` is where it is, from 0 to 1. */
export function closest(count: number, edge: number, share: number, now: number[]) {
  const whole = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0);
  const at = (widths: number[], edge: number) => whole(widths.slice(0, edge + 1)) / whole(widths);
  const distance = (widths: number[]) =>
    Math.abs(at(widths, edge) - share) * 10 +
    // Of two that are as close, the one that moves the other edges the least.
    now.reduce((sum, _, other) => sum + Math.abs(at(widths, other) - at(now, other)), 0) / 10;
  return sure(sure(layouts[count]).toSorted((a, b) => distance(a) - distance(b))[0]);
}

const listAt = <B extends Node>(blocks: B[], { row, column }: Spot): B[] =>
  sure(listsIn(sure(find(blocks, sure(row))).block).find(([, spot]) => spot.column === column))[0];

/** Where a block goes with the keyboard. Nothing when it cannot go there. */
export function step<B extends Node>(
  blocks: B[],
  id: string,
  way: 'up' | 'down' | 'before' | 'after' | 'in' | 'out',
): Place | undefined {
  const found = find(blocks, id);
  if (!found) {
    return;
  }
  const { row, column, index } = found.place;
  const spot = { row, ...(column !== undefined && { column }) };
  if (way === 'up') {
    return index > 0 ? { ...spot, index: index - 1 } : undefined;
  }
  if (way === 'down') {
    return index < found.count - 1 ? { ...spot, index: index + 2 } : undefined;
  }
  if (way === 'in') {
    // The group or the cover below it, or else the one above it.
    const list = row === undefined ? blocks : listAt(blocks, { row, column });
    const [below, above] = [list[index + 1], list[index - 1]];
    const canGo = (to?: B) => to && isBox(to) && fits(blocks, found.block, { row: to.id });
    if (canGo(below)) {
      return { row: sure(below).id, index: 0 };
    }
    return canGo(above) ? { row: sure(above).id, index: blocksOf(sure(above)).length } : undefined;
  }
  const around = row !== undefined && find(blocks, row);
  if (!around) {
    return;
  }
  if (way === 'out') {
    return { ...around.place, index: around.place.index + 1 };
  }
  if (column === undefined || !isRow(around.block)) {
    return;
  }
  const next = column + (way === 'before' ? -1 : 1);
  const target = columnsOf(around.block)[next];
  return target && { row, column: next, index: target.blocks.length };
}

/** Where a selection of several blocks starts, and where it goes on. */
interface Range<B> {
  blocks: B[];
  start: string;
  end: string;
}

/**
 * The blocks from one to another. They are always next to each other in one list, so for blocks in
 * other lists it takes what is around them.
 */
export function rangeOf<B extends Node>(
  blocks: B[],
  start: string,
  end: string,
): Range<B> | undefined {
  const at = (id: string) => blocks.findIndex((block) => has(inOrder([block]), id));
  const [from, to] = [at(start), at(end)];
  if (from < 0 || to < 0) {
    return;
  }
  if (from === to) {
    for (const [list] of listsIn(sure(blocks[from]))) {
      const inside = rangeOf(list, start, end);
      if (inside) {
        return inside;
      }
    }
  }
  return {
    blocks: blocks.slice(Math.min(from, to), Math.max(from, to) + 1),
    start: sure(blocks[from]).id,
    end: sure(blocks[to]).id,
  };
}

/** The block after or before one, in the same list. */
export function beside<B extends Node>(blocks: B[], id: string, by: 1 | -1): string | undefined {
  const at = blocks.findIndex((block) => block.id === id);
  if (at >= 0) {
    return blocks[at + by]?.id;
  }
  for (const [list] of blocks.flatMap((block) => listsIn(block))) {
    if (has(inOrder(list), id)) {
      return beside(list, id, by);
    }
  }
}

/** Puts others in the place of blocks that are next to each other. */
export const replaceAll = <B extends Node>(blocks: B[], ids: string[], next: NoInfer<B>[]): B[] =>
  change(blocks, (list, spot) => {
    const at = list.findIndex(({ id }) => id === ids[0]);
    if (at < 0 || !next.every((block) => fits(blocks, block, spot))) {
      return list;
    }
    return list.toSpliced(at, ids.length, ...next);
  });

/** Adds blocks and keeps them together, at the closest place where all of them fit. */
export const insertAll = <B extends Node>(blocks: B[], added: NoInfer<B>[], place: Place): B[] => {
  const { index, ...to } = added.reduce((to, block) => closestPlace(blocks, block, to), place);
  return change(blocks, (list, { row, column }) =>
    row === to.row && column === to.column ? list.toSpliced(index, 0, ...added) : list,
  );
};

/** Puts blocks under each other in a new column, see `putBeside`. */
export function insertBeside<B extends Node>(
  blocks: B[],
  added: NoInfer<B>[],
  to: Beside,
  newId: string,
): B[] {
  const [first, ...rest] = added;
  if (!first || !added.every((block) => fitsBeside(blocks, block, to.beside))) {
    return blocks;
  }
  const next = putBeside(blocks, first, to, newId);
  const place = find(next, first.id)?.place;
  return place ? insertAll(next, rest, { ...place, index: 1 }) : blocks;
}

/** The blocks from top to bottom, as someone meets them with the arrow keys. */
export const inOrder = <B extends Node>(blocks: B[]): B[] =>
  blocks.flatMap((block) => [block, ...listsIn(block).flatMap(([list]) => inOrder(list))]);

/** The steps to what someone selected, from the outside in. Empty for the whole document. */
export function pathTo<B extends Node>(blocks: B[], selected?: Step): Step[] {
  const found = selected && find(blocks, selected.id);
  if (!found) {
    return [];
  }
  const { id, column } = selected;
  const { block, place } = found;
  const inside = column !== undefined && isRow(block) && columnsOf(block)[column];
  const own: Step[] = inside ? [{ id }, { id, column }] : [{ id }];
  if (place.row === undefined) {
    return own;
  }
  return [...pathTo(blocks, { id: place.row, column: place.column }), ...own];
}

/** Puts other blocks in the place of one. */
export const swap = <B extends Node>(blocks: B[], id: string, next: NoInfer<B>[]): B[] =>
  change(blocks, (list) =>
    has(list, id) ? list.flatMap((block) => (block.id === id ? next : [block])) : list,
  );
