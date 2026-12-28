import type { Permissions } from '@vocator/plugin-kit/server'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Block, Leaf } from './email-content.ts'
import { addressFrom, addressProblem, type PageContent } from './page-content.ts'
import { renderPage } from './page-render.ts'
import { fillHtml } from './email-render.ts'
import { ownLook, resolvePage } from './email-style.ts'
import { createTestDatabase, startVocator, type Send } from './testing.ts'

const { db, drop } = await createTestDatabase()
let vocator: Awaited<ReturnType<typeof startVocator>>
let send: Send

const path = '/auth/api/pages'
const rights: Permissions = { 'pages.view': 'all', 'pages.edit': 'all', 'pages.delete': 'all' }

beforeAll(async () => {
  vocator = await startVocator({ db })
  send = await vocator.logInWithRole(rights)
})

afterAll(async () => {
  vocator.stop()
  await drop()
})

const put = (json: unknown) => ({ method: 'PUT', json })
const remove = { method: 'DELETE' }
const newRevision = () => crypto.randomUUID().replaceAll('-', '')

async function answer(response: Promise<Response>, status = 200) {
  const found = await response
  const body = await found.text()
  expect([found.status, found.status === status ? '' : body]).toEqual([status, ''])
  return JSON.parse(body)
}

async function expectRefused(response: Promise<Response>, status: number, code: string) {
  const answered = await response
  expect([answered.status, (await answered.json()).code]).toEqual([status, code])
}

const heading = (text: string): Leaf => ({
  ...{ id: 'heading', type: 'heading', level: 1 },
  text: [{ type: 'text', text }],
})
const content = (...blocks: Block[]): PageContent => ({
  ...{ format: 1, title: 'Pottery', description: 'Learn it', language: 'en', blocks },
})

const make = async (name: string, address?: string): Promise<string> =>
  (await answer(send(path, { json: { name, address } }), 201)).id
const read = (id: string) => answer(send(`${path}/${id}`))

async function save(id: string, draft: unknown) {
  const { revision } = await read(id)
  const to = newRevision()
  return answer(send(`${path}/${id}`, put({ content: draft, from: [revision], to })))
}
async function publish(id: string) {
  const { revision } = await read(id)
  return answer(send(`${path}/${id}/publish`, { json: { revision } }))
}
/** As a visitor, who is not logged in. */
const visit = (address: string, headers = {}) =>
  fetch(vocator.publicUrl + address, { headers, redirect: 'manual' })

async function live(name: string, address: string, ...blocks: Block[]) {
  const id = await make(name, address)
  await save(id, content(...(blocks.length ? blocks : [heading(name)])))
  await publish(id)
  return id
}

const html = (blocks: Block[], more: Partial<PageContent> = {}) =>
  fillHtml(renderPage({ ...content(...blocks), ...more }).html, {})

test('every route needs its permission', async () => {
  const id = await live('Rights', 'rights')
  const { revision, draft } = await read(id)
  const reader = await vocator.logInWithRole({ 'pages.view': 'all' })
  const editor = await vocator.logInWithRole({ 'pages.view': 'all', 'pages.edit': 'all' })
  const nobody = await vocator.logInWithRole({ 'emails.view': 'all' })
  for (const address of [path, `${path}/${id}`, `${path}/${id}/preview`]) {
    expect((await reader(address)).status).toBe(200)
    expect((await nobody(address)).status).toBe(403)
  }
  const changes: [string, object][] = [
    [path, { json: { name: 'New' } }],
    [`${path}/${id}`, put({ content: draft, from: [revision], to: newRevision() })],
    [`${path}/${id}/name`, put({ name: 'New' })],
    [`${path}/${id}/address`, put({ address: 'new' })],
    [`${path}/${id}/copy`, { json: { name: 'New' } }],
    [`${path}/${id}/publish`, { json: { revision } }],
    [`${path}/${id}/unpublish`, { json: {} }],
    [`${path}/${id}/discard`, { json: { revision } }],
    [`${path}/${id}`, remove],
  ]
  for (const [address, options] of changes) {
    expect([address, (await reader(address, options)).status]).toEqual([address, 403])
  }
  expect((await editor(`${path}/${id}`, remove)).status).toBe(403)
})

