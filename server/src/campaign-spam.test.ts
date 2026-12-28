import type { Email } from '@vocator/emails'
import { sql } from 'kysely'
import type { Permissions } from '@vocator/plugin-kit/server'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { runBackground } from './background-commands.ts'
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
    env: { ALLOWED_HOSTS: 'shop.example' },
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
const goLive = (id: string, revision: string, more = {}, from = admin) =>
  from(`${path}/${id}/live`, { json: { revision, ...more } })

/** A campaign that is live. */
async function start(
  steps: CampaignStep[],
  options: Partial<CampaignContent['start'] & { type: 'form' }> = {},
  more: object = {},
) {
  const form = options.form ?? (await addForm())
  const json = { name: 'Brochure follow-up', start: { type: 'form', form } }
  const { id } = await answer(admin(path, { json }), 201)
  const revision = await save(id, steps, { form, ...options }, more)
  await answer(goLive(id, revision))
  return { id: id as string, form }
}

const log = { log: vi.fn(), error: vi.fn() }
const run = () => vocator.app.campaigns.run(new AbortController().signal, log)
/** As if everything that waits has waited long enough. */
const letTimePass = () =>
  db
    .updateTable('campaignRuns')
    .set({ dueAt: sql`now() - interval '1 second'` })
    .where('dueAt', 'is not', null)
    .execute()
const runs = (campaign: string) =>
  db
    .selectFrom('campaignRuns')
    .select(['id', 'contactId', 'step', 'reason', 'failed', 'problem', 'tries', 'dueAt'])
    .where('campaignId', '=', campaign)
    .orderBy('startedAt')
    .execute()
const did = async (campaign: string) =>
  (
    await db
      .selectFrom('campaignRunSteps')
      .innerJoin('campaignRuns', 'campaignRuns.id', 'runId')
      .select(['campaignRunSteps.step', 'path'])
      .where('campaignId', '=', campaign)
      .orderBy('startedAt')
      .orderBy('at')
      .execute()
  ).map(({ step, path }) => (path ? `${step}>${path}` : step))
let people = 0
const newPerson = () => `ada${++people}@example.com`

const contacts = '/auth/api/contacts'
const addPerson = async (more: object = {}): Promise<string> =>
  (await answer(admin(contacts, { json: { email: newPerson(), ...more } }), 201)).id
const person = (id: string) => answer(admin(`${contacts}/${id}`))
const stored = (id: string) =>
  db.selectFrom('contacts').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
const eventsOf = async (id: string, from = admin) =>
  (await answer(from(`${contacts}/${id}/events`))).events
const addByHand = (campaign: string, contact: string) =>
  answer(admin(`${path}/${campaign}/people`, { json: { contact } }))
const addField = (json: object) =>
  answer(admin('/auth/api/contact-fields', { json: { type: 'text', ...json } }), 201)
const problemsOf = async (steps: CampaignStep[]) => {
  const { id } = await answer(
    admin(path, { json: { name: 'Draft', start: { type: 'form' } } }),
    201,
  )
  await save(id, steps, { form: await addForm() })
  const { problems } = await answer(admin(`${path}/${id}`))
  return problems.map(({ at, detail }: { at: string; detail: string }) => [at, detail])
}
const text = (words: string) => [{ type: 'text', text: words }]
const set = (field: string, value: unknown) => ({ field, how: 'set', value })


const spamOf = (id: string) =>
  db
    .selectFrom('campaignRuns')
    .select(['step', 'reason', 'problem', 'contactId'])
    .where('campaignId', '=', id)
    .where('entryId', 'is not', null)
    .execute()
/** The hidden question that only robots fill in makes it suspected spam. */
const sendSpam = async (form: string, answers: Record<string, string> = {}) => {
  await fillIn(form, { email: newPerson(), 'contact-url': 'https://spam.example', ...answers })
  return db
    .selectFrom('formEntries')
    .select(['id', 'spam', 'contactId'])
    .where('formId', '=', form)
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow()
}
const tell = (id: string, words = 'Look') =>
  step(id, 'colleague', { to: 'address', address: 'team@example.com', language: 'en', text: text(words) })

