import { expect, test } from 'vitest'
import { readCsv } from './csv.ts'
import { findDateOrder, readCell, readForField } from './import-values.ts'

const read = (file: string | Buffer) => [...readCsv(Buffer.from(file))]
const cells = (file: string | Buffer) => read(file).map(({ cells }) => cells)

test('finds out the separator', () => {
  const two = [
    ['Email', 'Name'],
    ['a@example.com', 'Ada'],
  ]
  for (const separator of [',', ';', '\t', '|']) {
    expect(cells(two.map((row) => row.join(separator)).join('\r\n'))).toEqual(two)
  }
  expect(cells('Name;City\nDe Wit, Sanne;Utrecht, NL\nBakker, Jo;Ede')[1]).toEqual([
    ...['De Wit, Sanne', 'Utrecht, NL'],
  ])
  expect(cells('sep=|\r\na|b,c')).toEqual([['a', 'b,c']])
  expect(cells('Email\na@example.com')).toEqual([['Email'], ['a@example.com']])
})

test('reads quotes, lines in a cell and empty rows', () => {
  expect(read('a,b\n"one ""two""","x\ny"\n\n,\nlast,')).toEqual([
    { number: 1, cells: ['a', 'b'] },
    { number: 2, cells: ['one "two"', 'x\ny'] },
    { number: 5, cells: ['last', ''] },
  ])
  expect(cells('5" pipe,b\nc,d')).toEqual([
    ['5" pipe', 'b'],
    ['c', 'd'],
  ])
  expect(() => read('a,b\n"never ends,c')).toThrow(/row 2/)
})

test('finds out the characters', () => {
  const text = 'Naam;Plaats\nZoë;Łódź'
  expect(cells(`\ufeff${text}`)[1]).toEqual(['Zoë', 'Łódź'])
  expect(cells(Buffer.from(`\ufeff${text}`, 'utf16le'))[1]).toEqual(['Zoë', 'Łódź'])
  expect(cells(Buffer.from('Naam;Plaats\nZoë;Café', 'latin1'))[1]).toEqual(['Zoë', 'Café'])
  expect(() => read(Buffer.from('PK\u0003\u0004\0\0'))).toThrow(/not a CSV/)
})

test('takes away what an export puts before a formula', () => {
  expect(readCell("'=1+1")).toBe('=1+1')
  expect(readCell("'s-Hertogenbosch")).toBe("'s-Hertogenbosch")
  expect(readCell(' +31 6 ')).toBe('+31 6')
})

test('reads what people write for each type of field', () => {
  const as = (type: 'number' | 'yes-no' | 'date', text: string, dates = 'day' as const) =>
    readForField({ type }, text, dates)
  expect([as('yes-no', 'Ja'), as('yes-no', 'FALSE'), as('yes-no', 'maybe')]).toEqual([
    ...[true, false, 'maybe'],
  ])
  expect([as('number', '12,5'), as('number', '1,234'), as('number', '1.5')]).toEqual([
    ...['12.5', '1,234', '1.5'],
  ])
  expect(as('date', '3-2-2026')).toBe('2026-02-03')
  expect(as('date', '2026-02-03 00:00:00')).toBe('2026-02-03')
  expect(readForField({ type: 'date' }, '2/13/2026', 'month')).toBe('2026-02-13')
  const options = ['Clay', 'Paint, oil'].map((label) => ({ label, value: label.toLowerCase() }))
  const choices = (text: string) => readForField({ type: 'choices', options }, text, 'day')
  expect(choices('Paint, oil')).toEqual(['Paint, oil'])
  expect(choices('Clay; Paint, oil')).toEqual(['Clay', 'Paint, oil'])
  expect(choices('clay,Clay')).toEqual(['clay', 'Clay'])
})

test('sees how dates are written', () => {
  expect(findDateOrder(['2026-01-02', ''])).toBe('year')
  expect(findDateOrder(['1-2-2026', '13-2-2026'])).toBe('day')
  expect(findDateOrder(['1/2/2026', '1/22/2026'])).toBe('month')
  expect(findDateOrder(['1/2/2026'])).toBeUndefined()
})
