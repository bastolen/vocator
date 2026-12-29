import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ColumnsIcon,
  ColumnsPlusLeftIcon,
  ColumnsPlusRightIcon,
  RowsIcon,
  RowsPlusBottomIcon,
  RowsPlusTopIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { memo, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';

import {
  cx,
  IconButton,
  Menu,
  Switch,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { tableLimits, type Part, type Table } from '../../../server/src/email-content.ts';
import { mix } from '../../../server/src/email-style.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { boxCss, classesOf, groupsOf, textCss } from './look.ts';
import { Align, behindOf } from './style-panel.tsx';
import {
  addColumn,
  addRow,
  columnsOf,
  fillCells,
  moveColumn,
  moveRow,
  readHtml,
  readTabs,
  removeColumn,
  removeRow,
  setAlign,
  setCell,
} from './table-cells.ts';
import { TextPart, useTextButtons } from './text-part.tsx';
import { emailWords } from './words.ts';

interface Spot {
  row: number;
  column: number;
}

/** What a cell can do. It stays the same object, so typing in one cell does not draw them all. */
interface CellActions {
  write: (at: Spot, text: Part[]) => void;
  paste: (at: Spot, data: DataTransfer) => boolean;
  enter: (at: Spot) => void;
  active: ReturnType<typeof useTextButtons>['onActive'];
}

const Cell = memo(function Cell({
  row,
  column,
  text,
  label,
  empty,
  hintId,
  actions,
}: Spot & {
  text: Part[];
  label: string;
  empty?: string;
  hintId: string;
  actions: CellActions;
}) {
  return (
    <div onFocus={() => actions.enter({ row, column })}>
      <TextPart
        kind="cell"
        lines={[{ text }]}
        label={label}
        empty={empty}
        hintId={hintId}
        onLines={([line]) => actions.write({ row, column }, line?.text ?? [])}
        onActive={actions.active}
        onPaste={(data) => actions.paste({ row, column }, data)}
      />
    </div>
  );
});

export function TableBlock({ block, label, tools }: { block: Table; label: string; tools: Tools }) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const grid = useRef<HTMLTableElement>(null);
  const { onActive, buttons } = useTextButtons(block, tools);
  /** The cell where someone was last. The buttons for rows and columns are about this one. */
  const [spot, setSpot] = useState<Spot>({ row: 0, column: 0 });
  const { rows, aligns, headerRow, headerColumn, striped, caption } = block;
  const count = columnsOf(block);
  const row = Math.min(spot.row, rows.length - 1);
  const column = Math.min(spot.column, count - 1);
  const isChosen = tools.selected?.id === block.id;
  const hintId = `${block.id}-keys`;

  function go(to: Spot) {
    const cell = grid.current?.rows[to.row]?.cells[to.column];
    const box = cell?.querySelector<HTMLElement>('[role=textbox]');
    if (!box) {
      return;
    }
    box.focus();
    box.scrollIntoView({ block: 'nearest' });
    getSelection()?.selectAllChildren(box);
    getSelection()?.collapseToEnd();
  }
  function change(next: Table, to: Spot) {
    flushSync(() => {
      tools.change(next, '');
      setSpot(to);
    });
    go(to);
  }

  // Tiptap can call these after a change from elsewhere, so they need the newest block.
  const now = useNewest({ block, tools, change, text, number });
  const [actions] = useState<CellActions>(() => ({
    write({ row, column }, parts) {
      const { block, tools } = now.current;
      if (block.rows[row]?.[column]) {
        tools.change(setCell(block, row, column, parts));
      }
    },
    paste(at, data) {
      const cells = readHtml(data.getData('text/html')) ?? readTabs(data.getData('text/plain'));
      if (!cells) {
        return false;
      }
      const { block, change, text, number } = now.current;
      const { table, cut } = fillCells(block, at.row, at.column, cells);
      change(table, at);
      if (cut) {
        toast({
          kind: 'info',
          title: text.notAllPasted,
          detail: text.notAllPastedText(number(tableLimits.rows), number(tableLimits.columns)),
        });
      }
      return true;
    },
    enter: setSpot,
    active: onActive,
  }));

  /**
   * The keys in a table: Tab goes to the next cell, and up and down to another row from the edge of
   * a text.
   */
  function keys(event: KeyboardEvent<HTMLTableElement>) {
    const cell = (event.target as HTMLElement).closest<HTMLTableCellElement>('td, th');
    if (!cell || event.altKey || event.metaKey || event.ctrlKey) {
      return;
    }
    const at = { row: sure(cell.parentElement).dataset.at, column: cell.cellIndex };
    const row = Number(at.row);
    const { column } = at;
    if (event.key === 'Tab') {
      const place = row * count + column + (event.shiftKey ? -1 : 1);
      const to = { row: Math.floor(place / count), column: place % count };
      // Before the first cell, or after the last one of a full table, Tab leaves as everywhere.
      if (place < 0 || to.row >= tableLimits.rows) {
        return;
      }
      event.preventDefault();
      if (to.row < rows.length) {
        go(to);
      } else {
        change(addRow(block, rows.length), to);
      }
    }
    if (event.shiftKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
      return;
    }
    // Only from the first or the last line of the cell.
    const range = getSelection()?.rangeCount ? sure(getSelection()).getRangeAt(0) : undefined;
    const caret = range?.getClientRects()[0];
    const box = sure(cell.querySelector('[role=textbox]')).getBoundingClientRect();
    const up = event.key === 'ArrowUp';
    if (caret && (up ? caret.top - box.top > 12 : box.bottom - caret.bottom > 12)) {
      return;
    }
    const to = row + (up ? -1 : 1);
    if (to < 0 || to >= rows.length) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    go({ row: to, column });
  }

  // The menu gives the focus back to its button first.
  const item = (
    label: string,
    icon: typeof RowsIcon,
    can: boolean,
    make: () => Table,
    to: Partial<Spot> = {},
  ): MenuItem => ({
    label,
    icon,
    disabled: !can,
    // eslint-disable-next-line react-hooks/refs -- This only runs after a choice from the menu.
    onSelect: () => requestAnimationFrame(() => change(make(), { row, column, ...to })),
  });
  const roomDown = rows.length < tableLimits.rows;
  const roomAcross = count < tableLimits.columns;
  const rtl = tools.direction === 'rtl';
  const [before, after] = rtl
    ? [ColumnsPlusRightIcon, ColumnsPlusLeftIcon]
    : [ColumnsPlusLeftIcon, ColumnsPlusRightIcon];
  const [back, forth] = rtl ? [ArrowRightIcon, ArrowLeftIcon] : [ArrowLeftIcon, ArrowRightIcon];
  const rowItems = [
    item(text.rowAbove, RowsPlusTopIcon, roomDown, () => addRow(block, row)),
    item(text.rowBelow, RowsPlusBottomIcon, roomDown, () => addRow(block, row + 1), {
      row: row + 1,
    }),
    item(text.rowUp, ArrowUpIcon, row > 0, () => moveRow(block, row, row - 1), { row: row - 1 }),
    item(text.rowDown, ArrowDownIcon, row < rows.length - 1, () => moveRow(block, row, row + 1), {
      row: row + 1,
    }),
    item(text.deleteRow, TrashIcon, rows.length > 1, () => removeRow(block, row), {
      row: Math.min(row, rows.length - 2),
    }),
  ];
  const columnItems = [
    item(text.addColumnBefore, before, roomAcross, () => addColumn(block, column)),
    item(text.addColumnAfter, after, roomAcross, () => addColumn(block, column + 1), {
      column: column + 1,
    }),
    item(text.moveColumnBefore, back, column > 0, () => moveColumn(block, column, column - 1), {
      column: column - 1,
    }),
    item(
      text.moveColumnAfter,
      forth,
      column < count - 1,
      () => moveColumn(block, column, column + 1),
      { column: column + 1 },
    ),
    item(text.deleteColumn, TrashIcon, count > 1, () => removeColumn(block, column), {
      column: Math.min(column, count - 2),
    }),
  ];

  /** What nobody chose is not kept. */
  function turn(key: 'headerRow' | 'headerColumn' | 'striped', on: boolean) {
    const { [key]: _, ...rest } = block;
    tools.change({ ...rest, ...(on && { [key]: true }) }, '');
  }
  function turnCaption(on: boolean) {
    const { caption: _, ...rest } = block;
    tools.change({ ...rest, ...(on && { caption: [] }) }, '');
  }

  const final = finalOf(block, tools);
  const { border, innerPadding } = final;
  const groups = groupsOf(tools.blocks, { id: block.id });
  const surface = behindOf(tools.look, tools.email, groups, block, final);
  const line = border?.width ? `${border.style} ${border.color}` : undefined;

  const draw = (cells: Part[][], at: number) => (
    <tr
      key={at}
      data-at={at}
      style={{
        background:
          striped && (at - (headerRow ? 1 : 0)) % 2 === 1
            ? mix(surface, final.color, 0.06)
            : undefined,
      }}
    >
      {cells.map((parts, across) => {
        const isHeader = headerRow && at === 0;
        const Tag = isHeader || (headerColumn && across === 0) ? 'th' : 'td';
        return (
          <Tag
            // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
            key={across}
            scope={Tag === 'th' ? (isHeader ? 'col' : 'row') : undefined}
            className={cx(
              'min-w-10 align-top',
              isChosen && at === row && across === column && 'shadow-[inset_0_0_0_1.5px_#7a1f45]',
            )}
            style={{
              ...boxCss({ padding: innerPadding }),
              ...(line && {
                border: `${sure(border).width}px ${line}`,
                borderBottom: `${sure(border).width + (isHeader ? 1 : 0)}px ${line}`,
              }),
              fontWeight: Tag === 'th' || final.bold ? 700 : 400,
              textAlign: aligns?.[across] ?? final.align,
            }}
          >
            <Cell
              row={at}
              column={across}
              text={parts}
              label={text.cellAt(number(at + 1), number(across + 1))}
              empty={isHeader && !parts.length ? text.writeHere.header : undefined}
              hintId={hintId}
              actions={actions}
            />
          </Tag>
        );
      })}
    </tr>
  );
  const lines = rows.map(draw);

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      extra={
        <>
          <Menu
            items={rowItems}
            trigger={(open) => (
              <IconButton {...open} icon={RowsIcon} label={text.tableRow(number(row + 1))} />
            )}
          />
          <Menu
            items={columnItems}
            trigger={(open) => (
              <IconButton {...open} icon={ColumnsIcon} label={text.columnAt(number(column + 1))} />
            )}
          />
          {buttons}
        </>
      }
      settings={
        <>
          <div>
            <Switch
              label={text.headerRow}
              on={!!headerRow}
              onChange={(on) => turn('headerRow', on)}
            />
            <Switch
              label={text.headerColumn}
              on={!!headerColumn}
              onChange={(on) => turn('headerColumn', on)}
            />
            <Switch label={text.striped} on={!!striped} onChange={(on) => turn('striped', on)} />
            <Switch label={text.caption} on={!!caption} onChange={turnCaption} />
          </div>
          <Align
            label={text.alignColumn(number(column + 1))}
            direction={tools.direction}
            value={aligns?.[column] ?? final.align}
            onChange={(align) => tools.change(setAlign(block, column, align), '')}
          />
          {count > 4 && <p className="text-small text-text-muted">{text.manyColumns}</p>}
          <p id={hintId} className="text-small text-text-muted">
            {text.tableKeys}
          </p>
        </>
      }
      onEnter={() => go({ row, column })}
    >
      {/* The look is that of server/src/email-blocks/table.ts. */}
      <div
        className={cx(
          'overflow-x-auto [&_a]:text-(--link) [&_a]:underline',
          classesOf('table', block.id, block.style),
        )}
        style={{
          ...boxCss({ ...final, border: undefined }),
          ...textCss(final),
          textAlign: 'start',
        }}
      >
        {caption && (
          <div className="pb-2">
            <TextPart
              kind="button"
              lines={[{ text: caption }]}
              label={`${label}, ${text.caption.toLowerCase()}`}
              empty={text.writeHere.caption}
              onLines={([line]) =>
                tools.change({ ...now.current.block, caption: line?.text ?? [] })
              }
              onActive={onActive}
            />
          </div>
        )}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The keys come from what is inside it. */}
        <table ref={grid} onKeyDown={keys} className="w-full border-collapse">
          {headerRow && <thead>{lines[0]}</thead>}
          <tbody>{headerRow ? lines.slice(1) : lines}</tbody>
        </table>
      </div>
    </Frame>
  );
}
