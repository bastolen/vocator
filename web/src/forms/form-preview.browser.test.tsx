import { LanguageProvider } from '@vocator/ui-kit'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { formAfter, formTexts, type FormContent } from '../../../server/src/form-content.ts'
import '../style.css'
import { FormPreview } from './form-preview.tsx'

const column = (id: string, title: string) => ({
  width: 1,
  blocks: [{ id, type: 'text' as const, title, name: id }],
})
const content: FormContent = {
  ...{ format: 1, texts: formTexts.en, after: formAfter.en },
  blocks: [
    { id: 'row', type: 'columns', columns: [column('first', 'First'), column('last', 'Last')] },
    { id: 'source', type: 'hidden', title: 'Source', name: 'source' },
  ],
}

let stop = () => {}
afterEach(() => stop())

function open(content: FormContent) {
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  root.render(
    <LanguageProvider>
      <FormPreview {...{ content, published: true, which: 'draft', onWhich: () => {} }}>
        Only a draft
      </FormPreview>
    </LanguageProvider>,
  )
  stop = () => {
    root.unmount()
    place.remove()
  }
}
const topOf = (title: string) =>
  page.getByText(title, { exact: true }).element().getBoundingClientRect().top

test('columns are next to each other on a computer and below each other on a phone', async () => {
  await page.viewport(1512, 900)
  open(content)
  await expect.element(page.getByText('First', { exact: true })).toBeVisible()
  expect(topOf('Last')).toBe(topOf('First'))
  await page.getByText('Phone', { exact: true }).click()
  await expect.poll(() => topOf('Last') - topOf('First')).toBeGreaterThan(40)
})

test('a hidden field is not in the form, and the preview says so', async () => {
  await page.viewport(1512, 900)
  open(content)
  await expect.element(page.getByText(/hidden fields: .Source/)).toBeVisible()
  expect(page.getByText('Source', { exact: true }).elements()).toHaveLength(0)
})

test('the page reads from right to left when the form does', async () => {
  await page.viewport(1512, 900)
  open({ ...content, blocks: [{ id: 'a', type: 'text', title: 'الاسم', name: 'a' }] })
  await expect.element(page.getByText('الاسم')).toBeVisible()
  const form = page.getByRole('region', { name: 'Form', exact: true }).element()
  expect(form.getBoundingClientRect().right).toBeLessThan(innerWidth / 2)
})
