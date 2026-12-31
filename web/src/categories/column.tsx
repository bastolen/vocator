import type { CategoryFilter } from '@vocator/plugin-kit/screen';
import type { Column } from '@vocator/ui-kit';

/** How much of the table the categories take. */
const part = 0.17;

/**
 * Puts the categories in a table, before the column with this id. The others get narrower, except the
 * one with the menu. Without categories, the table stays as it is.
 */
export function withCategories<Row extends { id: string }>(
  columns: Column<Row>[],
  { shown, tags }: CategoryFilter,
  title: string,
  before: string,
): Column<Row>[] {
  if (!shown) {
    return columns;
  }
  const at = columns.findIndex(({ id }) => id === before);
  const narrow = columns.map((column) =>
    column.width && column.id !== 'more'
      ? { ...column, width: `${(Number.parseFloat(column.width) * (1 - part)).toFixed(1)}%` }
      : column,
  );
  return narrow.toSpliced(at, 0, {
    ...{ id: 'categories', title, width: `${part * 100 - 1}%` },
    cell: ({ id }) => tags(id),
  });
}
