import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen'
import { LanguageProvider } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import '../style.css'
import { AppPage } from './app-page.tsx'
import { AppsPage } from './apps-page.tsx'
import { NewAppPage } from './new-app-page.tsx'

const permission = (key: string, title: string, mayGive = true) => ({
  ...{ key, title, titles: {}, description: `About ${title}`, descriptions: {}, owned: false, mayGive },
})
const groups = [
  {
    ...{ id: 'contacts', title: 'Contacts', titles: {}, plugin: false },
    permissions: [permission('contacts.view', 'View'), permission('contacts.delete', 'Delete', false)],
  },
]
const app = {
  roles: [],
  ...{ id: 'one', name: 'Webshop', permissions: ['contacts.view'], perMinute: 6000, lastDay: null },
  ...{ expired: false, unused: false, createdAt: '2026-12-01T09:00:00Z', lastUsedAt: null },
  ...{ maker: 'Ada', makerGone: false, shortKey: 'voc_abc…wxyz', oldKeyStopsAt: null, mayManage: true },
}
const request = {
  ...{ id: '9', at: '2026-12-28T09:00:00Z', request: 'GET /app', status: 200, code: null },
  milliseconds: 4,
}

let stop = () => {}
afterEach(() => stop())

function Address() {
  const { pathname, search, state } = useLocation()
  return <output aria-label="Address">{pathname + search + (state ? JSON.stringify(state) : '')}</output>
}
const address = page.getByLabelText('Address', { exact: true })

/** Opens a page, and gives what it sent to the server. */
async function open(
  path: string,
  { admin = true, width = 1280, roles = [], ...change }: Record<string, any> = {}) {
  await page.viewport(width, 900)
  const sent: { path: string; method: string; body?: any }[] = []
  const shown = { ...app, ...change }
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const { pathname, search } = new URL(String(input), location.href)
    const path = pathname.replace('/auth/api', '') + search
    const { method = 'GET', body } = init ?? {}
    sent.push({ path, method, body: body ? JSON.parse(String(body)) : undefined })
    if (method !== 'GET') return Response.json({ id: 'one', key: 'voc_secret' })
    const about = { groups, roles, today: '2026-12-28' }
    if (path.startsWith('/apps/one/requests')) {
      return Response.json({ requests: path.includes('errors') ? [] : [request], more: false, days: 7 })
    }
    if (path === '/apps/one') return Response.json({ ...about, app: shown })
    return Response.json({ ...about, apps: [shown], address: 'https://vocator.example.com/api/v1' })
  })
  const user = { admin, may: () => true } as unknown as CurrentUser
  const pages = (
    <>
      <Outlet />
      <Address />
    </>
  )
  const children = [
    { path: '/settings/api', element: <AppsPage /> },
    { path: '/settings/api/new', element: <NewAppPage /> },
    { path: '/settings/api/:id', element: <AppPage /> },
  ]
  const router = createMemoryRouter([{ element: pages, children }], { initialEntries: [path] })
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <RouterProvider router={router} />
      </UserContext>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
    vi.restoreAllMocks()
  }
  return sent
}

test('the list says what an app may do and what is going on with it', async () => {
  for (const width of [1280, 390]) {
    await open('/settings/api', { width, expired: true, lastDay: '2026-12-01' })
    await expect.element(page.getByRole('link', { name: 'Webshop' })).toBeVisible()
    await expect.element(page.getByText('Contacts: View')).toBeVisible()
    await expect.element(page.getByText('Expired')).toBeVisible()
    stop()
  }
})

test('makes an app, and shows its key once', async () => {
  const sent = await open('/settings/api/new')
  await page.getByLabelText('Name').fill('Webshop')
  await page.getByText('No access').click()
  await page.getByRole('checkbox', { name: /View/ }).click()
  // Nobody can give what they may not do themselves.
  await expect.element(page.getByRole('checkbox', { name: /Delete/ })).toBeDisabled()
  await page.getByRole('button', { name: 'Make app' }).click()
  await expect.element(page.getByText('voc_secret')).toBeVisible()
  expect(sent.find(({ method }) => method === 'POST')!.body).toEqual({
    ...{ name: 'Webshop', permissions: ['contacts.view'], perMinute: 6000, lastDay: null },
    ...{ addresses: [], roles: [] },
  })
  await page.getByRole('button', { name: 'I have copied the key' }).click()
  await expect.element(address).toHaveTextContent('/settings/api/one')
  await expect.element(page.getByText('voc_secret')).not.toBeInTheDocument()
  expect(address.element().textContent).not.toContain('voc_')
})

