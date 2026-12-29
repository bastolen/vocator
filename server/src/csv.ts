import { fail } from './errors.ts';

export interface CsvRow {
  /** As a spreadsheet counts them, also the empty ones. */
  number: number;
  cells: string[];
}

/** How a file was made. */
export interface CsvFormat {
  encoding: 'utf-8' | 'windows-1252';
  separator: string;
}

/** Where the reading goes on: after this many bytes, and after the row with this number. */
export interface CsvPlace {
  position: number;
  row: number;
}

const separators = [',', ';', '\t', '|'];

/**
 * Finds the separator in the first bytes of a file, and where the first row begins. Reading goes on in
 * bytes, because a file can be larger than the memory. In UTF-8 and Windows-1252, no letter has a byte
 * that looks like a separator, a quote or the end of a line.
 */
export function findStart(start: Buffer): CsvPlace & { separator: string } {
  const text = start.toString('latin1');
  const mark = text.startsWith('\xef\xbb\xbf') ? 3 : 0;
  // Excel can say in the first line which separator it is.
  const [line, said] = /^sep=(.)\r?\n/i.exec(text.slice(mark, mark + 10)) ?? [];
  if (line && said) {
    return { separator: said, position: mark + line.length, row: 1 };
  }
  return { separator: findSeparator(text.slice(mark)), position: mark, row: 0 };
}

/** The one that gives the most columns, with the same number in most rows. */
function findSeparator(text: string) {
  // Enough for some rows.
  const start = text.slice(0, 100_000);
  let best = { separator: ',', score: 0 };
  for (const separator of separators) {
    const sizes: number[] = [];
    try {
      for (const { cells } of splitRows(start, separator, start.length === text.length)) {
        if (sizes.push(cells.length) === 20) {
          break;
        }
      }
    } catch {
      // A quote that does not end here can end later, or with another separator.
    }
    const [first = 0] = sizes;
    const same = sizes.filter((size) => size === first).length / (sizes.length || 1);
    const score = first > 1 ? first * same : 0;
    if (score > best.score) {
      best = { separator, score };
    }
  }
  return best.separator;
}

/**
 * Reads the rows in a part of a file, and says after each where the next one begins. It leaves out the
 * empty ones, and the last one when it goes on after this part.
 */
export function* readRows(
  part: Buffer,
  from: CsvPlace,
  { encoding, separator }: CsvFormat,
  isLast: boolean,
): Generator<CsvRow & { next: CsvPlace }> {
  const decoder = new TextDecoder(encoding);
  const decode = (cell: string) =>
    /[\x80-\xff]/.test(cell) ? decoder.decode(Buffer.from(cell, 'latin1')) : cell;
  let number = from.row;
  for (const { cells, end } of splitRows(part.toString('latin1'), separator, isLast)) {
    number++;
    if (!cells.some((cell) => cell.trim())) {
      continue;
    }
    const next = { position: from.position + end, row: number };
    yield { number, cells: cells.map(decode), next };
  }
}

/** Reads the rows one by one. It stops before a row that can go on in the next part of the file. */
function* splitRows(text: string, separator: string, isLast: boolean) {
  const split = separator.charCodeAt(0);
  let at = 0;
  while (at < text.length) {
    const cells: string[] = [];
    for (;;) {
      let cell = '';
      if (text[at] === '"') {
        for (at++; ;) {
          const end = text.indexOf('"', at);
          // The quote can end in the next part.
          if (end === -1) {
            if (isLast) {
              throw badQuote();
            }
            return;
          }
          cell += text.slice(at, end);
          at = end + 1;
          if (text[at] !== '"') {
            break;
          }
          cell += '"';
          at++;
        }
      }
      // Also what stands after a quote, although nothing should.
      const start = at;
      while (at < text.length) {
        const sign = text.charCodeAt(at);
        if (sign === split || sign === 10 || sign === 13) {
          break;
        }
        at++;
      }
      cells.push(cell + text.slice(start, at));
      if (at === text.length || text.charCodeAt(at) !== split) {
        break;
      }
      at++;
    }
    // A return at the end of this part can have its other half in the next one.
    if (!isLast && at >= text.length - 1 && text[at] !== '\n') {
      return;
    }
    if (text[at] === '\r') {
      at++;
    }
    if (text[at] === '\n') {
      at++;
    }
    yield { cells, end: at };
  }
}

/**
 * Counts the letters that only make sense in UTF-8, and the bytes that do not. A file with only the
 * second kind is what Excel on Windows makes, unless someone chooses UTF-8.
 */
export function countLetters(part: Buffer) {
  const text = new TextDecoder('utf-8').decode(part);
  let [good, bad] = [0, 0];
  for (const [letter] of text.matchAll(/[^\0-\x7f]/gu)) {
    if (letter === '\ufffd') {
      bad++;
    } else {
      good++;
    }
  }
  return { good, bad };
}

/**
 * Turns a part of a UTF-16 file into UTF-8. Says how many bytes it used, because the last letter can go
 * on in the next part.
 */
export function fromUtf16(part: Buffer, encoding: 'utf-16le' | 'utf-16be') {
  let used = part.length - (part.length % 2);
  if (used >= 2) {
    const last =
      encoding === 'utf-16le' ? part.readUInt16LE(used - 2) : part.readUInt16BE(used - 2);
    if (last >= 0xd800 && last < 0xdc00) {
      used -= 2;
    }
  }
  const text = new TextDecoder(encoding).decode(part.subarray(0, used));
  return { used, bytes: Buffer.from(text) };
}

export function utf16Of(start: Buffer) {
  if (start[0] === 0xff && start[1] === 0xfe) {
    return 'utf-16le';
  }
  if (start[0] === 0xfe && start[1] === 0xff) {
    return 'utf-16be';
  }
}

/** One row as CSV, for rows that do not come from a file. */
export const toCsv = (cells: string[]) =>
  `${cells.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')}\n`;

export const notCsv = () => fail(400, 'This is not a CSV file.', 'import-not-csv');
export const badQuote = () => fail(400, 'A quote in this file never ends.', 'import-quote');
