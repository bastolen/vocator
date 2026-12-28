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

test('fields get a value, a copy, a sum, or the day itself', async () => {
  for (const [name, type] of [
    ...[
      ['level', 'text'],
      ['visits', 'number'],
      ['lesson', 'date'],
    ],
    ...[
      ['asked', 'date-time'],
      ['old', 'text'],
    ],
  ]) {
    await addField({ name, title: name, type })
  }
  const { id, form } = await start([
    step('a', 'fields', {
      changes: [
        set('first_name', 'Zoë'),
        set('level', 'beginner'),
        { field: 'visits', how: 'add', amount: 2 },
        { field: 'visits', how: 'add', amount: -0.5 },
        { field: 'lesson', how: 'copy', from: 'entry:start' },
        { field: 'asked', how: 'now', days: 7 },
        { field: 'old', how: 'empty' },
      ],
    }),
  ])
  const email = newPerson()
  const contact = await addPerson({ email, fields: { visits: 3, old: 'x' } })
  await fillIn(form, { email, start: '2027-03-01' })
  await run()
  expect(await runs(id)).toMatchObject([{ reason: 'end' }])
  const { firstName, fields } = await person(contact)
  expect(firstName).toBe('Zoë')
  expect(fields).toMatchObject({ level: 'beginner', visits: 4.5, lesson: '2027-03-01' })
  expect(fields.old).toBeUndefined()
  expect(Date.parse(fields.asked) - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60_000)
  const changed = (await eventsOf(contact)).find(
    ({ kind }: { kind: string }) => kind === 'contact.changed',
  )
  expect(changed.details).toMatchObject({ campaign: { id, name: 'Brochure follow-up' } })
})

test('a text can have merge tags, also of what the step just changed', async () => {
  await addField({ name: 'summary', title: 'Summary', type: 'text' })
  await addField({ name: 'secret', title: 'Secret', type: 'text', sensitive: true })
  await addField({ name: 'kept', title: 'Kept', type: 'text' })
  const tag = (field: string, fallback = '') => ({ type: 'field', field, fallback })
  const write = (field: string, ...text: object[]) => ({ field, how: 'text', text })
  const { id } = await start([
    step('a', 'fields', {
      changes: [
        set('first_name', 'Zoë'),
        write(
          'summary',
          tag('contact:first_name'),
          ...text(' from '),
          tag('contact:nowhere', 'far'),
        ),
        write('secret', ...text('Was '), tag('contact:secret')),
        write('kept', tag('contact:phone')),
      ],
    }),
  ])
  const contact = await addPerson({ firstName: 'Ada', fields: { secret: 'x', kept: 'same' } })
  await addByHand(id, contact)
  await run()
  expect((await person(contact)).fields).toMatchObject({
    ...{ summary: 'Zoë from far', secret: 'Was x', kept: 'same' },
  })
  const open = { changes: [write('summary', tag('contact:secret'))] }
  const number = { changes: [write('visits', ...text('3'))] }
  expect(await problemsOf([step('a', 'fields', open), step('b', 'fields', number)])).toEqual([
    ['a', expect.stringContaining('sensitive')],
    ['b', expect.stringContaining('Choose again')],
  ])
})

test('a merge tag of a field that became sensitive changes nothing', async () => {
  await addField({ name: 'shown', title: 'Shown', type: 'text' })
  const { id: later } = await addField({ name: 'later', title: 'Later', type: 'text' })
  const words = [{ type: 'field', field: 'contact:later', fallback: '' }]
  const { id } = await start([
    step('a', 'fields', { changes: [{ field: 'shown', how: 'text', text: words }] }),
  ])
  await db.updateTable('contactFields').set({ sensitive: true }).where('id', '=', later).execute()
  const contact = await addPerson({ fields: { later: 'Asthma', shown: 'before' } })
  await addByHand(id, contact)
  await run()
  expect((await person(contact)).fields.shown).toBe('before')
})