test('a limit to some IP addresses needs at least one', async () => {
  const sent = await open('/settings/api/one')
  await page.getByRole('switch', { name: /Only from some IP addresses/ }).click()
  await page.getByRole('button', { name: /^Save/ }).click()
  await expect.element(page.getByText('Fill in at least one IP address.')).toBeVisible()
  expect(sent.some(({ method }) => method === 'PUT')).toBe(false)
  await page.getByLabelText('IP addresses', { exact: true }).fill('192.0.2.1\n198.51.100.0/24')
  await page.getByRole('button', { name: /^Save/ }).click()
  await vi.waitFor(() =>
    expect(sent.find(({ method }) => method === 'PUT')?.body.addresses).toEqual([
      ...['192.0.2.1', '198.51.100.0/24'],
    ]),
  )
})

test('someone who is no administrator neither sees nor sends IP addresses', async () => {
  const sent = await open('/settings/api/one', { admin: false })
  await page.getByLabelText('Name').fill('Shop')
  await expect.element(page.getByRole('switch')).not.toBeInTheDocument()
  await page.getByRole('button', { name: /^Save/ }).click()
  await vi.waitFor(() => expect(sent.some(({ method }) => method === 'PUT')).toBe(true))
  expect(sent.find(({ method }) => method === 'PUT')!.body).not.toHaveProperty('addresses')
})

test('an app that can do more than you is only to look at', async () => {
  await open('/settings/api/one', { mayManage: false })
  await expect.element(page.getByText('This app can do more than you')).toBeVisible()
  await expect.element(page.getByRole('textbox')).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: 'New key' })).not.toBeInTheDocument()
})

test('a new key can let the old one work for a day', async () => {
  const sent = await open('/settings/api/one')
  await expect.element(page.getByText('voc_abc…wxyz')).toBeVisible()
  await page.getByRole('button', { name: 'New key' }).click()
  await page.getByRole('radio', { name: /24 more hours/ }).click()
  await page.getByRole('button', { name: 'Make new key' }).click()
  await expect.element(page.getByText('voc_secret')).toBeVisible()
  expect(sent.find(({ method }) => method === 'POST')).toMatchObject({
    ...{ path: '/apps/one/key', body: { oldKey: 'day' } },
  })
})

test('the requests keep their filter in the address', async () => {
  await open('/settings/api/one?tab=requests&show=errors')
  await expect.element(page.getByText('No errors')).toBeVisible()
  await page.getByRole('button', { name: 'Show all requests' }).click()
  await expect.element(page.getByText('GET /app')).toBeVisible()
  await expect.element(address).toHaveTextContent('/settings/api/one?tab=requests')
})

test('someone chooses which roles an app can give, once it may change users', async () => {
  const part = {
    ...{ id: 'users', title: 'Users', titles: {}, plugin: false },
    permissions: [permission('users.edit', 'Edit')],
  }
  const role = { description: '', mayGive: true }
  const roles = [
    { ...role, id: 'editor', name: 'Editor' },
    { ...role, id: 'boss', name: 'Boss', mayGive: false },
  ]
  groups.push(part)
  for (const width of [1280, 390]) {
    const sent = await open('/settings/api/one', { roles, width })
    const users = page.getByRole('group', { name: 'Users', exact: true })
    const choice = users.getByRole('group', { name: 'Roles the app may give' })
    await expect.element(page.getByText('No access')).toBeVisible()
    await expect.element(choice).not.toBeInTheDocument()
    await page.getByText('No access').click()
    await page.getByRole('checkbox', { name: /Edit/ }).click()
    await expect.element(page.getByText('Without a role, the app cannot change any user.')).toBeVisible()
    await expect.element(choice.getByRole('checkbox', { name: /Boss/ })).toBeDisabled()
    await choice.getByRole('checkbox', { name: /Editor/ }).click()
    await expect.element(page.getByText('Roles: Editor')).toBeVisible()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await vi.waitFor(() =>
      expect(sent.find(({ method }) => method === 'PUT')?.body).toMatchObject({
        ...{ permissions: ['contacts.view', 'users.edit'], roles: ['editor'] },
      }),
    )
    stop()
  }
  groups.pop()
})
