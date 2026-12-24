import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { Content, type Block, type Leaf, type Part } from './email-content.ts'
import { fillHtml, findMistake, render, toMjml } from './email-render.ts'
import { ownLook, type EmailStyle, type Style, type Theme } from './email-style.ts'
import { emails } from './fixtures/emails-without-style.ts'

const words = (text: string, more = {}): Part => ({ type: 'text', text, ...more })
const link = 'https://example.com'
const leaf = {
  heading: (style?: Style, id = 'h'): Leaf => ({
    id,
    type: 'heading',
    text: [words('Head')],
    style,
  }),
  text: (style?: Style, id = 't'): Leaf => ({
    ...{ id, type: 'text', style },
    lines: [{ text: [words('Text '), words('link', { link })] }],
  }),
  list: (style?: Style, id = 'i'): Leaf => ({
    ...{ id, type: 'list', style, ordered: true },
    items: [{ text: [words('Item '), words('link', { link })] }, { text: [], level: 1 }],
  }),
  button: (style?: Style, id = 'b'): Leaf => ({
    ...{ id, type: 'button', text: [words('Go')], link, style },
  }),
  line: (style?: Style, id = 'l'): Leaf => ({ id, type: 'line', style }),
}
const row = (blocks: Leaf[], column?: Style, style?: Style): Block => ({
  ...{ id: 'row', type: 'columns', style },
  columns: [
    { width: 1, style: column, blocks },
    { width: 1, blocks: [] },
  ],
})
const email = (blocks: Block[], style?: EmailStyle, subject = 'Hello') =>
  Content.parse({ format: 3, subject: [words(subject)], preview: [], blocks, style })
const htmlOf = async (content: Content, look?: Theme) =>
  fillHtml((await render(content, look)).html, {})
const plain = (style: string) => style.replace(/([:;]) +/g, '$1')
/** The style of the element that a pattern finds, without the spaces that differ. */
function styleOf(html: string, element: RegExp) {
  const tag = html.match(new RegExp(`<${element.source}`))?.[0]
  expect(tag, `${element}`).toBeDefined()
  return plain(tag!.match(/style="([^"]*)"/)![1]!)
}
const tags = {
  /** The box around the words of a text or heading. */
  text: /div\s+style="font-family[^>]*>(?=<p|<h|<ol)/,
  link: /a href="[^>]*>link/,
  button: /a\s+href="[^>]*>\s*Go/,
  buttonCell: /td[^>]*role="presentation"[^>]*>/,
  line: /p\s+style="border-top[^>]*>/,
}

test('an email without style is exactly the same as before there was style', async () => {
  for (const [name, stored] of Object.entries(emails)) {
    const content = Content.parse(stored)
    const before = await readFile(new URL(`./fixtures/${name}.html`, import.meta.url), 'utf8')
    expect(await htmlOf(content)).toBe(before)
    expect(await htmlOf({ ...content, style: {} })).toBe(before)
    const empty = content.blocks.map((block) => ({ ...block, style: {} }))
    expect(await htmlOf({ ...content, blocks: empty })).toBe(before)
  }
})

test('every option of a text and a heading is in the HTML', async () => {
  const style: Style = {
    ...{ color: '#aa0000', background: '#00aa00', font: 'georgia', fontSize: 21, lineHeight: 2 },
    ...{ letterSpacing: 1.5, bold: true, italic: true, underline: true, uppercase: true },
    ...{ linkColor: '#0000aa', padding: { top: 1, end: 2, bottom: 3, start: 4 } },
  }
  for (const type of ['text', 'list', 'heading'] as const) {
    const html = await htmlOf(email([leaf[type](style)]))
    const made = styleOf(html, tags.text)
    for (const part of [
      ...['color:#aa0000', 'font-family:Georgia, Times, serif', 'font-size:21px'],
      ...['line-height:42px', 'letter-spacing:1.5px', 'font-style:italic'],
      ...['text-decoration:underline', 'text-transform:uppercase'],
    ]) {
      expect(made, type).toContain(part)
    }
    expect(html).toContain('style="background:#00aa00;font-size:0px;padding:1px 2px 3px 4px;')
    if (type !== 'heading') {
      expect(made).toContain('font-weight:700')
      expect(styleOf(html, tags.link)).toBe('color:#0000aa')
    }
  }
  // A heading is bold by itself, so that has to be turned off in two places.
  const light = await htmlOf(email([leaf.heading({ bold: false })]))
  expect(styleOf(light, tags.text)).toContain('font-weight:400')
  expect(light).toMatch(/<h1 style="[^"]*;font-weight:400"/)
})

