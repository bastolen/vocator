import { sql, type Kysely, type Selectable } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import {
  badQuote,
  countLetters,
  findStart,
  fromUtf16,
  notCsv,
  readRows,
  utf16Of,
  type CsvFormat,
  type CsvPlace,
  type CsvRow,
} from './csv.ts';
import { fail } from './errors.ts';
import { sure } from './sure.ts';

export const importLimits = {
  bytes: 10 * 1024 ** 3,
  /** Of what comes at the same time. Many proxies refuse more than 1 MB. */
  piece: 1_000_000,
  row: 4 * 1024 * 1024,
  columns: 500,
};
/** How much of a file is one row in the table. */
const partSize = 128 * 1024;

type SavedImport = Selectable<Database['contactImports']>;

/** Adds the next bytes of a file, and counts the rows in it. Says how many bytes it used. */
export async function addToFile(
  db: Kysely<Database>,
  one: SavedImport,
  piece: Buffer,
  isLast: boolean,
) {
  const received = Number(one.received);
  let stored = Number(one.stored);
  const utf16 = received ? one.utf16 : (utf16Of(piece) ?? null);
  let used = piece.length;
  let bytes = piece;
  if (utf16) {
    ({ used, bytes } = fromUtf16(piece, utf16));
  }
  // Half a letter at the end means nothing.
  if (isLast) {
    used = piece.length;
  }
  // A picture or a spreadsheet has these, and a text never does.
  if (bytes.includes(0)) {
    throw notCsv();
  }

  const format: CsvFormat = { encoding: 'utf-8', separator: one.separator };
  let first = { position: Number(one.firstPosition), row: one.firstRow };
  let counted: CsvPlace = { position: Number(one.countedPosition), row: one.countedRow };
  if (!received) {
    const { separator, ...start } = findStart(bytes);
    format.separator = separator;
    first = counted = start;
  }

  // The last row of the piece before this one went on.
  const rest = await readFile(db, one.id, counted.position, stored - counted.position);
  await saveParts(db, one.id, stored, bytes);
  stored += bytes.length;
  const part = Buffer.concat([rest, bytes.subarray(received ? 0 : first.position)]);
  let { lines, columns } = one;
  const start = counted.position;
  for (const { cells, next } of readRows(part, counted, format, isLast)) {
    lines++;
    columns = Math.max(columns, cells.length);
    counted = next;
  }
  if (columns > importLimits.columns) {
    throw tooLarge();
  }
  if (stored - counted.position > importLimits.row) {
    throw badQuote();
  }
  if (isLast && !lines) {
    throw fail(400, 'There is nothing in this file.', 'import-empty');
  }
  // Up to the end of a row, so no letter is cut in two.
  const letters = countLetters(part.subarray(0, counted.position - start));
  const good = Number(one.goodLetters) + letters.good;
  const bad = Number(one.badLetters) + letters.bad;
  await db
    .updateTable('contactImports')
    .set({
      ...{ received: received + used, stored, utf16, separator: format.separator },
      ...{ firstPosition: first.position, firstRow: first.row, lines, columns },
      ...{ countedPosition: counted.position, countedRow: counted.row },
      ...{ goodLetters: good, badLetters: bad },
      encoding: bad && !good ? 'windows-1252' : 'utf-8',
      ...(isLast && { status: 'ready' }),
      workedAt: new Date(),
    })
    .where('id', '=', one.id)
    .execute();
  return used;
}

async function saveParts(db: Kysely<Database>, importId: string, from: number, bytes: Buffer) {
  for (let at = 0; at < bytes.length; at += partSize) {
    await db
      .insertInto('contactImportFiles')
      .values({ importId, position: from + at, bytes: bytes.subarray(at, at + partSize) })
      .execute();
  }
}

/** Reads a part of what is saved. */
async function readFile(db: Kysely<Database>, importId: string, from: number, length: number) {
  if (length <= 0) {
    return Buffer.alloc(0);
  }
  const { rows } = await sql<{ position: string; bytes: Buffer }>`
    select position, bytes from contact_import_files
    where import_id = ${importId} and position < ${from + length} and position >= (
      select max(position) from contact_import_files
      where import_id = ${importId} and position <= ${from}
    )
    order by position`.execute(db);
  if (!rows.length) {
    return Buffer.alloc(0);
  }
  const start = from - Number(sure(rows[0]).position);
  return Buffer.concat(rows.map(({ bytes }) => bytes)).subarray(start, start + length);
}

/** Reads the next rows of a file that is there completely. */
export async function readNext(
  db: Kysely<Database>,
  one: Pick<SavedImport, 'id' | 'stored' | 'encoding' | 'separator'>,
  from: CsvPlace,
  count: number,
) {
  const end = Number(one.stored);
  for (let size = partSize; ; size *= 4) {
    const part = await readFile(db, one.id, from.position, size);
    const isLast = from.position + part.length >= end;
    const rows: (CsvRow & { next: CsvPlace })[] = [];
    for (const row of readRows(part, from, one, isLast)) {
      if (rows.push(row) === count) {
        break;
      }
    }
    if (rows.length === count || isLast) {
      return rows;
    }
    // Enough for now, when it is not only a piece of one very long row.
    if (rows.length && size >= importLimits.row) {
      return rows;
    }
    if (size > 4 * importLimits.row) {
      throw badQuote();
    }
  }
}

export const firstPlace = (one: SavedImport): CsvPlace => ({
  ...{ position: Number(one.firstPosition), row: one.firstRow },
});

export const forgetFile = (db: Kysely<Database>, importId: string) =>
  db.deleteFrom('contactImportFiles').where('importId', '=', importId).execute();

export const tooLarge = () =>
  fail(413, 'This file is too large, or has too many columns.', 'import-too-large');
