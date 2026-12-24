import { expect, test } from 'vitest'
import { Content, findProblems, type Part } from '../email-content.ts'
import { fill, fillHtml, render, toMjml, type Media } from '../email-render.ts'
import { ownLook } from '../email-style.ts'

const text = (text: string): Part => ({ type: 'text', text })
const email = (...blocks: unknown[]) =>
  Content.parse({ format: 3, subject: [text('Clay')], preview: [], blocks })
const accepts = (block: object) =>
  Content.safeParse({ format: 3, subject: [], preview: [], blocks: [block] }).success

const [wide, small, gone] = [
  '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a01',
  '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a02',
  '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a03',
]
const publicUrl = 'https://mail.example.com'
const media: Media = {
  publicUrl,
  pictures: new Map([
    [wide, { path: `/media/${wide}.jpg`, width: 1800, height: 900 }],
    [small, { path: `/media/${small}.png`, width: 120, height: 60 }],
  ]),
}
const link = 'https://example.com/clay?a=1&b=2'

async function draw(content: Content, look = ownLook) {
  const { html, plain } = await render(content, look, media)
  return { html: fillHtml(html, {}), plain: fill(plain, {}) }
}
const imagesOf = (html: string) => html.match(/<img\b[^>]*>/g) ?? []
const sizeOf = (img: string) => [
  Number(img.match(/ width="(\d+)"/)?.[1]),
  Number(img.match(/ height="(\d+)"/)?.[1]),
]

const image = { id: 'i', type: 'image', picture: wide, alt: 'A wheel' }
const gallery = {
  ...{ id: 'g', type: 'gallery', perRow: 3 },
  pictures: [
    { picture: wide, alt: 'A wheel', link },
    { picture: small, alt: '' },
    { picture: wide, alt: 'A kiln' },
    { picture: small, alt: 'A cup' },
  ],
}

test('the blocks refuse what does not fit', () => {
  for (const block of [image, gallery]) expect(accepts(block), block.type).toBe(true)
  for (const block of [
    { id: 'i', type: 'image' },
    { ...gallery, pictures: [] },
  ])
    expect(accepts(block)).toBe(true)
  for (const block of [
    { ...image, picture: `https://example.com/a.jpg` },
    { ...image, picture: `${wide}.jpg` },
    { ...image, alt: 'x'.repeat(501) },
    { ...image, link: 'x'.repeat(2001) },
    { ...gallery, perRow: 5 },
    { ...gallery, pictures: [{ alt: 'No picture' }] },
    { ...gallery, pictures: Array(51).fill({ picture: wide }) },
  ])
    expect(accepts(block), JSON.stringify(block).slice(0, 200)).toBe(false)
  const [block] = email({ ...image, picture: wide.toUpperCase() }).blocks
  expect(block).toMatchObject({ picture: wide })
})

test('an image has its size, its alt text and its link', async () => {
  const { html, plain } = await draw(email({ ...image, link }))
  const [img] = imagesOf(html)
  expect(img).toContain(`src="${publicUrl}/media/${wide}.jpg"`)
  expect(img).toContain('alt="A wheel"')
  // 600 pixels without the space at the sides, and half as high as in the table.
  expect(sizeOf(img!)).toEqual([550, 275])
  // On a phone the picture gets smaller, so its height is not fixed.
  expect(img).toContain('height:auto')
  expect(html).toMatch(/<a\s+href="https:\/\/example\.com\/clay\?a=1&#38;b=2"[^>]*>\s*<img/)
  expect(plain).toBe(`A wheel: ${link}`)
})

test('an image is never wider than itself, unless someone wants that', async () => {
  const size = async (style?: object, picture = small) =>
    sizeOf(imagesOf((await draw(email({ ...image, picture, style }))).html)[0]!)
  expect(await size()).toEqual([120, 60])
  expect(await size({ width: 'full' })).toEqual([550, 275])
  expect(await size({ width: 60 })).toEqual([60, 30])
  expect(await size({ width: 900 }, wide)).toEqual([550, 275])
})

test('align and corners are in the email, and left becomes right in Arabic', async () => {
  const page = async (words: string, align?: string) => {
    const heading = { id: 't', type: 'heading', text: [text(words)] }
    const content = email(heading, { ...image, align, style: { borderRadius: 12 } })
    return (await draw({ ...content, subject: [] })).html
  }
  const sideOf = (html: string) =>
    [...html.slice(0, html.indexOf('<img')).matchAll(/<td[^>]* align="(\w+)"/g)].at(-1)?.[1]
  expect(sideOf(await page('Clay'))).toBe('center')
  expect(sideOf(await page('Clay', 'start'))).toBe('left')
  expect(sideOf(await page('مرحبا', 'start'))).toBe('right')
  expect(await page('Clay')).toMatch(/<img[^>]*border-radius:12px/)
})

test('decoration has an empty alt text, and nothing in the plain text', async () => {
  const { html, plain } = await draw(email({ ...image, alt: '' }))
  expect(imagesOf(html)[0]).toContain('alt=""')
  expect(plain).toBe('')
})

