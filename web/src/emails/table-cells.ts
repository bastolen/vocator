import {
  isGoodLink,
  tableLimits,
  type Part,
  type Table,
} from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import { isColor } from './look.ts';

/** What changes in a table. It knows nothing of the screen, except for reading HTML. */

export const columnsOf = ({ rows }: Table) => sure(rows[0]).length;

function withAligns(table: Table, change: (aligns: NonNullable<Table['aligns']>) => void): Table {
  if (!table.aligns) {
    return table;
  }
  const aligns = Array.from(
    { length: columnsOf(table) },
    (_, at) => sure(table.aligns)[at] ?? 'start',
  );
  change(aligns);
  return { ...table, aligns };
}

const move = <T>(all: T[], from: number, to: number) =>
  all.toSpliced(from, 1).toSpliced(to, 0, sure(all[from]));

export const addRow = (table: Table, at: number): Table => ({
  ...table,
  rows: table.rows.toSpliced(
    at,
    0,
    Array.from({ length: columnsOf(table) }, () => []),
  ),
});
export const removeRow = (table: Table, at: number): Table => ({
  ...table,
  rows: table.rows.toSpliced(at, 1),
});
export const moveRow = (table: Table, from: number, to: number): Table => ({
  ...table,
  rows: move(table.rows, from, to),
});

export const addColumn = (table: Table, at: number): Table => ({
  ...withAligns(table, (aligns) => aligns.splice(at, 0, 'start')),
  rows: table.rows.map((cells) => cells.toSpliced(at, 0, [])),
});
export const removeColumn = (table: Table, at: number): Table => ({
  ...withAligns(table, (aligns) => aligns.splice(at, 1)),
  rows: table.rows.map((cells) => cells.toSpliced(at, 1)),
});
export const moveColumn = (table: Table, from: number, to: number): Table => ({
  ...withAligns(table, (aligns) => aligns.splice(to, 0, ...aligns.splice(from, 1))),
  rows: table.rows.map((cells) => move(cells, from, to)),
});

export const setAlign = (
  table: Table,
  column: number,
  align: NonNullable<Table['aligns']>[number],
): Table =>
  withAligns({ ...table, aligns: table.aligns ?? [] }, (aligns) => (aligns[column] = align));

export const setCell = (table: Table, row: number, column: number, text: Part[]): Table => ({
  ...table,
  rows: table.rows.with(row, sure(table.rows[row]).with(column, text)),
});

/** Puts cells over the ones that are there. The table grows when it has to, up to its limits. */
export function fillCells(table: Table, row: number, column: number, cells: Part[][][]) {
  const wide = column + Math.max(...cells.map(({ length }) => length));
  const high = row + cells.length;
  let next = table;
  while (columnsOf(next) < Math.min(wide, tableLimits.columns)) {
    next = addColumn(next, columnsOf(next));
  }
  while (next.rows.length < Math.min(high, tableLimits.rows)) {
    next = addRow(next, next.rows.length);
  }
  const rows = next.rows.map((old, at) =>
    old.map((text, across) => cells[at - row]?.[across - column] ?? text),
  );
  return {
    table: { ...next, rows },
    /** Whether some of it did not fit. */
    cut: wide > tableLimits.columns || high > tableLimits.rows,
  };
}

/** The cells in text from a spreadsheet: a tab between cells, and quotes around one with lines. */
export function readTabs(text: string): Part[][][] | undefined {
  if (!text.includes('\t')) {
    return;
  }
  const cells = [['']];
  let quoted = false;
  const letters = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let at = 0; at < letters.length; at++) {
    const letter = sure(letters[at]);
    const row = sure(cells.at(-1));
    if (quoted) {
      if (letter !== '"') {
        row[row.length - 1] += letter;
      } else if (letters[at + 1] === '"') {
        row[row.length - 1] += sure(letters[at++]);
      } else {
        quoted = false;
      }
    } else if (letter === '\t') {
      row.push('');
    } else if (letter === '\n') {
      cells.push(['']);
    } else if (letter === '"' && !row.at(-1)) {
      quoted = true;
    } else {
      row[row.length - 1] += letter;
    }
  }
  return cells.map((row) => row.map((text) => (text ? [{ type: 'text', text }] : [])));
}

