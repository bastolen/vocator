import type { Email } from '@vocator/emails'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { CampaignContent, CampaignStep } from './campaign-content.ts'
import type { Content } from './email-content.ts'
import { formAfter, formTexts, type FormBlock } from './form-content.ts'
import { createVisits } from './form-visits.ts'
import type { Failure } from './mail.ts'
import type { Rule } from './rules.ts'
import { createTestDatabase, startVocator, testSecret, type Send } from './testing.ts'

const { db, drop } = await createTestDatabase()
const mails: (Email & { to: string })[] = []
let failure: Partial<Failure> | undefined
let vocator: Awaited<ReturnType<typeof startVocator>>
let admin: Send

beforeAll(async () => {
  vocator = await startVocator({
    db,
    async sendMail(mail) {
      if (failure) throw Object.assign(new Error('No mail today'), failure)
      mails.push(mail)
    },
  })
  admin = await vocator.logInAsAdmin()
})
afterAll(async () => {
  vocator.stop()
  await drop()
})
beforeEach(async () => {
  await db.deleteFrom('campaigns').execute()
  await db.deleteFrom('contacts').execute()
  mails.length = 0
  failure = undefined
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

const path = '/auth/api/campaigns'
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
const newRevision = () => crypto.randomUUID().replaceAll('-', '')

const questions = [
  ...[{ id: 'a', type: 'email', title: 'Email', name: 'email', field: 'email', required: true }],
  ...[{ id: 'b', type: 'text', title: 'Name', name: 'name', field: 'first_name' }],
  {
    ...{ id: 'c', type: 'dropdown', title: 'Course', name: 'course' },
    options: [
      { label: 'Pottery for all', value: 'pottery' },
      { label: 'Drawing', value: 'drawing' },
    ],
  },
  { id: 'd', type: 'date', title: 'First lesson', name: 'start' },
] as FormBlock[]

async function addForm() {
  const content = {
    ...{ format: 1 as const, blocks: questions, texts: formTexts.en, after: formAfter.en },
  }
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Request a brochure', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  return id
}

let visitors = 0
async function fillIn(form: string, answers: Record<string, string>) {
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 60_000)
  const { token } = createVisits(testSecret).open(form)
  clock.mockRestore()
  const response = await fetch(`${vocator.publicUrl}/e/forms/${form}`, {
    ...{ method: 'POST', redirect: 'manual' },
    body: new URLSearchParams({ _token: token, ...answers }),
    headers: { 'X-Forwarded-For': `198.51.100.${++visitors}` },
  })
  expect(response.status).toBeLessThan(400)
}

const words: Content = {
  format: 3,
  subject: [
    { type: 'text', text: 'About ' },
    { type: 'field', field: 'entry:course', fallback: 'our courses' },
  ],
  preview: [],
  blocks: [
    {
      ...{ id: 'text', type: 'text' },
      lines: [
        {
          text: [
            { type: 'text', text: 'It starts on ' },
            { type: 'field', field: 'entry:start', fallback: 'a day that you choose' },
          ],
        },
      ],
    },
  ],
}
async function addEmail() {
  const emails = '/auth/api/emails'
  const { id } = await answer(admin(emails, { json: { name: 'Your brochure' } }), 201)
  const { revision } = await answer(admin(`${emails}/${id}`))
  const to = newRevision()
  const json = { name: 'Your brochure', content: words, from: [revision], to }
  await answer(admin(`${emails}/${id}`, { method: 'PUT', json }))
  expect((await admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } })).ok).toBe(
    true,
  )
  return id as string
}

const step = (id: string, type: string, settings: object = {}, more: object = {}) =>
  ({ id, type, settings, ...more }) as CampaignStep
const hour = { for: 'period', amount: 1, unit: 'hours' }

async function save(id: string, steps: CampaignStep[], start: object, more: object = {}) {
  const { revision } = await answer(admin(`${path}/${id}`))
  const to = newRevision()
  const content = { format: 1, start: { type: 'form', ...start }, steps, ...more }
  await answer(admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }))
  return to
}

async function make(steps: CampaignStep[], start: object, more: object = {}) {
  const json = { name: 'Follow-up', start: { type: 'form' } }
  const { id } = await answer(admin(path, { json }), 201)
  return { id: id as string, revision: await save(id, steps, start, more) }
}
const addPerson = async (more: object = {}): Promise<string> =>
  (await answer(admin('/auth/api/contacts', { json: { email: 'zoe@example.com', ...more } }), 201))
    .id
