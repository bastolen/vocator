import type { Columns } from '../../../server/src/dashboard-layout.ts';
import { sure } from '../sure.ts';

/** Which column has a part, and at what place in it. */
export function placeOf(columns: Columns, id: string) {
  const column = columns.findIndex((ids) => ids.includes(id));
  return { column, index: columns[column]?.indexOf(id) ?? -1 };
}

/** `index` is the place between the other parts of that column. */
export const movePart = (columns: Columns, id: string, to: number, index: number) =>
  columns.map((ids, column) => {
    const others = ids.filter((other) => other !== id);
    return column === to ? others.toSpliced(index, 0, id) : others;
  }) as Columns;

export const removePart = (columns: Columns, id: string) =>
  columns.map((ids) => ids.filter((other) => other !== id)) as Columns;

/** At the end of the column with the fewest parts. */
export function addPart(columns: Columns, id: string) {
  const to = columns[1].length < columns[0].length ? 1 : 0;
  return movePart(columns, id, to, columns[to].length);
}

/** One place up or down. When the columns are under each other, it goes on in the other one. */
export function stepPart(columns: Columns, id: string, by: -1 | 1, wide: boolean) {
  const { column, index } = placeOf(columns, id);
  const next = index + by;
  if (next >= 0 && next < sure(columns[column]).length) {
    return movePart(columns, id, column, next);
  }
  const other = columns[column + by];
  if (wide || !other) {
    return columns;
  }
  return movePart(columns, id, column + by, by > 0 ? 0 : other.length);
}

/** To the other column, next to where it was. */
export function crossPart(columns: Columns, id: string) {
  const { column, index } = placeOf(columns, id);
  const to = 1 - column;
  return movePart(columns, id, to, Math.min(index, sure(columns[to]).length));
}