test('suspected spam takes its own route, and has no contact', async () => {
  const split = {
    ...step('s', 'split', {
      paths: [
        { id: 'y', rules: { match: 'all', rules: [{ on: 'entry:email', is: 'contains', value: 'vip' }] } },
      ],
    }),
    paths: [
      { id: 'y', steps: [tell('t', 'Important')] },
      { id: 'else', steps: [] },
    ],
  } as unknown as CampaignStep
  const { id, form } = await start([step('w', 'wait', hour)], {}, { spam: [split] })
  mails.length = 0
  const entry = await sendSpam(form, { email: 'vip@example.com' })
  expect(entry).toMatchObject({ contactId: null, spam: expect.any(Array) })
  await run()
  await run()
  expect(await spamOf(id)).toEqual([{ step: null, reason: 'end', problem: null, contactId: null }])
  expect(mails).toMatchObject([{ to: 'team@example.com', text: expect.stringContaining('Important') }])
  await sendSpam(form)
  await run()
  expect(mails).toHaveLength(1)
})

test('without a route, suspected spam starts nothing', async () => {
  const { id, form } = await start([step('w', 'wait', hour)])
  await sendSpam(form)
  expect(await runs(id)).toEqual([])
})

test('whoever says that it is not spam chooses what happens in the campaign', async () => {
  const { id, form } = await start([step('w', 'wait', hour)], {}, { spam: [step('x', 'wait', hour)] })
  const release = (entry: string, json: object) =>
    answer(admin(`/auth/api/forms/${form}/entries/${entry}/not-spam`, { json }))
  const normal = async () => (await runs(id)).filter(({ contactId }) => contactId).length
  await release((await sendSpam(form)).id, {})
  expect(await normal()).toBe(1)
  expect(await spamOf(id)).toMatchObject([{ reason: 'not-spam' }])
  await release((await sendSpam(form)).id, { startsCampaigns: false, endsSpam: false })
  expect(await normal()).toBe(1)
  expect((await spamOf(id)).filter(({ reason }) => !reason)).toHaveLength(1)
})

test('a deleted entry takes its run along', async () => {
  const { id, form } = await start([step('w', 'wait', hour)], {}, { spam: [step('x', 'wait', hour)] })
  const { id: entry } = await sendSpam(form)
  expect(await spamOf(id)).toHaveLength(1)
  await answer(admin(`/auth/api/forms/${form}/entries/${entry}`, { method: 'DELETE' }))
  expect(await spamOf(id)).toEqual([])
})

test('the route only has steps that work without a contact', async () => {
  const form = await addForm()
  const { id } = await answer(admin(path, { json: { name: 'Draft', start: { type: 'form' } } }), 201)
  const problems = async (spam: CampaignStep[]) => {
    await save(id, [step('w', 'wait', hour)], { form }, { spam })
    return (await answer(admin(`${path}/${id}`))).problems.map(({ at, problem }: any) => [at, problem])
  }
  expect(await problems([])).toEqual([['spam', 'no-steps']])
  const settings = { method: 'POST', address: text('https://shop.example/spam'), headers: [] }
  expect(
    await problems([step('s', 'system', { ...settings, format: 'json', content: text('{}') })]),
  ).toEqual([])
  const owner = { to: 'owner', text: text('Hi'), language: 'en' }
  expect(
    await problems([
      step('a', 'wait', { for: 'field', field: 'contact:birthdate', days: 0, side: 'after', time: '09:00' }),
      step('b', 'colleague', owner),
    ]),
  ).toEqual(expect.arrayContaining([['a', 'own'], ['b', 'own']]))
  const { revision } = await answer(admin(`${path}/${id}`))
  const content = {
    ...{ format: 1, start: { type: 'form', form }, steps: [] },
    spam: [step('n', 'note', { text: text('x') })],
  }
  await answer(
    admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to: newRevision() } }),
    400,
  )
})
