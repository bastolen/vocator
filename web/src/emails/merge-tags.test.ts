import { openTag, readTags, tagAt, tagOf } from '@vocator/ui-kit/merge-tags'
import { expect, test } from 'vitest'
import { fromDoc, toDoc } from './text-doc.ts'

const labels = { firstName: 'First name', lastName: 'Last name', email: 'Email address' }
const fields = Object.entries(labels).map(([id, label]) => ({ id, label }))
const read = (text: string) =>
  readTags(text, fields).map(({ text, field, fallback }) => [text, field, fallback])

test('a tag has a name and what to use when it is empty', () => {
  expect(read('Hi {{first name|there}}, {{ firstName }}{{EMAIL ADDRESS| a | b }}')).toEqual([
    ['{{first name|there}}', 'firstName', 'there'],
    ['{{ firstName }}', 'firstName', ''],
    ['{{EMAIL ADDRESS| a | b }}', 'email', 'a | b'],
  ])
})

test('a tag that is not a field is found as well', () => {
  expect(read('{{town}} {{first name.value}} {{first name|there {{}}')).toEqual([
    ['{{town}}', undefined, ''],
    ['{{first name.value}}', undefined, ''],
    ['{{first', undefined, ''],
    ['{{}}', undefined, ''],
  ])
  expect(read(`{{first name|${'a'.repeat(201)}}}`)[0]![1]).toBeUndefined()
})

test('the cursor goes to what to use when it is empty', () => {
  const show = ({ tag, from, to }: ReturnType<typeof openTag>) =>
    `${tag.slice(0, from)}[${tag.slice(from, to)}]${tag.slice(to)}`
  expect(show(openTag(fields, 'firstName'))).toBe('{{first name|[]}}')
  expect(show(openTag(fields, 'firstName', 'there'))).toBe('{{first name|[there]}}')
  expect(tagOf(fields, 'firstName')).toBe('{{first name}}')
  expect(tagOf(fields, 'gone', 'a}}b')).toBe('{{gone|ab}}')
  const tags = readTags('a{{email|}}', fields)
  expect([2, 3, 10, 11].map((at) => Boolean(tagAt(tags, at)))).toEqual([false, true, true, false])
})

test('a tag in the text of an email becomes a field, also when half of it is bold', () => {
  const bold = [{ type: 'bold' }]
  const content = [
    { type: 'text', text: 'Hi {{fir' },
    { type: 'text', text: 'st name|there}}, ', marks: bold },
    { type: 'text', text: '{{town}}{{email' },
    { type: 'hardBreak' },
    { type: 'text', text: '}}' },
  ]
  expect(fromDoc({ type: 'doc', content: [{ type: 'paragraph', content }] }, labels)).toEqual([
    {
      lines: [
        {
          text: [
            { type: 'text', text: 'Hi ' },
            { type: 'field', field: 'firstName', fallback: 'there' },
            { type: 'text', text: ', ', bold: true },
            { type: 'text', text: '{{town}}{{email\n}}' },
          ],
        },
      ],
    },
  ])
})

test('formatting stays the same in the editor and back', () => {
  const link = 'https://example.com'
  const lines = [
    {
      text: [
        { type: 'text' as const, text: 'One', underline: true as const, strike: true as const },
        { type: 'text' as const, text: 'Two', color: 'main', bold: true as const, link },
        { type: 'text' as const, text: 'Three', color: '#ff0000', italic: true as const },
        { type: 'field' as const, field: 'email' as const, fallback: 'x', color: 'main' },
      ],
    },
  ]
  const labels = { email: 'email' }
  expect(fromDoc(toDoc('text', { lines }, labels), labels)).toEqual([{ lines }])
})
