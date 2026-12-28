import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen'
import { LanguageProvider } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { CampaignContent, CampaignStep } from '../../../server/src/campaign-content.ts'
import type { CampaignChoices } from '../../../server/src/campaigns.ts'
import '../style.css'
import { CampaignPage } from './campaign-page.tsx'
import { CampaignsPage } from './campaigns-page.tsx'

let stop = () => {}
let saved: CampaignContent | undefined
let copies: unknown[] = []
beforeEach(() => {
  localStorage.clear()
  saved = undefined
  copies = []
})
afterEach(() => stop())

const day = { for: 'period', amount: 1, unit: 'days' }
const choices: CampaignChoices = {
  emails: [
    { id: 'hello', name: 'Your brochure', published: true },
    { id: 'later', name: 'Meet your teacher', published: false },
  ],
  forms: [
    {
      ...{ id: 'brochure', name: 'Request a brochure', published: true },
      subjects: [],
      fields: [{ id: 'entry:start', title: 'First lesson', type: 'date' }],
    },
  ],
  contact: [{ id: 'contact:birthdate', title: 'Birthdate', type: 'date' }],
  timeZone: 'Europe/Amsterdam',
}
const usual: CampaignStep[] = [
  { id: 'one', type: 'email', settings: { email: 'hello' } },
  { id: 'two', type: 'wait', settings: day },
  { id: 'three', type: 'email', settings: { email: 'later' } },
]
let round = 0

interface Options {
  steps?: CampaignStep[]
  may?: (key: string) => boolean
  search?: string
  direction?: 'rtl'
  size?: [number, number]
  problems?: object[]
}

async function open({ steps = usual, may = () => true, search = '', ...options }: Options = {}) {
  await page.viewport(...(options.size ?? [1512, 900]))
  // A draft lives on after the page, so every test has a campaign of its own.
  const id = `campaign-${round++}`
  const draft = { format: 1, start: { type: 'form', form: 'brochure' }, steps }
  vi.spyOn(window, 'fetch').mockImplementation(async (path, request) => {
    if (String(path).endsWith('/choices')) return Response.json(choices)
    if (String(path).endsWith('/copy')) {
      copies.push(JSON.parse(String(request?.body)))
      return Response.json({ id: 'copy' })
    }
    if (request?.method === 'PUT') {
      saved = JSON.parse(String(request.body)).content
      return Response.json({ problems: options.problems ?? [] })
    }
    if (String(path).endsWith('/campaigns')) {
      const row = { changedAt: '2026-12-01T10:00:00Z', changedBy: 'Noor', steps: 2 }
      return Response.json([
        { ...row, id: 'a', name: 'Welcome' },
        { ...row, id: 'b', name: 'Open day', changedAt: '2026-12-02T10:00:00Z' },
      ])
    }
    const revision = 'a'.repeat(32)
    return Response.json({ id, name: 'Welcome', draft, revision, problems: options.problems ?? [] })
  })
  const router = createMemoryRouter(
    [
      { path: '/campaigns', element: <CampaignsPage /> },
      { path: '/campaigns/:id', element: <CampaignPage /> },
    ],
    { initialEntries: [search === 'all' ? '/campaigns' : `/campaigns/${id}${search}`] },
  )
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider language="en" direction={options.direction}>
      <UserContext value={{ may } as unknown as CurrentUser}>
        <RouterProvider router={router} />
      </UserContext>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
    vi.restoreAllMocks()
  }
  if (search !== 'all') await vi.waitFor(() => expect(at('start')).toBeTruthy())
  return router
}

const at = (id: string) => document.querySelector<HTMLElement>(`[data-step="${id}"]`)!
/** The steps from the first to the last. Only the first letters of one with a new id. */
const order = () =>
  [...document.querySelectorAll<HTMLElement>('[data-step]')]
    .slice(1)
    .map(({ dataset }) => (dataset.step!.length > 10 ? 'new' : dataset.step))
const focused = () => (document.activeElement as HTMLElement).dataset.step

test('the canvas shows each step, with when it happens', async () => {
  const only = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' }
  const field = { for: 'field', field: 'entry:start', days: 3, side: 'before', time: '09:00' }
  await open({
    steps: [
      { ...usual[0]!, when: { type: 'after', amount: 2, unit: 'days', only } },
      { id: 'two', type: 'wait', settings: field },
      { id: 'three', type: 'email', name: 'The last one', settings: {} },
    ],
  })
  expect(at('start').textContent).toContain('Request a brochure')
  expect(at('one').textContent).toContain('Your brochure')
  expect(at('one').textContent).toContain('After 2 days, Mon to Fri, 09:00 to 17:00')
  expect(at('two').textContent).toContain('3 days before First lesson, 09:00')
  expect(at('three').textContent).toContain('The last one')
})