test('a visitor gets what is published, and nothing of the draft', async () => {
  const id = await make('Summer course')
  expect((await read(id)).address).toBe('summer-course')
  expect((await visit('/summer-course', { accept: 'text/html' })).status).toBe(404)

  await save(id, content(heading('Clay for everyone')))
  await publish(id)
  await save(id, content(heading('Not ready yet')))
  const found = await visit('/summer-course')
  expect(found.status).toBe(200)
  expect(found.headers.get('content-type')).toBe('text/html; charset=utf-8')
  expect(found.headers.get('set-cookie')).toBeNull()
  const body = await found.text()
  expect(body).toContain('<h1>Clay for everyone</h1>')
  expect(body).toContain(`<link rel="canonical" href="${vocator.publicUrl}/summer-course">`)
  expect(body).not.toContain('Not ready yet')
  // However someone types it.
  expect((await visit('/Summer-Course/')).status).toBe(200)

  const { pages } = await answer(send(path))
  expect(pages.find((page: { id: string }) => page.id === id)).toMatchObject({
    ...{ address: 'summer-course', published: true, changed: true },
  })

  await answer(send(`${path}/${id}/unpublish`, { json: {} }))
  expect((await visit('/summer-course', { accept: 'text/html' })).status).toBe(404)
  await expectRefused(
    send(`${path}/${id}/unpublish`, { json: {} }),
    409,
    'page-not-published',
  )
  expect((await read(id)).draft.blocks[0].text[0].text).toBe('Not ready yet')
})