const began = '2026-12-01T09:00:00.000Z'

/** Says what a test does at a step, and at which step it is after that. */
const walker =
  (id: string, revision: string, contact: string, from = admin) =>
  (at?: string, more: object = {}, status = 200) =>
    answer(
      from(`${path}/${id}/test`, {
        json: { contact, began, revision, at, time: began, ...more },
      }),
      status,
    )
/** Everything that a test could leave behind. */
const traces = async () => ({
  runs: await db.selectFrom('campaignRuns').select('id').execute(),
  sent: await db.selectFrom('sentEmails').select('id').execute(),
  events: (await db.selectFrom('contactEvents').select('kind').execute()).filter(
    ({ kind }) => !kind.startsWith('contact.') && kind !== 'form.sent',
  ),
})

const courseIs = (value: string): Rule => ({ on: 'entry:course', is: 'any', value: [value] })
const split = (...rules: Rule[]) =>
  step(
    'split',
    'split',
    { paths: [{ id: 'yes', rules: { match: 'all', rules } }] },
    {
      paths: [
        { id: 'yes', steps: [step('leave', 'leave')] },
        { id: 'else', steps: [step('last', 'wait', hour)] },
      ],
    },
  )

test('a test goes through the steps with the last answers, and leaves nothing behind', async () => {
  const [form, email] = [await addForm(), await addEmail()]
  await fillIn(form, { email: 'zoe@example.com', course: 'drawing', start: '2027-03-31' })
  const { id: contact } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow()
  const steps = [
    step('wait', 'wait', hour),
    step('email', 'email', { email }),
    split(courseIs('drawing')),
  ]
  const { id, revision } = await make(steps, { form })
  const go = walker(id, revision, contact)
  expect(await go()).toEqual({
    start: { entry: expect.any(String) },
    next: { step: 'wait', at: '2026-12-01T10:00:00.000Z' },
  })
  expect(await go('wait')).toMatchObject({ done: { step: 'wait' }, next: { step: 'email' } })
  expect(await go('email')).toMatchObject({
    done: { step: 'email', email: { subject: 'About Drawing', hides: false } },
    next: { step: 'split', at: began },
  })
  const query = new URLSearchParams({ contact, began, step: 'email' })
  const shown = await admin(`${path}/${id}/test/email?${query}`)
  expect(shown.headers.get('content-security-policy')).toContain('sandbox')
  expect(await shown.text()).toContain('31 March 2027')
  expect(await go('split')).toMatchObject({
    done: { step: 'split', path: 'yes' },
    next: { step: 'leave' },
  })
  expect(await go('leave')).toMatchObject({ done: { step: 'leave' }, ended: 'leave' })
  expect(mails).toEqual([])
  expect(await traces()).toEqual({ runs: [], sent: [], events: [] })
})

test('a test ends at the step that deletes the contact, and the contact stays', async () => {
  const form = await addForm()
  const contact = await addPerson()
  const { id, revision } = await make([step('gone', 'delete')], { form })
  expect(await walker(id, revision, contact)('gone')).toMatchObject({
    ...{ done: { step: 'gone', isChange: true }, ended: 'leave' },
  })
  const found = await db.selectFrom('contacts').select('id').where('id', '=', contact).execute()
  expect(found).toHaveLength(1)
})

test('an email of a test only goes to whoever tests', async () => {
  const [form, email] = [await addForm(), await addEmail()]
  const contact = await addPerson()
  const { id, revision } = await make([step('email', 'email', { email })], { form })
  const go = walker(id, revision, contact)
  const { done, start } = await go('email', { toMe: true })
  expect(start).toEqual({ isEmpty: true })
  const { email: own } = await db.selectFrom('users').select('email').executeTakeFirstOrThrow()
  expect(done.email).toMatchObject({ subject: 'About our courses', sentTo: own })
  expect(mails.map(({ to, subject }) => [to, subject])).toEqual([[own, '[Test] About our courses']])
  expect((await traces()).sent).toEqual([])
  // Someone who gets no email in the campaign gets none in a test.
  await db.updateTable('contacts').set({ blockedAt: new Date() }).execute()
  expect((await go('email', { toMe: true })).done.email).toMatchObject({ problem: 'blocked' })
  expect(mails).toHaveLength(1)
})

