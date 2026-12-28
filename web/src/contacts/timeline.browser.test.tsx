import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen'
import { LanguageProvider } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { Cause } from '../../../server/src/segment-uses.ts'
import '../style.css'
import { ContactTimeline } from './timeline.tsx'

let stop = () => {}
afterEach(() => stop())

function open(events: object[]) {
  vi.spyOn(window, 'fetch').mockImplementation(async (url) =>
    Response.json(String(url).includes('/events') ? { events, more: false } : []),
  )
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={{ may: () => true } as unknown as CurrentUser}>
          <ContactTimeline contact={{ id: 'anna' } as never} />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
    vi.restoreAllMocks()
  }
}

test.each<[string, Cause, string | null, string]>([
  ['joined', 'rules', null, 'Fits the rules'],
  ['left', 'rules', null, 'No longer fits the rules'],
  ['joined', 'user', 'Lotte Vermeer', 'Added by Lotte Vermeer'],
  ['left', 'user', 'Lotte Vermeer', 'Removed by Lotte Vermeer'],
  ['left', 'merge', 'Lotte Vermeer', 'Merged by Lotte Vermeer'],
  ['joined', 'import', null, 'Added with import students.csv'],
])('says in a few words why someone %s a segment (%s)', async (move, cause, userName, words) => {
  const details = {
    ...{ segmentId: 's', segment: 'Course', cause },
    ...(cause === 'import' && { import: { id: 'i', name: 'students.csv' } }),
  }
  const at = new Date().toISOString()
  const rest = { note: null, changedAt: null, mayEdit: false, mayDelete: false }
  open([{ id: 'one', at, kind: `segment.${move}`, userName, details, ...rest }])
  const title = move === 'joined' ? 'Joined the segment' : 'Left the segment'
  await expect.element(page.getByText(new RegExp(`^${title}`))).toBeVisible()
  // The names are isolated, for languages from right to left.
  const plain = document.body.textContent!.replace(/[\u2068\u2069]/g, '')
  expect(plain).toContain(`${title} Course`)
  expect(plain).toContain(words)
})
