import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen'
import { LanguageProvider } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import '../style.css'
import { DashboardPage } from './dashboard-page.tsx'

const user = { may: () => true } as unknown as CurrentUser
let stop = () => {}
afterEach(() => stop())

const days = Array.from({ length: 30 }, (_, index) => ({
  day: new Date(Date.UTC(2027, 0, 1 + index)).toISOString().slice(0, 10),
  contacts: index,
}))
const newContacts = {
  ...{ days, timeZone: 'UTC', some: true },
  imports: [{ day: '2027-01-10', contacts: 12_400 }],
}
const row = {
  ...{ level: 'bad', icon: 'command', action: 'Open commands', to: '/settings/commands' },
  ...{ text: '{command} failed', values: { command: { code: 'segment:update' } } },
}
const fresh = { age: 10, old: false, failed: false }

/** `answers` has what the server says for each part, first for what was counted and then for a new count. */
async function open(answers: Record<string, object[]>, { width = 1280, bar = true } = {}) {
  await page.viewport(width, 900)
  const asked: string[] = []
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url).split('/dashboard')[1]
    if (path === undefined) return Response.json([])
    if (!path) return Response.json({ bar, parts: Object.keys(answers).filter((id) => id !== 'new-contacts') })
    const [, , id] = path.split('/')
    asked.push(`${id} ${options?.body ?? 'last'}`)
    const left = answers[id!]!
    return Response.json(left.length > 1 ? left.shift() : left[0])
  })
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={user}>
          <DashboardPage account={null} />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
    vi.restoreAllMocks()
  }
  return asked
}

test('shows the new contacts, with the same numbers in a table', async () => {
  await open({ 'new-contacts': [{ ...fresh, data: newContacts }] })
  // The busiest day has 29, which does not fit in 24 dots.
  const intro = '435 new contacts in the last 30 days, besides imports. One dot is 2 contacts.'
  await expect.element(page.getByText(intro)).toBeVisible()
  await page.getByText('Show the numbers').click()
  await expect.element(page.getByRole('row')).toHaveLength(31)
  await expect
    .element(page.getByRole('row', { name: /10 Jan|Jan 10/ }).getByText('Import: 12,400 contacts'))
    .toBeVisible()
})

test('shows old numbers right away and then the new ones', async () => {
  const old = { data: { rows: [], more: 0 }, age: 600, old: true, failed: false }
  const asked = await open(
    { attention: [old, { ...fresh, data: { rows: [row], more: 2 } }] },
    { bar: false },
  )
  await expect.element(page.getByText('segment:update failed')).toBeVisible()
  await expect.element(page.getByText('And 2 more.')).toBeVisible()
  const button = page.getByRole('link', { name: 'Open commands' })
  await expect.element(button).toHaveAttribute('href', '/settings/commands')
  // Several lines can have the same words on the button.
  await expect.element(button).toHaveAccessibleDescription('segment:update failed')
  expect(asked).toEqual(['attention last', 'attention {"force":false}'])
})

test('keeps the last numbers when new ones do not come, and tries again', async () => {
  const good = { ...fresh, data: { rows: [row], more: 0 } }
  const asked = await open(
    { attention: [{ ...good, age: 120 }, { ...good, age: 130, failed: true }, good] },
    { bar: false },
  )
  await expect.element(page.getByText('Updated 2 minutes ago')).toBeVisible()
  expect(asked).toEqual(['attention last'])
  await page.getByRole('button', { name: 'Update Needs attention' }).click()
  const notUpdated = page.getByText('These numbers could not be updated.')
  await expect.element(notUpdated.first()).toBeVisible()
  await expect.element(page.getByText('segment:update failed')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.element(notUpdated).not.toBeInTheDocument()
  await expect.element(page.getByText('Updated just now').first()).toBeVisible()
  expect(asked.slice(1)).toEqual(['attention {"force":true}', 'attention {"force":true}'])
})

test('counts again when someone comes back after five minutes, and not before', async () => {
  const answer = { ...fresh, data: { rows: [], more: 0 } }
  const asked = await open({ attention: [answer] }, { bar: false })
  await expect.element(page.getByText('Nothing needs your attention right now.')).toBeVisible()
  const comeBack = () => document.dispatchEvent(new Event('visibilitychange'))
  comeBack()
  expect(asked).toHaveLength(1)
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 300_000)
  comeBack()
  await vi.waitFor(() => expect(asked).toHaveLength(2))
})

test('says it when the first count fails, and never shows an empty part', async () => {
  await open({ segments: [{ data: null, age: null, old: false, failed: true }] }, { bar: false })
  await expect.element(page.getByText(/It took too long or something went wrong/)).toBeVisible()
  await expect.element(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect.element(page.getByText('There are no segments yet.')).not.toBeInTheDocument()
})

test('a new installation starts with adding or importing contacts', async () => {
  await open({ 'new-contacts': [{ ...fresh, data: { ...newContacts, some: false } }] })
  await expect.element(page.getByRole('button', { name: 'New contact' })).toBeVisible()
  await expect
    .element(page.getByRole('link', { name: 'Import contacts' }))
    .toHaveAttribute('href', '/contacts/import')
})

test('on a phone the whole line opens what needs attention', async () => {
  await open(
    { attention: [{ ...fresh, data: { rows: [{ ...row, detail: 'Today' }], more: 0 } }] },
    { bar: false, width: 390 },
  )
  await expect
    .element(page.getByRole('link', { name: 'segment:update failed' }))
    .toHaveAttribute('href', '/settings/commands')
  await expect.element(page.getByText('Open commands')).not.toBeInTheDocument()
})

test('form entries link to the entry, and say who sent it when that is known', async () => {
  const entry = { at: '2027-01-14T10:00:00Z', form: { id: 'f', name: 'Open day' } }
  const data = [
    { ...entry, id: 'e1', contact: 'Ada' },
    { ...entry, id: 'e2', contact: null },
  ]
  await open({ 'form-entries': [{ ...fresh, data }] }, { bar: false })
  const links = page.getByRole('link', { name: 'Open day' })
  await expect.element(links.first()).toHaveAttribute('href', '/forms/f/entries/e1')
  expect(links.elements()).toHaveLength(2)
  expect(page.getByText(/Ada/).elements()).toHaveLength(1)
  await expect.element(page.getByRole('link', { name: 'All forms' })).toBeVisible()
})