test('chance decides nothing in a test, so someone chooses the path', async () => {
  const form = await addForm()
  const random = step(
    'random',
    'random',
    {
      paths: [
        { id: 'a', percent: 50 },
        { id: 'b', percent: 50 },
      ],
    },
    {
      paths: [
        { id: 'a', steps: [] },
        { id: 'b', steps: [step('last', 'wait', hour)] },
      ],
    },
  )
  const { id, revision } = await make([random], { form }, { stay: true })
  const go = walker(id, revision, await addPerson())
  expect(await go('random')).toMatchObject({ choose: { step: 'random', why: 'chance' } })
  expect(await go('random', { path: 'b' })).toMatchObject({ next: { step: 'last' } })
  expect(await go('random', { path: 'a' })).toMatchObject({ isAtEnd: true })
  await expectRefusal(go('random', { path: 'c' }, 400))
})
async function expectRefusal(refused: Promise<{ code: string }>, code = 'no-path') {
  expect((await refused).code).toBe(code)
}

test('rules look at the time in the test, and someone can leave early', async () => {
  const form = await addForm()
  const contact = await addPerson({ fields: { birthdate: '1990-06-15' } })
  const soon: Rule = { on: 'contact:birthdate', is: 'yearly-today' }
  const exits = { match: 'any', rules: [{ on: 'contact:city', is: 'is', value: 'Delft' }, soon] }
  const { id, revision } = await make([step('one', 'wait', hour)], { form }, { exits })
  const go = walker(id, revision, contact)
  expect(await go('one')).toMatchObject({ done: { step: 'one' }, ended: 'end' })
  expect(await go('one', { time: '2027-06-15T10:00:00Z' })).toEqual({
    start: { isEmpty: true },
    ended: 'exit',
    exit: { match: 'all', rules: [soon] },
  })
})

test('a test does not give a sensitive field away', async () => {
  const debt = { name: 'debt', title: 'Debt', type: 'date', sensitive: true }
  await answer(admin('/auth/api/contact-fields', { json: debt }), 201)
  const form = await addForm()
  const contact = await addPerson({ fields: { debt: '2027-01-15' } })
  const filled: Rule = { on: 'contact:debt', is: 'filled' }
  const untilDebt = step('until', 'wait', {
    ...{ for: 'field', field: 'contact:debt', days: 0, side: 'after', time: '09:00' },
  })
  const { id, revision } = await make(
    [untilDebt, split(filled)],
    { form },
    { exits: { match: 'all', rules: [filled] } },
  )
  const viewer = await vocator.logInWithRole({
    'contacts.view': 'all',
    'campaigns.edit': 'all',
    'campaigns.view': 'all',
  })
  const go = walker(id, revision, contact, viewer)
  expect(await go()).toMatchObject({
    exitHidden: true,
    next: { step: 'until', at: began, isHidden: true },
  })
  expect(await go('split')).toMatchObject({ choose: { step: 'split', why: 'hidden' } })
  expect(await go('split', { path: 'else' })).toMatchObject({ done: { path: 'else' } })
  // Whoever may see the field gets the real answer.
  const all = walker(id, revision, contact)
  expect((await all()).next.at).toContain('2027-01-15')
  expect(await all('split')).toMatchObject({ ended: 'exit' })
  await db.deleteFrom('contactFields').where('name', '=', 'debt').execute()
})

test('a test is only for who may change campaigns, with a contact that they see', async () => {
  const form = await addForm()
  const contact = await addPerson()
  const { id, revision } = await make([step('one', 'wait', hour)], { form })
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all', 'campaigns.view': 'all' })
  await walker(id, revision, contact, viewer)(undefined, {}, 403)
  const own = await vocator.logInWithRole({
    'contacts.view': 'own',
    'campaigns.view': 'all',
    'campaigns.edit': 'all',
  })
  await walker(id, revision, contact, own)(undefined, {}, 404)
  await expectRefusal(walker(id, 'old', contact)(undefined, {}, 409), 'draft-changed')
  const unfinished = await make([step('email', 'email')], { form })
  await expectRefusal(
    walker(unfinished.id, unfinished.revision, contact)(undefined, {}, 409),
    'campaign-problems',
  )
})