test('the arrow keys go along the steps, and Alt moves one', async () => {
  await open()
  at('start').focus()
  await userEvent.keyboard('{ArrowRight}{ArrowRight}')
  expect(focused()).toBe('two')
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}')
  expect(order()).toEqual(['two', 'one', 'three'])
  expect(focused()).toBe('two')
  // It is already the first one.
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}')
  expect(order()).toEqual(['two', 'one', 'three'])
  await userEvent.keyboard('{Control>}z{/Control}')
  expect(order()).toEqual(['one', 'two', 'three'])
  await userEvent.keyboard('{End}{Delete}')
  expect(order()).toEqual(['one', 'two'])
  expect(focused()).toBe('two')
  await vi.waitFor(() => expect(saved?.steps.map(({ id }) => id)).toEqual(['one', 'two']))
})

test('from right to left, the left arrow goes on', async () => {
  await open({ direction: 'rtl' })
  at('start').focus()
  await userEvent.keyboard('{ArrowLeft}')
  expect(focused()).toBe('one')
  expect(at('one').getBoundingClientRect().right).toBeLessThan(
    at('start').getBoundingClientRect().left,
  )
})

test('a plus adds a step at its place, and the keyboard goes to the settings', async () => {
  await open()
  at('one').focus()
  await userEvent.keyboard('{Tab}')
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Add a step at place 2')
  await userEvent.keyboard('{Enter}')
  await page.getByRole('menuitem', { name: 'Wait' }).click()
  expect(order()).toEqual(['one', 'new', 'two', 'three'])
  expect(document.activeElement).toBe(page.getByLabelText('Name of this step').element())
  await userEvent.keyboard('{Escape}')
  expect(focused()).toHaveLength(32)
})

/** Drags with a mouse, from the middle of an element to a place in the window. */
function drag(from: Element, x: number, y: number) {
  const { left, top, width, height } = from.getBoundingClientRect()
  const send = (type: string, target: EventTarget, clientX: number, clientY: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        ...{ clientX, clientY, bubbles: true, cancelable: true, pointerId: 1 },
        ...{ pointerType: 'mouse', button: 0 },
      }),
    )
  send('pointerdown', from, left + width / 2, top + height / 2)
  send('pointermove', window, x + 20, y)
  send('pointermove', window, x, y)
  send('pointerup', window, x, y)
}

test('someone drags a new step and a step that is there', async () => {
  await open()
  const { left, top } = at('two').getBoundingClientRect()
  drag(page.getByRole('button', { name: 'Email', exact: true }).element(), left - 10, top + 20)
  await vi.waitFor(() => expect(order()).toEqual(['one', 'new', 'two', 'three']))
  const first = at('one').getBoundingClientRect()
  drag(at('three'), first.left - 10, first.top + 20)
  await vi.waitFor(() => expect(order()).toEqual(['three', 'one', 'new', 'two']))
  // Next to the canvas is no place.
  drag(at('three'), 700, 30)
  await new Promise((done) => setTimeout(done, 50))
  expect(order()).toEqual(['three', 'one', 'new', 'two'])
})

test('a copied step can be pasted in another campaign', async () => {
  await open()
  at('two').focus()
  await userEvent.keyboard('{Control>}c{/Control}')
  stop()
  await open({ steps: [] })
  at('start').focus()
  await userEvent.keyboard('{Control>}v{/Control}')
  expect(order()).toEqual(['new'])
  await vi.waitFor(() => expect(saved?.steps).toMatchObject([{ type: 'wait', settings: day }]))
  expect(saved!.steps[0]!.id).not.toBe('two')
})

