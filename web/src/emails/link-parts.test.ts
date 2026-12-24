import { expect, test } from 'vitest'
import { complete, linkOf, partsOfLink } from './link-parts.ts'

test('an address has its personal fields apart, and stays the same', () => {
  const link = 'https://example.com/{{email}}?name={{firstName|dear friend}}&a={{other}}'
  const parts = partsOfLink(link)
  expect(parts).toEqual([
    { type: 'text', text: 'https://example.com/' },
    { type: 'field', field: 'email', fallback: '' },
    { type: 'text', text: '?name=' },
    { type: 'field', field: 'firstName', fallback: 'dear friend' },
    { type: 'text', text: '&a={{other}}' },
  ])
  expect(linkOf(parts)).toBe(link)
  expect(partsOfLink('')).toEqual([])
  // What would end the field too early is left out.
  expect(linkOf([{ type: 'field', field: 'email', fallback: 'a}}b' }])).toBe('{{email|ab}}')
})

test('the start of an address is added, also with a personal field in it', () => {
  expect(complete(' example.com/?a={{firstName|dear friend}} ')).toBe(
    'https://example.com/?a={{firstName|dear friend}}',
  )
  expect(complete('info@example.com')).toBe('mailto:info@example.com')
  expect(complete('{{email}}')).toBe('{{email}}')
})
