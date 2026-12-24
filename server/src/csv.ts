import { fail } from './errors.ts'

export interface CsvRow {
  /** As a spreadsheet counts them, also the empty ones. */
  number: number
  cells: string[]
}

const separators = [',', ';', '\t', '|']

/**
 * Reads a CSV file, whatever program made it. It finds out the separator and the characters itself, and
 * leaves out empty rows.
 */
export function readCsv(file: Buffer): Iterable<CsvRow> {
  let text = decode(file)
  if (text.includes('\0')) throw notCsv()
  // Excel can say in the first line which separator it is.
  const [, said] = /^sep=(.)\r?\n/i.exec(text) ?? []
  if (said) text = text.slice(text.indexOf('\n') + 1)
  return rowsOf(text, said ?? findSeparator(text), said ? 1 : 0)
}

function decode(file: Buffer) {
  if (file[0] === 0xff && file[1] === 0xfe) return new TextDecoder('utf-16le').decode(file)
  if (file[0] === 0xfe && file[1] === 0xff) return new TextDecoder('utf-16be').decode(file)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file)
  } catch {
    // What Excel on Windows makes, unless someone chooses UTF-8.
    return new TextDecoder('windows-1252').decode(file)
  }
}

/** The one that gives the most columns, with the same number in most rows. */
function findSeparator(text: string) {
  // Enough for some rows. The last one can be cut off.
  const start = text.slice(0, 100_000)
  let best = { separator: ',', score: 0 }
  for (const separator of separators) {
    const sizes: number[] = []
    for (const { cells } of rowsOf(start, separator, 0, true)) {
      if (sizes.push(cells.length) === 20) break
    }
    const [first = 0] = sizes
    const same = sizes.filter((size) => size === first).length / sizes.length
    const score = first > 1 ? first * same : 0
    if (score > best.score) best = { separator, score }
  }
  return best.separator
}

function* rowsOf(
  text: string,
  separator: string,
  before: number,
  isPart = false,
): Generator<CsvRow> {
  let number = before
  let at = 0
  while (at < text.length) {
    const cells: string[] = []
    number++
    for (;;) {
      let cell = ''
      if (text[at] === '"') {
        for (at++; ;) {
          const end = text.indexOf('"', at)
          if (end === -1) {
            if (isPart) return
            throw fail(400, `The quote in row ${number} never ends.`, 'import-quote')
          }
          cell += text.slice(at, end)
          at = end + 1
          if (text[at] !== '"') break
          cell += '"'
          at++
        }
      }
      // Also what stands after a quote, although nothing should.
      const start = at
      while (at < text.length && text[at] !== separator && text[at] !== '\n' && text[at] !== '\r') {
        at++
      }
      cells.push(cell + text.slice(start, at))
      if (text[at] !== separator) break
      at++
    }
    if (text[at] === '\r') at++
    if (text[at] === '\n') at++
    if (cells.some((cell) => cell.trim())) yield { number, cells }
  }
}

export const notCsv = () => fail(400, 'This is not a CSV file.', 'import-not-csv')
