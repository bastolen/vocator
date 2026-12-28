import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen'
import { LanguageProvider, Toasts } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import '../style.css'
import { MailPage } from './mail-page.tsx'

let stop = () => {}
afterEach(() => stop())

const address = 'https://vocator.example/webhooks/mail/example/secret'
const reports = { canTurnOn: false, address, turnedOnAt: null, heardAt: null }

function open(service: object = {}, answer = () => Response.json({})) {
  const asked: string[] = []
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method === 'POST') {
      asked.push(String(url))
      return answer()
    }
    if (String(url).endsWith('/mail/domain')) return Response.json({ check: null })
    const example = {
      ...{ id: 'example', title: 'Example', description: 'With a key', fields: [], env: [] },
      ...{ saved: {}, ...service },
    }
    return Response.json({
      ...{ version: 1, inEnv: false, senderInEnv: false, service: 'example', services: [example] },
      ...{ gone: false, broken: false, to: 'a@example.com' },
      pace: { perSecond: 10, version: 0, inEnv: false },
      following: {
        ...{ opens: 'totals', clicks: 'on', versions: { opens: 0, clicks: 0 } },
        inEnv: { opens: false, clicks: false },
      },
    })
  })
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider>
      <UserContext value={{ id: 'u', may: () => true } as unknown as CurrentUser}>
        <MemoryRouter>
          <MailPage reloadSession={() => {}} />
          <Toasts />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
    vi.restoreAllMocks()
  }
  return asked
}
const turnOn = () => page.getByRole('button', { name: 'Turn on reports' })

test('says what to set up at the service, and when it told something', async () => {
  open({ reports: { ...reports, steps: ['Make a topic', 'Subscribe the address'] } })
  await expect.element(page.getByText('No report came in yet.')).toBeVisible()
  await expect.element(page.getByText('Subscribe the address')).toBeVisible()
  await expect.element(page.getByText(address)).toBeVisible()
  expect(turnOn().elements()).toHaveLength(0)
  stop()
  open({ reports: { ...reports, address: null, heardAt: '2027-01-12T10:00:00.000Z' } })
  await expect.element(page.getByText(/^The last report came in on January 12, 2027/)).toBeVisible()
  expect(page.getByText('Address for reports').elements()).toHaveLength(0)
})

test('turns the reports on with one button, and says why that does not work', async () => {
  const taken = () => Response.json({ error: 'Taken', code: 'reports-taken' }, { status: 409 })
  const asked = open({ reports: { ...reports, canTurnOn: true } }, taken)
  await turnOn().click()
  await expect.element(page.getByText(/already sends its reports to another address/)).toBeVisible()
  expect(asked).toEqual(['/auth/api/mail/reports'])
  stop()
  open({ reports: { ...reports, canTurnOn: true } })
  await turnOn().click()
  await expect.element(page.getByText('Reports are turned on')).toBeVisible()
})

test('says it when the service cannot reach Vocator, or never tells anything', async () => {
  open({ reports: { ...reports, canTurnOn: true, address: 'http://localhost:4000/webhooks' } })
  await expect.element(page.getByText(/cannot reach this Vocator/)).toBeVisible()
  expect(turnOn().elements()).toHaveLength(0)
  stop()
  open()
  await expect.element(page.getByText(/^With this service, Vocator only knows/)).toBeVisible()
})
