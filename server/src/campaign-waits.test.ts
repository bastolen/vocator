import type { Email } from '@vocator/emails'
import { sql } from 'kysely'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { CampaignContent, CampaignStep } from './campaign-content.ts'
import type { Content } from './email-content.ts'
import { formAfter, formTexts, type FormBlock } from './form-content.ts'
import { createVisits } from './form-visits.ts'
import type { Failure } from './mail.ts'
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

const site = 'https://school.example/pottery'
const words = (opens: Content['opens']): Content => ({
  ...{ format: 3, subject: [{ type: 'text', text: 'Our courses' }], preview: [], opens },
  blocks: [
    { ...{ id: 'one', type: 'button', text: [{ type: 'text', text: 'Pottery' }], link: site } },
    { ...{ id: 'two', type: 'button', text: [{ type: 'text', text: 'All' }], link: `${site}/all` } },
  ] as Content['blocks'],
})
async function addEmail(opens: Content['opens'] = 'person') {
  const emails = '/auth/api/emails'
  const { id } = await answer(admin(emails, { json: { name: 'Your brochure' } }), 201)
  const { revision } = await answer(admin(`${emails}/${id}`))
  const to = newRevision()
  const json = { name: 'Your brochure', content: words(opens), from: [revision], to }
  await answer(admin(`${emails}/${id}`, { method: 'PUT', json }))
  await answer(admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } }), 201)
  return id as string
}

const step = (id: string, type: string, settings: object = {}, more: object = {}) =>
  ({ id, type, settings, ...more }) as CampaignStep
const hour = { for: 'period', amount: 1, unit: 'hours' }
const paths = (...ids: string[]) => ({ paths: ids.map((id) => ({ id, steps: [] })) })
async function save(id: string, steps: CampaignStep[], form: string) {
  const { revision } = await answer(admin(`${path}/${id}`))
  const to = newRevision()
  const content = { format: 1, start: { type: 'form', form }, steps }
  const json = { content, from: [revision], to }
  return { to, ...(await answer(admin(`${path}/${id}`, { method: 'PUT', json }))) }
}
async function make(steps: CampaignStep[]) {
  const form = await addForm()
  const json = { name: 'Brochure follow-up', start: { type: 'form', form } }
  const { id } = await answer(admin(path, { json }), 201)
  return { id: id as string, form, ...(await save(id, steps, form)) }
}
/** A campaign that is live, with someone in it. */
async function start(steps: CampaignStep[], answers: Record<string, string> = {}) {
  const { id, form, to, problems } = await make(steps)
  expect(problems).toEqual([])
  await answer(admin(`${path}/${id}/live`, { json: { revision: to } }))
  const email = `ada${++people}@example.com`
  await fillIn(form, { email, ...answers })
  return { id, form, email }
}
let people = 0

const run = () =>
  vocator.app.campaigns.run(new AbortController().signal, { log: vi.fn(), error: vi.fn() })
const did = async (campaign: string) =>
  (
    await db
      .selectFrom('campaignRunSteps')
      .innerJoin('campaignRuns', 'campaignRuns.id', 'runId')
      .select(['campaignRunSteps.step', 'path'])
      .where('campaignId', '=', campaign)
      .orderBy('at')
      .execute()
  ).map(({ step, path }) => (path ? `${step}>${path}` : step))
const dueAt = async (campaign: string) =>
  (
    await db
      .selectFrom('campaignRuns')
      .select('dueAt')
      .where('campaignId', '=', campaign)
      .executeTakeFirstOrThrow()
  ).dueAt
