import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen'
import { LanguageProvider, Page } from '@vocator/ui-kit'
import { useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { Block, Content } from '../../../server/src/email-content.ts'
import { Editor } from '../emails/editor.tsx'
import { InPageContext } from '../emails/in-page.ts'
import '../style.css'
import { NewPage } from './new-page.tsx'

const user = { may: () => true } as unknown as CurrentUser

let stop = () => {}
afterEach(() => stop())

async function open(screen: ReactNode, answer: (path: string, body?: string) => unknown = () => []) {
  await page.viewport(1512, 900)
  vi.spyOn(window, 'fetch').mockImplementation(async (path, options) =>
    Response.json(answer(String(path), options?.body as string)),
  )
  const router = createMemoryRouter([{ path: '*', element: screen }])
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
  return router
}

const blocks: Block[] = [
  {
    ...{ id: 'group', type: 'section', style: { background: '#112233' } },
    blocks: [{ id: 'words', type: 'text', lines: [{ text: [{ type: 'text', text: 'Clay' }] }] }],
  },
]
const made = vi.fn<(content: Partial<Content>) => void>()

function Screen({ inPage }: { inPage: boolean }) {
  const [content, setContent] = useState<Content>({
    ...{ format: 3, subject: [], preview: [], blocks },
  })
  return (
    <InPageContext value={inPage}>
      <Page compact title="A page">
        <Editor
          content={content}
          onChange={(change) => {
            made(change)
            setContent({ ...content, ...change })
          }}
          problems={[]}
          say={() => ''}
          direction={inPage ? 'rtl' : undefined}
        />
      </Page>
    </InPageContext>
  )
}
const canvas = () => document.querySelector<HTMLElement>('[data-canvas]')!
const group = () => document.querySelector<HTMLElement>('[data-block="group"]')!

test('a group on a page can have a background as wide as the screen', async () => {
  await open(<Screen inPage />)
  await vi.waitFor(() => expect(group()).toBeTruthy())
  expect(canvas().getAttribute('aria-label')).toBe('Page')
  // Its language decides, and not the words.
  expect(canvas().dir).toBe('rtl')
  group().focus()
  await page.getByRole('switch', { name: 'Full-width background' }).click()
  const { style } = made.mock.lastCall![0].blocks![0] as { style?: object }
  expect(style).toEqual({ background: '#112233', width: 'full' })
  const box = group().querySelector<HTMLElement>('.v-section')!
  expect(getComputedStyle(box).borderImageSource).toContain('conic-gradient')
  // A border would be under it.
  expect(page.getByRole('heading', { name: 'Border' }).elements()).toHaveLength(0)
  // Nothing is above the first one.
  expect(getComputedStyle(canvas()).paddingTop).toBe('0px')
})

test('an email does not have that option, and a page has no patterns', async () => {
  await open(<Screen inPage={false} />)
  await vi.waitFor(() => expect(group()).toBeTruthy())
  group().focus()
  await expect.element(page.getByText('Background', { exact: true }).first()).toBeVisible()
  expect(page.getByText('Full-width background').elements()).toHaveLength(0)
  await expect.element(page.getByRole('tab', { name: 'Patterns' })).toBeVisible()
  stop()
  await open(<Screen inPage />)
  await vi.waitFor(() => expect(group()).toBeTruthy())
  expect(page.getByRole('tab', { name: 'Patterns' }).elements()).toHaveLength(0)
})

test('the address follows the name, until someone writes one', async () => {
  const sent: unknown[] = []
  const router = await open(<NewPage asPage />, (_path, body) => {
    if (body) sent.push(JSON.parse(body))
    return { id: 'new' }
  })
  const [name, address] = [page.getByLabelText('Name'), page.getByLabelText('Address')]
  await name.fill('Café & bar')
  await expect.element(address).toHaveValue('cafe-bar')
  await address.fill('Media/Our Bar')
  await expect.element(address).toHaveValue('media/our-bar')
  await expect.element(page.getByText(/^Vocator uses this address itself/)).toBeVisible()
  await address.fill('bar')
  await name.fill('Another name')
  await expect.element(address).toHaveValue('bar')
  await page.getByRole('button', { name: 'Make landing page' }).click()
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/pages/new'))
  expect(sent).toEqual([{ name: 'Another name', address: 'bar', language: 'en' }])
})