test('a value that does not fit stops the run, and changes nothing', async () => {
  await addField({ name: 'size', title: 'Size', type: 'number', most: 10 })
  const { id } = await start([
    step('a', 'fields', { changes: [set('last_name', 'Lovelace'), set('size', 11)] }),
  ])
  const contact = await addPerson()
  await addByHand(id, contact)
  await run()
  expect(await runs(id)).toMatchObject([{ step: 'a', failed: true, reason: null }])
  expect(await person(contact)).toMatchObject({ lastName: null })
})

test('a sensitive value does not go to a field that everyone sees, or in a note', async () => {
  await addField({ name: 'health', title: 'Health', type: 'text', sensitive: true })
  await addField({ name: 'open', title: 'Open', type: 'text' })
  const copy = { changes: [{ field: 'open', how: 'copy', from: 'contact:health' }] }
  expect(await problemsOf([step('a', 'fields', copy)])).toEqual([
    ['a', expect.stringContaining('sensitive')],
  ])
  const note = [
    ...text('Health: '),
    { type: 'field', field: 'contact:health', fallback: 'unknown' },
  ]
  const { id } = await start([step('a', 'note', { text: note })])
  const contact = await addPerson({ fields: { health: 'Asthma' } })
  await addByHand(id, contact)
  await run()
  const written = (await eventsOf(contact)).find(({ kind }: { kind: string }) => kind === 'note')
  expect(written.note).not.toContain('Asthma')
  expect(written).toMatchObject({ details: { campaign: { id } }, mayEdit: false })
})

test('tags, the subscription and a segment change, with the campaign as the reason', async () => {
  const { id: segment } = await answer(
    admin('/auth/api/segments', { json: { name: 'Pupils', rules: { match: 'all', rules: [] } } }),
    201,
  )
  await db.deleteFrom('segmentMembers').where('segmentId', '=', segment).execute()
  const { id } = await start([
    step('a', 'tags', { add: ['Pupil'], remove: ['Lead'] }),
    step('b', 'subscription', { way: 'unsubscribed' }),
    step('c', 'segment', { way: 'out', segment }),
  ])
  const contact = await addPerson({ addTags: ['Lead'] })
  await addByHand(id, contact)
  await run()
  expect(await runs(id)).toMatchObject([{ reason: 'end', problem: null }])
  expect(await person(contact)).toMatchObject({ tags: ['Pupil'] })
  expect((await stored(contact)).unsubscribedAt).not.toBeNull()
  const choice = await db
    .selectFrom('segmentChoices')
    .select(['included', 'chosenBy'])
    .where('contactId', '=', contact)
    .execute()
  expect(choice).toEqual([{ included: false, chosenBy: null }])
  const reasons = (await eventsOf(contact)).filter(
    ({ kind, details }: any) => details.campaign && kind !== 'campaign.started',
  )
  expect(reasons.length).toBeGreaterThanOrEqual(2)
})

test('colleagues get contacts in turn, and whoever left misses a turn', async () => {
  const add = async (name: string, active = true) => {
    const { roleId } = await db.selectFrom('users').select('roleId').executeTakeFirstOrThrow()
    const { id } = await db
      .insertInto('users')
      .values({ name, email: `${name}@example.com`, roleId, active } as never)
      .returning('id')
      .executeTakeFirstOrThrow()
    return id
  }
  const [one, two, three] = [await add('one'), await add('two'), await add('three')]
  const { id } = await start([step('a', 'owner', { way: 'turn', users: [one, two, three] })])
  await db.updateTable('users').set({ active: false }).where('id', '=', two).execute()
  const owners = []
  for (let turn = 0; turn < 3; turn++) {
    const contact = await addPerson()
    await addByHand(id, contact)
    await run()
    owners.push((await stored(contact)).ownerId)
  }
  expect(owners).toEqual([one, three, one])
})
