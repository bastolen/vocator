import { LanguageProvider, Toasts } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import '../style.css'
import { Contactable } from './contactable.tsx'
import type { OneContact } from './use-contacts.ts'

let stop = () => {}
afterEach(() => stop())

const nothing = {
  ...{ id: 'ada', mayEdit: true, unsubscribedAt: null, unsubscribedReason: null },
  ...{ unsubscribedWith: null, blockedAt: null, blockedReason: null },
}

function open(change: Partial<OneContact> = {}) {
  const sent: { url: string; body: unknown }[] = []
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return Response.json({})
  })
  const reload = vi.fn()
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <Contactable contact={{ ...nothing, ...change } as OneContact} name="Ada" reload={reload} />
        <Toasts />
      </MemoryRouter>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
    vi.restoreAllMocks()
  }
  return { sent, reload }
}
const button = (name: string) => page.getByRole('button', { name })
/** Without the button that closes a message. */
const buttons = () =>
  page
    .getByRole('button')
    .elements()
    .map((one) => one.textContent)
    .filter((name) => /contact|ubscribe/.test(name))
const inDialog = (name: string) => page.getByRole('dialog').getByRole('button', { name })

test('someone can be unsubscribed without a reason', async () => {
  const { sent, reload } = open()
  await expect.element(page.getByText('Gets all emails')).toBeVisible()
  await button('Unsubscribe').click()
  await inDialog('Unsubscribe').click()
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
  expect(sent).toEqual([
    {
      url: expect.stringContaining('/contacts/ada/contactable'),
      body: { way: 'unsubscribed', reason: '' },
    },
  ])
})

test('subscribing someone again needs a reason', async () => {
  const { sent, reload } = open({
    ...{ unsubscribedAt: '2026-12-01T12:00:00Z', unsubscribedReason: 'Too many' },
    unsubscribedWith: 'Autumn',
  })
  await expect.element(page.getByText(/2026, with the email .Autumn/)).toBeVisible()
  await expect.element(page.getByText('Too many')).toBeVisible()
  await button('Subscribe again').click()
  await inDialog('Subscribe again').click()
  await expect.element(page.getByText('Fill in a reason.')).toBeVisible()
  expect(sent).toEqual([])
  await page.getByRole('dialog').getByRole('textbox').fill('Asked by phone')
  await inDialog('Subscribe again').click()
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
  expect(sent[0]!.body).toEqual({ way: 'subscribed', reason: 'Asked by phone' })
})

test('a blocked contact can only be allowed again, by who may edit', async () => {
  open({ blockedAt: '2026-12-01T12:00:00Z', blockedReason: 'Legal case' })
  await expect.element(page.getByText('Gets no email at all.')).toBeVisible()
  await expect.element(button('Allow contact again')).toBeVisible()
  expect(buttons()).toEqual(['Allow contact again'])
  stop()
  open({ mayEdit: false })
  await expect.element(page.getByText('Gets all emails')).toBeVisible()
  expect(buttons()).toEqual([])
})