test('the settings of a wait change with what it waits for', async () => {
  await open()
  at('two').click()
  await page.getByLabelText('How long').fill('3')
  await vi.waitFor(() => expect(at('two').textContent).toContain('3 days'))
  await page.getByRole('switch', { name: 'At a time of the day' }).click()
  await page.getByRole('switch', { name: 'Only on certain days and hours' }).click()
  await page.getByRole('checkbox', { name: 'Friday' }).click()
  await vi.waitFor(() =>
    expect(saved?.steps[1]?.settings).toEqual({
      ...{ for: 'period', amount: 3, unit: 'days', time: '09:00' },
      only: { days: [1, 2, 3, 4], from: '09:00', to: '17:00' },
    }),
  )
  await page.getByRole('combobox', { name: 'Wait' }).click()
  await page.getByRole('option', { name: 'Until a date of the form or contact' }).click()
  await page.getByRole('combobox', { name: 'Which date' }).click()
  await page.getByRole('option', { name: 'Birthdate' }).click()
  await vi.waitFor(() =>
    expect(saved?.steps[1]?.settings).toEqual({
      ...{ for: 'field', field: 'contact:birthdate', days: 1, side: 'before', time: '09:00' },
    }),
  )
})

test('Check says what is missing, and brings someone there', async () => {
  const problems = [
    { at: 'three', problem: 'own', detail: 'Publish it.', details: { nl: 'Publiceer die.' } },
  ]
  await open({ problems })
  // Nobody has to see that before they ask.
  expect(at('three').textContent).not.toContain('Publish it.')
  await page.getByRole('button', { name: 'Check' }).click()
  const line = page.getByRole('link', { name: /Step 3, .*Meet your teacher.*: Publish it\./ })
  await line.or(page.getByRole('button', { name: /Step 3/ })).click()
  expect(at('three').textContent).toContain('Publish it.')
  expect(document.activeElement).toBe(page.getByLabelText('Name of this step').element())
})

test('on a phone it is a list, with the same steps', async () => {
  await open({ size: [390, 844] })
  const [first, second] = [at('one'), at('two')].map((step) => step.getBoundingClientRect())
  expect(second!.top).toBeGreaterThan(first!.bottom)
  await page.getByRole('button', { name: 'Canvas' }).click()
  await vi.waitFor(() =>
    expect(at('two').getBoundingClientRect().left).toBeGreaterThan(
      at('one').getBoundingClientRect().right,
    ),
  )
})

test('someone who may only look cannot change anything', async () => {
  await open({ may: (key) => key === 'campaigns.view' })
  expect(page.getByRole('button', { name: /^Add a step/ }).elements()).toHaveLength(0)
  at('two').focus()
  await userEvent.keyboard('{Delete}')
  expect(order()).toEqual(['one', 'two', 'three'])
  at('two').click()
  await expect.element(page.getByLabelText('How long')).toBeDisabled()
  expect(page.getByRole('button', { name: 'Remove step' }).elements()).toHaveLength(0)
})

test('a step of a plugin that is gone stays, and someone can remove it', async () => {
  const gone = { type: 'shop:order', kind: 'Order', pluginName: 'Shop', settings: {} }
  await open({ steps: [{ id: 'one', ...gone }] })
  expect(at('one').textContent).toContain('Order')
  at('one').click()
  await expect.element(page.getByText(/This step comes from .*Shop/)).toBeVisible()
  await page.getByRole('button', { name: 'Remove step' }).click()
  expect(order()).toEqual([])
})

test('the list keeps its search and order in the address', async () => {
  const router = await open({ search: 'all' })
  const names = () =>
    page
      .getByRole('heading', { level: 2 })
      .elements()
      .map(({ textContent }) => textContent)
  await vi.waitFor(() => expect(names()).toEqual(['Open day', 'Welcome']))
  await page.getByRole('combobox', { name: 'Sort' }).click()
  await page.getByRole('option', { name: 'Name, Z to A' }).click()
  await vi.waitFor(() => expect(names()).toEqual(['Welcome', 'Open day']))
  expect(router.state.location.search).toBe('?sort=name-desc')
  await page.getByLabelText('Search campaigns').fill('open')
  await vi.waitFor(() => expect(names()).toEqual(['Open day']))
  await vi.waitFor(() => expect(router.state.location.hash).toBe('#search=open'))
})

test('a copy asks again what starts it', async () => {
  await open()
  await page.getByRole('button', { name: 'More for Welcome' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect.element(page.getByLabelText('Name', { exact: true })).toHaveValue('Copy of Welcome')
  await expect.element(page.getByText('Request a brochure').last()).toBeVisible()
  await page.getByRole('button', { name: 'Duplicate' }).last().click()
  await vi.waitFor(() =>
    expect(copies).toEqual([
      { name: 'Copy of Welcome', start: { type: 'form', form: 'brochure' } },
    ]),
  )
})