test('a list looks like a text in the same column, but always starts at the start', async () => {
  const column: Style = { color: '#ff0000', fontSize: 20, align: 'center' }
  const looks = await Promise.all(
    [leaf.text(), leaf.list()].map(async (block) =>
      styleOf(await htmlOf(email([row([block], column)])), tags.text),
    ),
  )
  expect(looks[0]).toContain('font-size:20px;line-height:31px;text-align:center;color:#ff0000')
  expect(looks[1]).toBe(looks[0]!.replace('center', 'left'))
})

test('every option of a button and a line is in the HTML', async () => {
  const html = await htmlOf(
    email([
      leaf.button({
        ...{ color: '#aa0000', background: '#00aa00', containerBackground: '#0000aa' },
        ...{ font: 'verdana', fontSize: 20, bold: false, italic: true, underline: true },
        ...{ uppercase: true, letterSpacing: -1, lineHeight: 1.5, width: 200, height: 60 },
        ...{ border: { width: 2, style: 'dashed', color: 'main' }, borderRadius: 12 },
        ...{ padding: { top: 0 }, innerPadding: { start: 30, end: 10 } },
      }),
      leaf.line({
        ...{ border: { width: 3, style: 'dotted', color: '#aa0000' }, width: 120, align: 'end' },
        ...{ background: '#00aa00', padding: { bottom: 40 } },
      }),
    ]),
  )
  const button = styleOf(html, tags.button)
  for (const part of [
    ...['color:#aa0000', 'background:#00aa00', 'font-family:Verdana', 'font-size:20px'],
    ...['font-weight:400', 'font-style:italic', 'text-decoration:underline', 'line-height:150%'],
    ...['text-transform:uppercase', 'letter-spacing:-1px', 'padding:14px 10px 14px 30px'],
    ...['border-radius:12px', 'width:156px'],
  ]) {
    expect(button).toContain(part)
  }
  const cell = styleOf(html, tags.buttonCell)
  expect(cell).toContain('border:2px dashed #1f1f1f;border-radius:12px')
  expect(cell).toContain('height:60px')
  expect(html).toContain('style="background:#0000aa;font-size:0px;padding:0px 25px 10px 25px;')
  const line = styleOf(html, tags.line)
  expect(line).toContain('border-top:dotted 3px #aa0000')
  expect(line).toContain('margin:0px 0px 0px auto;width:120px')
  expect(html).toContain('style="background:#00aa00;font-size:0px;padding:10px 25px 40px 25px;')
  // Smaller than its own padding is no width at all.
  const small = await htmlOf(email([leaf.button({ width: 10 })]))
  expect(styleOf(small, tags.button)).toContain('width:1px')
})

