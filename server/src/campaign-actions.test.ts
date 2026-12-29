import type { Email } from '@vocator/emails'
import { sql } from 'kysely'
import type { Permissions } from '@vocator/plugin-kit/server'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { runBackground } from './background-commands.ts'
import { deleteInRun } from './campaign-changes.ts'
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

test('a colleague gets a message, and an owner that is not there is skipped', async () => {
  const { id: user } = await db
    .selectFrom('users')
    .select('id')
    .orderBy('createdAt')
    .executeTakeFirstOrThrow()
  const settings = { language: 'en', text: text('Please call.') }
  const { id } = await start([
    step('a', 'colleague', { ...settings, to: 'user', user }),
    step('b', 'colleague', { ...settings, to: 'owner' }),
    step('c', 'colleague', { ...settings, to: 'address', address: 'desk@example.com' }),
  ])
  const contact = await addPerson({ firstName: 'Ada' })
  await addByHand(id, contact)
  await run()
  expect(await runs(id)).toMatchObject([{ reason: 'end' }])
  expect(mails.map(({ subject }) => subject)).toEqual(
    Array(2).fill('Ada in the campaign Brochure follow-up'),
  )
  expect(mails[0]!.text).toContain('Please call.')
  expect(mails[0]!.text).toContain(`/auth/contacts/${contact}`)
  expect(mails[1]!.to).toBe('desk@example.com')
  expect(mails[1]!.text).not.toContain('/auth/')
  const { run: shown } = (await eventsOf(contact)).find((event: any) => event.run)
  expect(shown.steps.map(({ told }: { told: string }) => told)).toEqual([
    'sent',
    'no-owner',
    'sent',
  ])
})

test('a campaign starts another one, which gets the answers of the same form', async () => {
  const form = await addForm()
  const wait = step('wait', 'wait', hour)
  const same = await start([wait], { form })
  const once = await start([wait], { once: true })
  await db.deleteFrom('campaignRuns').execute()
  const starts = [same, once, once].map(({ id }, index) =>
    step(`s${index}`, 'start', { other: true, campaign: id }),
  )
  const { id } = await start(starts, { form: await addForm() })
  const contact = await addPerson()
  await addByHand(id, contact)
  await run()
  expect(await runs(same.id)).toMatchObject([{ step: 'wait' }])
  expect(await runs(once.id)).toHaveLength(1)
  const { run: shown } = (await eventsOf(contact)).find((event: any) => event.run?.campaign === id)
  expect(shown.steps.map(({ started }: any) => started)).toEqual(['started', 'started', 'busy'])
  const begun = (await eventsOf(contact)).find((event: any) => event.run?.campaign === same.id)
  expect(begun.details.by).toEqual({ id, name: 'Brochure follow-up' })
})

test('a campaign that starts itself stops after ten times in a day', async () => {
  const { id, form } = await start([step('a', 'start', {})], { single: true })
  await fillIn(form, { email: newPerson(), course: 'pottery' })
  await run()
  const all = await runs(id)
  expect(all).toHaveLength(11)
  expect(all.filter(({ reason }) => reason === 'leave')).toHaveLength(10)
  const contexts = await db.selectFrom('campaignRuns').select('context').execute()
  for (const { context } of contexts) expect(context.entry?.answers.course).toBe('pottery')
  const ends = await db.selectFrom('campaignRunSteps').select('details').orderBy('at').execute()
  expect(ends.at(-1)!.details).toEqual({ started: 'circle' })
})

test('leaving another campaign ends all runs there, and this one goes on', async () => {
  const other = await start([step('wait', 'wait', hour)])
  const { id } = await start([
    step('a', 'leave', { other: true, campaign: other.id }),
    step('b', 'tags', { add: ['After'], remove: [] }),
  ])
  const [contact, someone] = [await addPerson(), await addPerson()]
  for (const who of [contact, contact, someone]) await addByHand(other.id, who)
  await addByHand(id, contact)
  await run()
  expect(await runs(id)).toMatchObject([{ reason: 'end' }])
  expect((await person(contact)).tags).toEqual(['After'])
  const left = await runs(other.id)
  expect(left.map(({ contactId, reason }) => [contactId, reason])).toEqual([
    ...[
      [contact, 'leave'],
      [contact, 'leave'],
      [someone, null],
    ],
  ])
})

test('says what is missing in the new steps', async () => {
  const gone = crypto.randomUUID()
  const found = await problemsOf([
    step('a', 'fields', { changes: [] }),
    step('b', 'tags', { add: [], remove: [] }),
    step('c', 'owner', { way: 'one', users: [gone] }),
    step('d', 'segment', { way: 'in', segment: gone }),
    step('e', 'subscription', { way: 'subscribed' }),
    step('f', 'note', { text: [] }),
    step('g', 'colleague', { to: 'address', address: 'no', text: text('Hi'), language: 'en' }),
    step('h', 'start', { other: true, campaign: gone }),
    step('i', 'leave', { other: true }),
  ])
  expect(found.map(([at]: string[]) => at)).toEqual([...'abcdefghi'])
})