/** Everything in this campaign happened so long ago. */
async function letTimePass(campaign: string, time: string) {
  const ago = sql`${time}::interval`
  await sql`update campaign_run_steps set at = at - ${ago}
    where run_id in (select id from campaign_runs where campaign_id = ${campaign})`.execute(db)
  await sql`update campaign_runs set started_at = started_at - ${ago}, due_at = due_at - ${ago}
    where campaign_id = ${campaign}`.execute(db)
}
/** Someone clicks a link in the email that they got last. */
const click = async (link: string, { ago = '1 minute', automatic = false } = {}) => {
  const { id } = await db
    .selectFrom('sentEmails')
    .select('id')
    .orderBy('startedAt', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow()
  await db
    .insertInto('emailClicks')
    .values({ sentId: id, number: 1, link, automatic, at: sql`now() - ${ago}::interval` })
    .execute()
}
const open = () => db.updateTable('sentEmails').set({ openedAt: new Date() }).execute()

const split = {
  step: 'email',
  paths: [
    { id: 'all', did: 'link', link: `${site}/all` },
    { id: 'click', did: 'clicked' },
    { id: 'open', did: 'opened' },
    { id: 'bounce', did: 'bounced' },
  ],
}
const response = () => step('split', 'response', split, paths('all', 'click', 'open', 'bounce', 'else'))

test('a split on an email takes the first path that fits what someone did', async () => {
  const steps = async () => [
    step('email', 'email', { email: await addEmail() }),
    step('wait', 'wait', hour),
    response(),
  ]
  const pathAfter = async (act: () => Promise<unknown>) => {
    const { id } = await start(await steps())
    await run()
    await act()
    await letTimePass(id, '2 hours')
    await run()
    return (await did(id)).at(-1)
  }
  expect(await pathAfter(async () => {})).toBe('split>else')
  expect(await pathAfter(open)).toBe('split>open')
  expect(await pathAfter(() => click(site))).toBe('split>click')
  expect(await pathAfter(() => click(`${site}/all`))).toBe('split>all')
  // A program that checks links is nobody.
  expect(await pathAfter(() => click(site, { automatic: true }))).toBe('split>else')
  // The mail server says that this address does not exist.
  failure = { problem: 'recipient', forNow: false }
  expect(await pathAfter(async () => {})).toBe('split>bounce')
})

test('a click of just now waits until it is clear that it was a person', async () => {
  const { id } = await start([step('email', 'email', { email: await addEmail() }), response()])
  // The email goes out, and someone clicks before the split.
  await run()
  expect(await did(id)).toEqual(['email', 'split>else'])
  const other = await start([
    ...[step('email', 'email', { email: await addEmail() }), step('wait', 'wait', hour)],
    response(),
  ])
  await run()
  await click(site, { ago: '1 second' })
  await letTimePass(other.id, '2 hours')
  await run()
  expect(await did(other.id)).toEqual(['email', 'wait'])
  expect((await dueAt(other.id))!.getTime()).toBeGreaterThan(Date.now())
})

test('says what is missing or does not work', async () => {
  const said = async (steps: CampaignStep[]) => {
    const { problems } = await make(steps)
    return problems.map(({ at, detail, problem }: Record<string, string>) => `${at}: ${detail ?? problem}`)
  }
  const [person, totals] = [await addEmail(), await addEmail('totals')]
  const on = (paths: object[], step?: string) => ({ step, paths })
  const one = (did: object, sent?: string) =>
    step('split', 'response', on([{ id: 'a', ...did }], sent), paths('a', 'else'))
  const email = (id: string) => step('email', 'email', { email: id })
  expect(await said([email(person), one({ did: 'opened' }, 'email')])).toEqual([])
  expect(await said([email(person), one({ did: 'opened' })])).toEqual([
    'split: Choose an email of this campaign.',
  ])
  expect(await said([one({ did: 'opened' }, 'email')])).toEqual([
    'split: The email is not before this step any more. Choose another one.',
  ])
  expect((await said([email(totals), one({ did: 'opened' }, 'email')])).join()).toContain(
    'does not know who opens this email',
  )
  const gone = one({ did: 'link', link: 'https://other.example' }, 'email')
  expect((await said([email(person), gone])).join()).toContain('is not in the email any more')
  expect(await answer(admin(`${path}/followed/${person}`))).toEqual({
    ...{ links: [site, `${site}/all`], clicks: true, opens: 'person' },
  })
})