test('columns and the whole email have a box of their own', async () => {
  const html = await htmlOf(
    email(
      [
        row(
          [leaf.text()],
          {
            ...{ background: '#aa0000', padding: { top: 5, start: 6 }, borderRadius: 7 },
            inner: { background: '#00aa00', border: { width: 1, style: 'solid', color: 'line' } },
          },
          {
            ...{ background: '#0000aa', padding: { top: 8 }, gap: 20, verticalAlign: 'middle' },
            ...{ border: { width: 4, style: 'solid', color: 'line' }, borderRadius: 9 },
            reverse: true,
          },
        ),
      ],
      {
        ...{ background: '#eeeeee', contentBackground: '#fffaf5', width: 700, borderRadius: 11 },
        ...{ padding: { start: 12 }, border: { width: 1, style: 'solid', color: '#abcdef' } },
      },
    ),
  )
  const made = plain(html)
  for (const part of [
    ...['background-color:#eeeeee', 'max-width:700px', 'background-color:#fffaf5'],
    ...['border:1px solid #abcdef;border-radius:11px', 'padding:20px 0px 20px 12px'],
    ...['background-color:#0000aa', 'border:4px solid #d9d9d9;border-radius:9px'],
    ...['direction:rtl', 'padding:8px 0px 0px 0px', 'vertical-align:middle'],
    ...['background-color:#aa0000;border-radius:7px', 'padding:5px 0px 0px 6px'],
    ...['background-color:#00aa00;border:1px solid #d9d9d9', 'mj-column-gutter-2-1-'],
  ]) {
    expect(made).toContain(part)
  }
  // The words still go from left to right in columns that are the other way around.
  expect(made).toMatch(/class="mj-column[^>]*direction:ltr/)
})

test('start and end follow the direction of the email', async () => {
  const style: Style = { padding: { start: 1, end: 2 }, align: 'end' }
  const html = async (subject: string) =>
    htmlOf(email([leaf.text(style), leaf.button(style), leaf.line(style)], undefined, subject))
  const left = plain(await html('Hello'))
  expect(left.match(/padding:10px 2px 10px 1px/g)).toHaveLength(3)
  expect(left).toContain('text-align:right')
  const right = plain(await html('مرحبا'))
  expect(right.match(/padding:10px 1px 10px 2px/g)).toHaveLength(3)
  expect(right).toContain('text-align:left')
  expect(right).toContain('margin:0px;width:100%')
})

test('red text in a column reaches the text and the heading, but not the button', async () => {
  const blocks = [leaf.heading(), leaf.text(), leaf.button(), leaf.line()]
  const html = await htmlOf(email([row(blocks, { color: '#ff0000' }), leaf.text()]))
  expect(html.match(/color:#ff0000/g)).toHaveLength(2)
  expect(styleOf(html, tags.link)).toBe('color:inherit')
  expect(styleOf(html, tags.button)).toContain('color:#ffffff')
})

test('a theme changes everything, except what someone chose exactly', async () => {
  const clay: Theme = {
    ...ownLook,
    colors: ownLook.colors.map((color) =>
      color.key === 'main' ? { ...color, value: '#7a1f45' } : color,
    ),
    style: { headings: { 1: { color: 'main' } } },
  }
  const content = email([leaf.heading(), leaf.button(), leaf.text({ color: '#123456' })])
  const html = await htmlOf(content, clay)
  expect(html).toContain('background:#7a1f45')
  expect(html.match(/;color:#7a1f45/g)).toHaveLength(1)
  expect(html).toContain('color:#123456')
  // A name that this theme does not have is no reason to fail.
  const gone = email([leaf.text({ color: 'gone', font: 'gone', background: 'gone' })])
  expect(await htmlOf(gone, clay)).toBe(await htmlOf(email([leaf.text()]), clay))
})

test('someone who goes on in code gets the same email', async () => {
  const style: Style = {
    ...{ color: '#00aa00', font: 'times', padding: { start: 3 } },
  }
  const content = email(
    [
      leaf.heading(style),
      leaf.text(style),
      leaf.button({ ...style, width: 'full' }),
      row([leaf.line({ ...style, width: 50 })], style, { ...style, gap: 10 }),
    ],
    { ...style, borderRadius: 5, background: '#eeeeee', width: 500 },
  )
  const code = { ...content, mjml: toMjml(content) }
  expect(await findMistake(code)).toBeUndefined()
  // Lines and the names of signs may differ.
  const same = (html: string) =>
    html.replace(/&#(\d+);|\s+/g, (_, code) => (code ? String.fromCharCode(code) : ''))
  expect(same(await htmlOf(code))).toBe(same(await htmlOf(content)))
})