/** The cells of the first table in HTML. One cell is only a text, so that is not a table. */
export function readHtml(html: string): Part[][][] | undefined {
  if (!/<table/i.test(html)) {
    return;
  }
  // Nothing in here loads or runs.
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
  if (!table) {
    return;
  }
  const cells: Part[][][] = [...table.rows].slice(0, 1000).map(() => []);
  cells.forEach((row, at) => {
    let column = 0;
    for (const cell of sure(table.rows[at]).cells) {
      // A cell from a row above can reach to here.
      while (row[column]) {
        column++;
      }
      const wide = Math.min(cell.colSpan, 100);
      for (let down = 0; down < Math.max(cell.rowSpan, 1); down++) {
        for (let across = 0; across < wide; across++) {
          const target = cells[at + down];
          if (target) {
            target[column + across] = down || across ? [] : readParts(cell);
          }
        }
      }
      column += wide;
    }
  });
  const full = cells
    .map((row) => Array.from(row, (parts) => parts ?? []))
    .filter(({ length }) => length);
  return full.flat().length > 1 ? full : undefined;
}

function readParts(cell: Element): Part[] {
  const parts: Extract<Part, { type: 'text' }>[] = [];
  type Look = Omit<Extract<Part, { type: 'text' }>, 'type' | 'text'>;
  function add(text: string, look: Look) {
    const last = parts.at(-1);
    if (/^[ \n]/.test(text) && (!last || /[ \n]$/.test(last.text))) {
      text = text.replace(/^ +/, '');
    }
    if (text) {
      parts.push({ type: 'text', text, ...look });
    }
  }
  /** Reads the text in a pasted cell with its look, and leaves out the rest of the HTML. */
  function read(node: Node, look: Look) {
    if (node.nodeType === Node.TEXT_NODE) {
      return add(
        sure(node.nodeValue)
          .replace(/[^\S\u00a0]+/g, ' ')
          .replaceAll('\u00a0', ' '),
        look,
      );
    }
    if (!(node instanceof Element) || node.matches('style, script, template')) {
      return;
    }
    if (node.matches('br')) {
      return add('\n', look);
    }
    if (node.matches('p, div, li') && parts.length && !sure(parts.at(-1)).text.endsWith('\n')) {
      add('\n', look);
    }
    const { style } = node as HTMLElement;
    const weight = style?.fontWeight;
    const bold = weight ? /^bold|^[6-9]00$/.test(weight) : node.matches('b, strong') || look.bold;
    const italic = style?.fontStyle
      ? style.fontStyle === 'italic'
      : node.matches('i, em') || look.italic;
    const link = node.matches('a[href]') ? sure(node.getAttribute('href')).trim() : look.link;
    const line = style?.textDecorationLine || style?.textDecoration || '';
    const underline = line.includes('underline') || node.matches('u') || look.underline;
    const strike = line.includes('line-through') || node.matches('s, del, strike') || look.strike;
    const { color: own } = (node as HTMLElement).dataset;
    const color = isColor(own) ? own : look.color;
    const next: Look = {
      ...(bold && { bold: true }),
      ...(italic && { italic: true }),
      ...(underline && { underline: true }),
      ...(strike && { strike: true }),
      ...(color && { color }),
      ...(link !== undefined && isGoodLink(link) && { link }),
    };
    node.childNodes.forEach((child) => read(child, next));
  }
  read(cell, {});
  const last = parts.at(-1);
  if (last) {
    last.text = last.text.trimEnd();
  }
  return parts.filter(({ text }) => text);
}
