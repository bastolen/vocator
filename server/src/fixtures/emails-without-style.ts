/** Emails as they were stored before there was any style, for email-style-render.test.ts. */
const text = (text: string, look = {}) => ({ type: 'text', text, ...look })
const blocks = (words: string, id: string) => [
  ...[1, 6].map((level) => ({ id: `${id}${level}`, type: 'heading', level, text: [text(words)] })),
  { id: `${id}h`, type: 'heading', align: 'end', text: [text(words)] },
  {
    ...{ id: `${id}t`, type: 'text', align: 'center' },
    lines: [
      {
        text: [
          text(words),
          text('bold', { bold: true }),
          text('link', { italic: true, link: 'https://example.com/?a=1&b=2' }),
          { type: 'field', field: 'contact:first_name', fallback: '{{you}}' },
        ],
      },
    ],
  },
  { id: `${id}u`, type: 'list', items: [{ text: [text('One')] }] },
  { id: `${id}n`, type: 'list', ordered: true, items: [{ text: [text('Two')] }] },
  { ...{ id: `${id}b`, type: 'button', align: 'end' }, text: [text('Go')], link: 'https://a.nl' },
  { id: `${id}l`, type: 'line' },
]
const email = (words: string, widths: number[]) => ({
  ...{ format: 3, subject: [text(words)], preview: [text('Look')] },
  blocks: [
    ...blocks(words, 'a'),
    {
      ...{ id: 'row', type: 'columns' },
      columns: widths.map((width, index) => ({ width, blocks: index ? blocks(words, 'b') : [] })),
    },
  ],
})

export const emails = {
  'left-to-right': email('Clay {{evenings}}', [1, 3]),
  'right-to-left': email('مرحبا', [1, 1]),
}