test('what someone writes about a picture stays text', async () => {
  const alt = '"><script>alert(1)</script> {{firstName}}'
  const bad = 'javascript:alert(1)'
  const { html } = await draw(
    email(
      { ...image, alt, link: bad },
      { ...gallery, pictures: [{ picture: wide, alt, link: bad }] },
    ),
  )
  expect(html).not.toContain('<script')
  expect(html).not.toContain('javascript:')
  expect(html).not.toContain('href')
  expect(html).toContain('&#60;script&#62;')
})

test('a gallery is a table with as many pictures next to each other', async () => {
  const { html, plain } = await draw(email(gallery))
  const images = imagesOf(html)
  expect(images.map(sizeOf)).toEqual([
    [176, 88],
    [176, 88],
    [176, 88],
    [176, 88],
  ])
  const table = html.match(/<table[^>]*table-layout:fixed[^]*?<\/table>/)![0]
  const rows = table.split('<tr>').slice(1)
  expect(rows.map((row) => row.match(/<img/g)?.length)).toEqual([3, 1])
  // Also the empty places have a cell, so the last picture does not get wider.
  expect(rows.map((row) => row.match(/<td valign/g)?.length)).toEqual([3, 3])
  expect(table).toContain('role="presentation"')
  expect(html.match(/<a /g)?.length).toBe(1)
  expect(plain).toBe(`A wheel: ${link}\nA kiln\nA cup`)
  expect((await draw(email({ ...gallery, perRow: 4 }))).html).toContain('width="130"')
})

test('pictures in columns know how much room they have', async () => {
  const columns = {
    ...{ id: 'r', type: 'columns' },
    columns: [
      { width: 1, blocks: [{ ...gallery, perRow: 2 }] },
      { width: 3, blocks: [image] },
    ],
  }
  const { html } = await draw(email(columns))
  // A quarter of 600 is 150. Without the space at the sides that is 100, for two and what is between.
  expect(imagesOf(html).map(sizeOf)).toEqual([...Array(4).fill([45, 23]), [400, 200]])
})

test('every link of these blocks gets the UTM tags', async () => {
  const content = { ...email({ ...image, link }, gallery), utm: { source: 'clay' } }
  const { html, plain } = await draw(content)
  const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, link]) => link)
  expect(links).toHaveLength(2)
  expect(links.every((link) => link!.endsWith('&#38;utm_source=clay'))).toBe(true)
  expect(plain.match(/utm_source=clay/g)).toHaveLength(2)
})

test('a link has the same place in the HTML and in the plain text', async () => {
  const other = `${link}&c=3`
  const blocks = [{ ...image, link }, gallery, { ...image, link: other }]
  const { html, plain } = await render(email(...blocks), ownLook, media)
  const placesOf = (pieces: typeof html) =>
    pieces.flatMap((piece) =>
      typeof piece === 'object' && 'address' in piece ? [[piece.number, ...piece.address]] : [],
    )
  expect(placesOf(html)).toEqual([
    [1, link],
    [2, link],
    [3, other],
  ])
  expect(placesOf(plain)).toEqual(placesOf(html))
})

test('a picture that is gone or not chosen is left out of a draft', async () => {
  const { html } = await draw(
    email(
      { ...image, picture: gone },
      { id: 'j', type: 'image' },
      { ...gallery, pictures: [{ picture: gone }, { picture: small }] },
      { id: 'h', type: 'gallery', perRow: 2, pictures: [] },
    ),
  )
  expect(imagesOf(html)).toHaveLength(1)
})

test('the code of these blocks gives the same pictures', async () => {
  const content = email({ ...image, link }, gallery)
  const mjml = toMjml(content, ownLook, media)
  const code = await draw({ ...content, mjml })
  const sources = (html: string) => html.match(/src="[^"]*/g)
  expect(sources(code.html)).toEqual(sources((await draw(content)).html))
})

test('what is missing in these blocks', () => {
  const problems = (block: object) =>
    findProblems(email(block)).map(({ at, ...rest }) => [at, rest])
  for (const block of [image, gallery, { ...image, alt: '' }, { ...image, link }])
    expect(problems(block), JSON.stringify(block)).toEqual([])
  expect(problems({ id: 'i', type: 'image' })).toEqual([['i', { problem: 'picture' }]])
  expect(problems({ ...gallery, pictures: [] })).toEqual([['g', { problem: 'picture' }]])
  expect(problems({ ...image, alt: undefined })).toEqual([['i', { problem: 'alt' }]])
  // A link that says nothing.
  expect(problems({ ...image, alt: '', link })).toEqual([['i', { problem: 'alt' }]])
  expect(problems({ ...image, link: 'example' })).toEqual([['i-link', { problem: 'link' }]])
  expect(
    problems({
      ...gallery,
      pictures: [
        { picture: wide, alt: 'A' },
        { picture: wide, link: 'x' },
      ],
    }),
  ).toEqual([
    ['g', { problem: 'alt', place: 2 }],
    ['g-link', { problem: 'link', place: 2 }],
  ])
})

test('a border stays inside the width of an image', async () => {
  const image = { id: 'i', type: 'image' as const, picture: wide, alt: 'A', style: { width: 200 } }
  const border = { width: 4, style: 'solid' as const, color: 'main' }
  const plain = await draw(email(image))
  const framed = await draw(email({ ...image, style: { ...image.style, border } }))
  expect(plain.html).not.toContain('box-sizing:border-box;')
  expect(framed.html).toMatch(/<img[^>]*style="box-sizing:border-box;[^"]*border:4px solid/)
})