test('only someone who may change all contacts puts such a step live', async () => {
  const permissions: Permissions = {
    ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all', 'campaigns.run': 'all' },
    ...{ 'contacts.view': 'all', 'contacts.edit': 'own' },
  }
  const editor = await vocator.logInWithRole(permissions)
  const { id, form } = await start([step('a', 'wait', hour)])
  const tags = step('b', 'tags', { add: ['New'], remove: [] })
  const revision = await save(id, [tags], { form })
  expect((await goLive(id, revision, {}, editor)).status).toBe(403)
  await answer(goLive(id, revision))
  // What was live already is not in the way of another change.
  const next = await save(id, [tags, step('c', 'wait', hour)], { form })
  await answer(goLive(id, next, {}, editor))
  const mail = { to: 'address', address: 'a@example.com', text: text('Hi'), language: 'en' }
  const last = await save(id, [step('d', 'colleague', mail)], { form })
  expect((await goLive(id, last, {}, editor)).status).toBe(403)
})

test('a campaign that puts someone back in its own segment stops too', async () => {
  const rules = { match: 'all', rules: [{ on: 'contact:first_name', is: 'is', value: 'Nobody' }] }
  const { id: segment } = await answer(
    admin('/auth/api/segments', { json: { name: 'Round', rules } }),
    201,
  )
  const json = { name: 'Round and round', start: { type: 'segment', segment } }
  const { id } = await answer(admin(path, { json }), 201)
  const steps = [
    step('a', 'segment', { way: 'out', segment }),
    step('b', 'segment', { way: 'in', segment }),
  ]
  await answer(goLive(id, await save(id, steps, { type: 'segment', segment })))
  // Not by hand in the segment, because the steps leave such a choice alone.
  await addByHand(id, await addPerson())
  for (let time = 0; time < 13; time++) await run()
  expect(await runs(id)).toHaveLength(10)
})

test('a step deletes the contact with every run, and the results keep the numbers', async () => {
  const other = await start([step('wait', 'wait', hour)])
  const { id, form } = await start(
    [step('tag', 'tags', { add: ['Old'], remove: [] }), step('gone', 'delete')],
    { form: other.form },
  )
  const [email, stays] = [newPerson(), await addPerson()]
  await fillIn(form, { email })
  const contactOf = () =>
    db.selectFrom('contacts').select('id').where('email', '=', email).executeTakeFirst()
  expect(await contactOf()).toBeDefined()
  expect(await run()).toBe(true)
  expect(await contactOf()).toBeUndefined()
  expect(await runs(id)).toEqual([])
  expect(await runs(other.id)).toEqual([])
  expect(await db.selectFrom('contacts').select('id').where('id', '=', stays).execute()).toHaveLength(1)

  const found = await answer(admin(`${path}/${id}/results`))
  expect(found).toMatchObject({ runs: 1, people: 1, runsNow: 0 })
  expect(found.steps).toMatchObject({ tag: { done: 1, waiting: 0 }, gone: { done: 1, waiting: 0 } })
  const entry = await db
    .selectFrom('activity')
    .select(['userName', 'subjectName', 'details'])
    .where('kind', '=', 'contact.deleted')
    .orderBy('at', 'desc')
    .executeTakeFirstOrThrow()
  expect(entry).toMatchObject({ userName: null, subjectName: null })
  expect(entry.details).toMatchObject({ contacts: 1, campaign: expect.any(String) })
  // It says nothing about who it was.
  expect(JSON.stringify(entry)).not.toContain(email)
})

test('nobody is deleted when the run ended just before it', async () => {
  const { id, form } = await start([step('gone', 'delete')])
  const email = newPerson()
  await fillIn(form, { email })
  const [first] = await runs(id)
  const { id: one, contactId } = first as { id: string; contactId: string }
  await answer(admin(`${path}/${id}/stop`, { json: { endRuns: true } }))
  const about = { run: one, step: 'gone', campaign: { id, name: 'A' } }
  await expect(
    db.transaction().execute((transaction) => deleteInRun(transaction, contactId, about)),
  ).rejects.toThrow()
  expect(
    await db.selectFrom('contacts').select('id').where('id', '=', contactId).execute(),
  ).toHaveLength(1)
})

test('deleting ends a path, and only needs the permission to run campaigns', async () => {
  const editor = await vocator.logInWithRole({
    ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all', 'campaigns.run': 'all' },
  })
  const { id, form } = await start([step('a', 'wait', hour)])
  const wrong = [step('b', 'delete'), step('c', 'wait', hour)]
  await save(id, wrong, { form })
  const { problems } = await answer(admin(`${path}/${id}`))
  expect(problems).toMatchObject([{ at: 'c', problem: 'after-leave' }])
  const revision = await save(id, [step('b', 'delete')], { form })
  await answer(goLive(id, revision, {}, editor))
})