test('the security policy allows no scripts, and only the styles of the page', async () => {
  const text = '<script>alert(1)</script>"\'&'
  await live('Safe', 'safe', {
    ...{ id: 'text', type: 'text', style: { background: '#ff0000' } },
    lines: [{ text: [{ type: 'text', text, link: 'https://example.com/?a="&b' }] }],
  })
  const found = await visit('/safe')
  const body = await found.text()
  const styles = body.match(/<style>([^]*?)<\/style>/)![1]!
  const hash = createHash('sha256').update(styles).digest('base64')
  expect(found.headers.get('content-security-policy')!.split('; ')).toEqual([
    "default-src 'none'",
    "img-src 'self'",
    `style-src 'sha256-${hash}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ])
  expect(body).not.toMatch(/<script| style=| on\w+=/)
  expect(body).toContain('&#60;script&#62;alert(1)')
})

test('an address is safe, free and not one of Vocator itself', async () => {
  const good = ['a', 'summer-2026', 'courses/pottery', 'setup', 'authors', 'e-mail']
  expect(good.filter(addressProblem)).toEqual([])
  const bad = ['', 'A', 'a b', '-a', 'a-', 'a--b', 'a//b', '/a', 'a/', 'a.html', 'é', '../a']
  expect(bad.map(addressProblem)).toEqual(bad.map(() => 'address-letters'))
  const own = [
    ...['auth', 'auth/x', 'api', 'assets', 'media/x'],
    ...['r/x', 'e', 'v', 'v/x', 'unsubscribe', 'preferences', 'webhooks/x'],
  ]
  expect(own.map(addressProblem)).toEqual(own.map(() => 'address-reserved'))

  expect(addressFrom('  Café & Bar: Søndag! ')).toBe('cafe-bar-sondag')
  expect(addressFrom('API')).toBe('page-api')
  expect(addressFrom('عربي')).toBe('page')

  await make('Taken', 'taken')
  await expectRefused(send(path, { json: { name: 'x', address: 'taken' } }), 409, 'address-taken')
  await expectRefused(
    send(path, { json: { name: 'x', address: 'media/x' } }),
    400,
    'address-reserved',
  )
  await expectRefused(send(path, { json: { name: 'x', address: 'a b' } }), 400, 'address-letters')
  expect((await read(await make('Taken'))).address).toBe('taken-2')
  expect((await read(await make('Below', '/courses/below/'))).address).toBe('courses/below')
})

test('an old address goes on to the new one, until another page takes it', async () => {
  const id = await live('Move', 'before')
  const move = (address: string) => send(`${path}/${id}/address`, put({ address }))
  await answer(move('courses/after'))
  const moved = await visit('/before?from=email')
  expect([moved.status, moved.headers.get('location')]).toEqual([
    301,
    '/courses/after?from=email',
  ])
  expect(moved.headers.get('cache-control')).toBe('no-cache')
  // Without another version, because the address is not in the stored HTML.
  expect(await (await visit('/courses/after')).text()).toContain('/courses/after">')

  // A name does not take the old address of another page, but a person can.
  expect((await read(await make('Before'))).address).toBe('before-2')
  await live('Other', 'before')
  expect(await (await visit('/before')).text()).toContain('<h1>Other</h1>')
  await expectRefused(move('before'), 409, 'address-taken')

  await answer(move('courses/again'))
  await answer(move('courses/after'))
  expect((await visit('/courses/after')).status).toBe(200)
  expect((await visit('/courses/again')).headers.get('location')).toBe('/courses/after')
  await answer(send(`${path}/${id}/unpublish`, { json: {} }))
  expect((await visit('/courses/again', { accept: 'text/html' })).status).toBe(404)
})

test('a page has to be finished before it is published', async () => {
  const id = await make('Unfinished')
  const refused = async () => {
    const { revision } = await read(id)
    await expectRefused(
      send(`${path}/${id}/publish`, { json: { revision } }),
      400,
      'page-not-finished',
    )
  }
  await refused()
  const image: Leaf = { id: 'image', type: 'image', picture: crypto.randomUUID() }
  const field: Leaf = {
    ...{ id: 'field', type: 'text' },
    lines: [{ text: [{ type: 'field', field: 'contact:first_name', fallback: 'you' }] }],
  }
  const { problems } = await save(id, {
    ...content(image, field),
    ...{ title: ' ', picture: crypto.randomUUID() },
  })
  expect(problems.map(({ at, problem }: { at: string; problem: string }) => [at, problem])).toEqual(
    [
      ['title', 'empty'],
      ['image', 'alt'],
      ['field', 'source'],
      ['image', 'gone'],
      ['picture', 'gone'],
    ],
  )
  await refused()
})

test('a page refuses what it cannot show yet', async () => {
  const id = await make('Refuses')
  const { revision } = await read(id)
  const pattern: Block = { id: 'p', type: 'pattern', pattern: crypto.randomUUID() }
  for (const wrong of [
    content(pattern),
    { ...content(), language: 'xx' },
    { ...content(), style: { css: '& { background: url(https://example.com/a.png) }' } },
    { ...content(), style: { width: 5000 } },
  ]) {
    const saved = send(
      `${path}/${id}`,
      put({ content: wrong, from: [revision], to: newRevision() }),
    )
    expect((await saved).status).toBe(400)
  }
})

test('two people do not save over each other, and a draft can be thrown away', async () => {
  const id = await live('Together', 'together')
  const { revision } = await read(id)
  await save(id, content(heading('Mine')))
  await expectRefused(
    send(`${path}/${id}`, put({ content: content(), from: [revision], to: newRevision() })),
    409,
    'draft-changed',
  )
  await answer(send(`${path}/${id}/discard`, { json: { revision: (await read(id)).revision } }))
  const after = await read(id)
  expect(after.draft).toEqual(after.published)
  expect(after.revision).toBe(after.publishedRevision)
})

test('a published page keeps its pictures', async () => {
  const data = await sharp({
    create: { ...{ width: 40, height: 20, channels: 3 }, background: '#335577' },
  })
    .png()
    .toBuffer()
  const uploaded = await send('/auth/api/pictures', {
    ...{ method: 'POST', body: new Uint8Array(data) },
    headers: { 'Content-Type': 'image/png', 'Picture-Name': 'Clay' },
  })
  const picture = await answer(Promise.resolve(uploaded), 201)
  const id = await make('With pictures', 'pictures')
  const image: Leaf = { id: 'image', type: 'image', picture: picture.id, alt: 'A bowl' }
  await save(id, { ...content(image), picture: picture.id })
  await publish(id)
  const body = await (await visit('/pictures')).text()
  expect(body).toContain(`<img src="${picture.path}" alt="A bowl" width="40" height="20"`)
  expect(body).toContain(`content="${vocator.publicUrl}${picture.path}"`)

  const admin = await vocator.logInAsAdmin()
  const drop = () => admin(`/auth/api/pictures/${picture.id}`, remove)
  await expectRefused(drop(), 409, 'picture-in-version')
  const uses = await answer(admin(`/auth/api/pictures/${picture.id}/uses`))
  expect(uses.pages).toEqual([{ id, name: 'With pictures', published: true }])
  await answer(send(`${path}/${id}/unpublish`, { json: {} }))
  await answer(drop())
})

test('the activity log says who did what', async () => {
  const id = await live('Logged', 'logged')
  await answer(send(`${path}/${id}/name`, put({ name: 'Logged again' })))
  await answer(send(`${path}/${id}/address`, put({ address: 'logged-again' })))
  const copy = await answer(send(`${path}/${id}/copy`, { json: { name: 'Copy' } }), 201)
  expect((await read(copy.id)).published).toBeNull()
  await answer(send(`${path}/${id}/unpublish`, { json: {} }))
  await answer(send(`${path}/${id}`, remove))
  const kinds = await db
    .selectFrom('activity')
    .select('kind')
    .where('subjectId', 'in', [id, copy.id])
    .orderBy('id')
    .execute()
  expect(kinds.map(({ kind }) => kind)).toEqual(
    ['made', 'published', 'renamed', 'moved', 'copied', 'unpublished', 'deleted'].map(
      (kind) => `page.${kind}`,
    ),
  )
})

test('the preview shows the draft in a frame that can do nothing', async () => {
  const id = await live('Preview', 'preview')
  await save(id, content(heading('Next')))
  const draft = await send(`${path}/${id}/preview`)
  expect(draft.headers.get('content-security-policy')).toContain('sandbox')
  expect(await draft.text()).toContain('<h1>Next</h1>')
  const now = await send(`${path}/${id}/preview?version=live`)
  expect(await now.text()).toContain('<h1>Preview</h1>')
})

test('the HTML has the structure that a screen reader needs', () => {
  const text = (text: string) => [{ type: 'text' as const, text }]
  const made = html([
    heading('Top'),
    {
      ...{ id: 'list', type: 'list', ordered: true, reversed: true },
      items: [{ text: text('Two') }, { text: text('One') }, { text: text('Deeper'), level: 1 }],
    },
    {
      ...{ id: 'table', type: 'table', headerRow: true, caption: text('Prices') },
      rows: [
        [text('Course'), text('Price')],
        [text('Clay'), text('20')],
      ],
    },
    { ...{ id: 'details', type: 'details' }, summary: text('More'), lines: [{ text: text('Yes') }] },
    { ...{ id: 'quote', type: 'quote' }, lines: [{ text: text('Fun') }], by: 'Noor' },
  ])
    // Classes only say how it looks.
    .replace(/ class="[^"]*"/g, '')
  expect(made).toContain('<html lang="en" dir="ltr">')
  expect(made).toContain('<h1>Top</h1>')
  expect(made).toContain('<ol start="2" reversed><li>Two</li><li>One<ol><li>Deeper</li></ol></li></ol>')
  expect(made).toContain('<caption>Prices</caption><thead><tr><th scope="col">Course</th>')
  expect(made).toContain('<details><summary>More</summary><div><p>Yes</p></div></details>')
  expect(made).toContain('<blockquote><p>Fun</p></blockquote><figcaption>Noor</figcaption>')
  expect(html([], { language: 'ar' })).toContain('<html lang="ar" dir="rtl">')
  expect(html([], { hidden: true })).toContain('<meta name="robots" content="noindex">')
})

test('columns go under each other on a phone, and a group can fill the screen', () => {
  const column = { width: 1, blocks: [heading('In a column')] }
  const made = html([
    { id: 'columns', type: 'columns', columns: [column, column] },
    {
      ...{ id: 'group', type: 'section', blocks: [heading('Wide')] },
      style: { background: '#112233', width: 'full' },
    },
  ])
  expect(made).toMatch(/@media \(max-width:599\.98px\)\{\.v-s\d+\{flex-direction:column;/)
  expect(made).toContain('border-image:conic-gradient(#112233 0 0) fill 0 / 0 / 0 100vw;')
  // It ends at the bottom of the page, without a line of another colour below it.
  expect(resolvePage(ownLook, content(heading('Top')))).toMatchObject({ padding: { top: 20 } })
  const full: Block = { id: 'full', type: 'section', blocks: [], style: { width: 'full' } }
  expect(resolvePage(ownLook, content(full))).toMatchObject({ padding: { top: 0, bottom: 0 } })
})

test('a cover has any blocks on it, in the colours of the cover', () => {
  const button: Extract<Leaf, { type: 'button' }> = {
    ...{ id: 'b', type: 'button', link: 'https://example.com/' },
    text: [{ type: 'text', text: 'Join' }],
  }
  const made = html([
    {
      ...{ id: 'c', type: 'cover', style: { background: '#112233' } },
      blocks: [
        {
          ...{ id: 'r', type: 'columns' },
          columns: [
            { width: 1, blocks: [heading('Only a title') as typeof button] },
            { width: 1, blocks: [button] },
          ],
        },
      ],
    },
  ])
  expect(made).toMatch(/class="v-cover [^>]*><div><div class="v-columns/)
  const name = made.match(/<a href="https:\/\/example\.com\/" class="(v-s\d+)"/)![1]!
  const css = made.match(new RegExp(`\\.${name}\\{([^}]*)`))![1]
  expect(css).toContain('color:#112233')
  expect(css).toContain('background-color:#ffffff')
})

test('a table has its border around the cells, and not around itself', () => {
  const rows = [[[{ type: 'text' as const, text: 'Clay' }]]]
  const made = html([{ id: 'table', type: 'table', rows }])
  const name = made.match(/class="v-table (v-s\d+)"/)![1]!
  expect(made.match(new RegExp(`\\.${name}\\{([^}]*)`))![1]).not.toContain('border')
  expect(made.match(/border:1px solid/g)).toHaveLength(1)
})

test('CSS of a theme and of a block works in a page', () => {
  const theme = { ...ownLook, css: 'h1 { color: red }' }
  const own = { ...heading('Own'), style: { css: '& { opacity: 0.5 }', classes: ['big'] } } as Leaf
  const made = fillHtml(renderPage(content(own), theme).html, {})
  expect(made).toContain('.v-email h1 { color: red !important; }')
  expect(made).toMatch(/\.v-1\S* \{ opacity: 0\.5 !important; \}/)
  expect(made).toContain('class="v-1 v-heading big ')
})
