import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Env } from './settings.ts'
import { startMailServer } from './testing-mail-server.ts'
import { startProvider } from './testing-provider.ts'
import { createTestDatabase, startVocator, testSecret, type Send } from './testing.ts'

const { db, drop } = await createTestDatabase()
afterAll(drop)

let vocator: Awaited<ReturnType<typeof startVocator>>
let admin: Send
const log = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]

beforeAll(async () => {
  for (const spy of log) spy.mockImplementation(() => {})
  vocator = await startVocator({ db })
})
afterAll(() => vocator.stop())

beforeEach(async () => {
  await db.deleteFrom('settings').where('name', 'like', 'mail.%').execute()
  await db.deleteFrom('activity').execute()
  await db.deleteFrom('emailLimits' as never).execute()
  await signIn()
})

/** Signing in at another copy, as `restart` does, ends the session at this one. */
const signIn = async () => (admin = await vocator.logInAsAdmin())

const confirm = async (send: Send) =>
  expect(
    (await send('/auth/api/session/confirm', { json: { password: 'correct horse battery' } })).ok,
  ).toBe(true)

const login = { user: 'noor@example.com', password: 'p@ss ?#/%25 é' }
const sender = { name: 'Atelier Noord', address: 'studio@example.com' }
const fields = (port: number, change = {}) => ({
  ...{ host: '127.0.0.1', port, security: 'starttls', ...login },
  ...change,
})

const ask = async (send: Send, path: string, json: unknown, method = 'POST') => {
  const response = await send(`/auth/api${path}`, { method, json })
  return { status: response.status, ...(await response.json()) }
}
/** `server` is what the page shows of the mail server. */
async function read(send = admin) {
  const all = await (await send('/auth/api/mail')).json()
  const saved = (id: string) => all.services?.find((one: { id: string }) => one.id === id)?.saved
  return { ...all, server: saved('smtp'), ses: saved('ses'), mailjet: saved('mailjet') }
}
/** Saves as the screen does, which sends a test email first. */
const saveIt = async (typed: unknown, change = {}, send = admin) => {
  const { version = 0 } = await read(send)
  return ask(send, '/mail', { service: 'smtp', typed, sender, version, ...change }, 'PUT')
}
async function setUp(typed: unknown, change = {}) {
  expect(await saveIt(typed, change)).toEqual({ status: 200, to: 'admin@example.com' })
}
const canEmail = async (one = vocator) =>
  (await (await one.browser()('/auth/api/session')).json()).canEmail

test('saving sends a test email with these settings, and then they count at once', async () => {
  const server = await startMailServer({ login })
  expect(await read()).toMatchObject({ version: 0, inEnv: false, broken: false })
  expect(await canEmail()).toBe(false)

  await setUp(fields(server.port))
  expect(server.got).toContain('RCPT TO:<admin@example.com>')
  expect(server.got.join('\n')).toContain('From: Atelier Noord <studio@example.com>')
  expect(await canEmail()).toBe(true)
  const now = await read()
  expect(now).toMatchObject({
    server: { host: '127.0.0.1', port: server.port, user: login.user, hasPassword: true },
    sender,
    version: 1,
  })
  // The password is nowhere: not in an answer, the log, the activity log or the database.
  const rows = await db.selectFrom('settings').selectAll().execute()
  const entries = await db.selectFrom('activity').selectAll().execute()
  const changed = entries.filter(({ kind }) => kind === 'mail.changed')
  expect(changed).toMatchObject([{ userName: 'Admin', details: {} }])
  const everything = JSON.stringify([now, rows, entries, log.map(({ mock }) => mock.calls)])
  for (const text of [login.password, encodeURIComponent(login.password)]) {
    expect(everything).not.toContain(text)
  }

  server.got.length = 0
  const { roleId } = (await (await admin('/auth/api/session')).json()).user
  const invited = await ask(admin, '/users', { email: 'lotte@example.com', roleId })
  expect(invited.emailed).toBe(true)
  expect(server.got).toContain('RCPT TO:<lotte@example.com>')
})

test('saving without a change sends nothing, in any way of typing it', async () => {
  const server = await startMailServer({ login })
  await setUp(fields(server.port))
  const before = await read()
  server.got.length = 0
  const [user, password] = [login.user, login.password].map(encodeURIComponent)
  const url = `smtp://${user}:${password}@127.0.0.1:${server.port}`
  for (const same of [fields(server.port), fields(server.port, { password: '' }), { url }]) {
    expect(await saveIt(same)).toEqual({ status: 200 })
  }
  expect(server.got).toEqual([])
  expect(await read()).toEqual(before)
  const name = { sender: { ...sender, name: 'Other' } }
  expect(await saveIt(fields(server.port, { password: '' }), name)).toMatchObject({
    to: 'admin@example.com',
  })
  expect(server.got).toContain('RCPT TO:<admin@example.com>')
})

test('an SMTP URL does the same as separate fields', async () => {
  const { port } = await startMailServer({ login })
  const [user, password] = [login.user, login.password].map(encodeURIComponent)
  await setUp({ url: `smtp://${user}:${password}@127.0.0.1:${port}` })
  const { server } = await read()
  expect(server).toMatchObject({ port, user: login.user, security: 'starttls', local: true })
  for (const url of ['http://example.com', 'smtp://example.com?a=b', 'secret text']) {
    const refused = await saveIt({ url })
    expect(refused).toMatchObject({ status: 400, code: 'smtp-url' })
    expect(JSON.stringify(refused)).not.toContain(url)
  }
})

test('without a test email nothing is saved, and the old settings stay in use', async () => {
  const server = await startMailServer({ login })
  const wrong = fields(server.port, { password: 'wrong' })
  expect(await saveIt(wrong)).toMatchObject({ status: 400, code: 'mail-login' })
  expect(await read()).toMatchObject({ version: 0 })
  expect(await canEmail()).toBe(false)

  await setUp(fields(server.port))
  const before = await read()
  const refusing = await startMailServer({ login, answers: { '.': '550 no' } })
  const other = { sender: { name: 'Other', address: 'other@example.com' } }
  expect(await saveIt(fields(refusing.port), other)).toMatchObject({ code: 'mail-refused' })
  expect(await read()).toEqual(before)
  // Also the password is still the old one.
  await setUp(fields(server.port, { password: '' }), other)
  const changes = await db
    .selectFrom('activity')
    .where('kind', '=', 'mail.changed')
    .selectAll()
    .execute()
  expect(changes).toHaveLength(2)
})

test('an empty password keeps the saved one, but only for the same server and user', async () => {
  const server = await startMailServer({ login })
  const other = await startMailServer({ login })
  await setUp(fields(server.port))
  const without = (change = {}) => fields(server.port, { password: '', ...change })
  await setUp(without(), { sender: { ...sender, name: 'Other' } })
  for (const change of [
    { port: other.port },
    { host: 'localhost' },
    { security: 'tls' },
    { user: 'someone' },
  ]) {
    expect(await saveIt(without(change))).toMatchObject({ status: 400, code: 'password-needed' })
  }
  expect(other.got).toEqual([])
  // Without a user there is no login, and the saved password goes.
  const open = await startMailServer()
  await setUp({ ...fields(open.port), user: '', password: '' })
  expect((await read()).server).toMatchObject({ user: '', hasPassword: false })
  expect(open.got.join()).not.toContain('AUTH')
})

test('a mistake says what to do, and not what the server said', async () => {
  const secret = 'the secret answer of the server'
  const { port } = await startMailServer({ login })
  const refusing = (command: string) =>
    startMailServer({ login, answers: { [command]: `550 ${secret}` } })
  const closed = await startMailServer()
  const cases: [string, object][] = [
    ['mail-login', fields(port, { password: 'wrong' })],
    ['mail-address', fields((await refusing('RCPT')).port)],
    ['mail-address', fields((await refusing('MAIL')).port)],
    ['mail-refused', fields((await refusing('.')).port)],
    ['mail-tls', fields(port, { security: 'tls' })],
    // Reaches this computer too, but it does not count as a mail server on it.
    ['mail-tls', fields(closed.port, { host: '0.0.0.0' })],
    ['mail-unreachable', fields(1)],
    ['mail-unreachable', fields(port, { host: 'nothing.invalid' })],
    ['mail-timeout', fields((await startMailServer({ silent: true })).port)],
    ['smtp-host', fields(port, { host: 'http://example.com' })],
    ['smtp-host', fields(port, { host: 'someone@example.com' })],
  ]
  for (const [code, typed] of cases) {
    const answer = await saveIt(typed)
    expect(answer, JSON.stringify(typed)).toMatchObject({ status: 400, code })
    expect(JSON.stringify(answer)).not.toContain(secret)
  }
  expect(await saveIt(fields(port), { sender: { name: '', address: 'x' } })).toMatchObject({
    code: 'bad-sender',
  })
  expect(JSON.stringify(log.map(({ mock }) => mock.calls))).not.toContain(secret)
})

test('there is a limit on test emails', async () => {
  const { port } = await startMailServer({ login })
  for (let count = 0; count < 20; count++) await saveIt(fields(port, { password: 'wrong' }))
  expect(await saveIt(fields(port))).toMatchObject({ status: 429, code: 'too-many-tests' })
})

test('only who may do it, after giving their password', async () => {
  const { port } = await startMailServer({ login })
  await setUp(fields(port))
  const without = await vocator.logInWithRole({ 'users.edit': 'all' })
  const viewer = await vocator.logInWithRole({ 'mail.view': 'all' })
  const editor = await vocator.logInWithRole({ 'mail.view': 'all', 'mail.edit': 'all' })
  expect((await without('/auth/api/mail')).status).toBe(403)
  expect((await read(viewer)).server.host).toBe('127.0.0.1')
  for (const send of [without, viewer]) {
    expect(await saveIt(fields(port), {}, send)).toMatchObject({ code: 'not-allowed' })
  }
  await db
    .updateTable('userSessions')
    .set({ confirmedAt: new Date(0) })
    .execute()
  expect(await saveIt(fields(port), {}, editor)).toMatchObject({ code: 'confirm-password' })
})

test('two administrators cannot overwrite each other', async () => {
  let accept = () => {}
  const hold = new Promise<void>((resolve) => (accept = resolve))
  const { port, got } = await startMailServer({ login, hold })
  const save = (name: string) =>
    saveIt(fields(port), { version: 0, sender: { name, address: 'studio@example.com' } })
  const both = [save('One'), save('Two')]
  // Both are now past the first look at the version.
  await vi.waitFor(() => expect(got.filter((line) => line === '.')).toHaveLength(2))
  accept()
  const answers = await Promise.all(both)
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
  const winner = answers[0]!.status === 200 ? 'One' : 'Two'
  expect(await read()).toMatchObject({ version: 1, sender: { name: winner } })

  // Someone who is late does not even get an email.
  got.length = 0
  expect(await save('Three')).toMatchObject({ status: 409, code: 'changed-meanwhile' })
  expect(got).toEqual([])
})

/** Starts again on the same database, as after a change of .env. */
async function restart(env: Env, secret = testSecret) {
  const next = await startVocator({ db, env, secret })
  const send = await next.logInAsAdmin()
  await confirm(send)
  return { next, send }
}

test('.env wins from what was saved, and that counts again without it', async () => {
  const [saved, inEnv] = [await startMailServer({ login }), await startMailServer()]
  await setUp(fields(saved.port))
  const SMTP_URL = `smtp://127.0.0.1:${inEnv.port}`

  const { next, send } = await restart({ SMTP_URL, MAIL_FROM: 'Env <env@example.com>' })
  expect(await read(send)).toMatchObject({
    inEnv: true,
    server: { port: inEnv.port, hasPassword: false },
    sender: { name: 'Env', address: 'env@example.com' },
  })
  expect(await saveIt(fields(saved.port), {}, send)).toMatchObject({ code: 'set-in-env' })
  saved.got.length = 0
  await next.browser()('/auth/api/auth/request-password-reset', {
    json: { email: 'admin@example.com' },
  })
  await vi.waitFor(() => expect(inEnv.got).toContain('MAIL FROM:<env@example.com>'))
  expect(saved.got).toEqual([])
  next.stop()

  const back = await restart({ SMTP_URL: '', MAIL_FROM: '' })
  expect(await read(back.send)).toMatchObject({
    inEnv: false,
    server: { port: saved.port },
    sender,
  })
  back.next.stop()
  await expect(startVocator({ db, env: { SMTP_URL: 'mail.example.com' } })).rejects.toThrow(
    'SMTP_URL',
  )
})

test('a sender in .env goes with the mail server that was saved', async () => {
  const server = await startMailServer({ login })
  const { next, send } = await restart({ MAIL_FROM: 'env@example.com' })
  const typed = fields(server.port)
  expect(await saveIt(typed, { sender: undefined }, send)).toMatchObject({ status: 200 })
  expect(server.got).toContain('MAIL FROM:<env@example.com>')
  expect(await read(send)).toMatchObject({ senderInEnv: true, inEnv: false })
  next.stop()
  // Without it in .env, there still is a sender.
  await signIn()
  expect((await read()).sender.address).toBe('env@example.com')
  expect(await canEmail()).toBe(true)
})

test('after a new SECRET email keeps working, and without the old one the page says so', async () => {
  const server = await startMailServer({ login })
  await setUp(fields(server.port))
  const [second, third] = ['b'.repeat(32), 'c'.repeat(32)]
  const first = await restart({}, `2:${second},1:${testSecret}`)
  first.next.stop()
  const next = await restart({}, `2:${second}`)
  const again = await saveIt(fields(server.port, { password: '' }), {}, next.send)
  expect(again).toMatchObject({ status: 200 })
  next.next.stop()

  const lost = await restart({}, `3:${third}`)
  expect(await read(lost.send)).toMatchObject({ broken: true })
  expect(await canEmail(lost.next)).toBe(false)
  expect(await saveIt(fields(server.port), {}, lost.send)).toMatchObject({ status: 200 })
  expect(await read(lost.send)).toMatchObject({ broken: false, server: { hasPassword: true } })
  lost.next.stop()
})

const keys = {
  region: 'eu-central-1',
  keyId: 'AKIDEXAMPLE000000',
  secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
}
const ses = { service: 'ses' }

test('Amazon SES counts once it sent the test email, and its secret stays on the server', async () => {
  const amazon = await startProvider()
  expect(await saveIt(keys, ses)).toEqual({ status: 200, to: 'admin@example.com' })
  expect(await canEmail()).toBe(true)
  const now = await read()
  const { secret, ...open } = keys
  expect(now).toMatchObject({ service: 'ses', ses: open, broken: false, gone: false })
  const rows = await db.selectFrom('settings').selectAll().execute()
  const entries = await db.selectFrom('activity').selectAll().execute()
  const calls = log.map(({ mock }) => mock.calls)
  expect(JSON.stringify([now, rows, entries, calls])).not.toContain(secret)

  // Without a change there is no email, also when someone types the same secret again.
  amazon.got.length = 0
  for (const same of [{ ...open, secret: '' }, keys]) {
    expect(await saveIt(same, ses)).toEqual({ status: 200 })
  }
  expect(amazon.got).toEqual([])
  expect(await read()).toEqual(now)

  // Empty keeps it, but only with the same key in the same region.
  const other = { ...ses, sender: { ...sender, name: 'Other' } }
  await setUp({ ...open, secret: '' }, other)
  expect(amazon.got).toHaveLength(1)
  amazon.got.length = 0
  for (const change of [{ region: 'us-east-1' }, { keyId: 'AKIDEXAMPLE000001' }]) {
    const answer = await saveIt({ ...open, ...change, secret: '' }, ses)
    expect(answer).toMatchObject({ status: 400, code: 'secret-needed:secret' })
  }
  // Nobody can send the key to another address.
  for (const region of ['evil.example.com/', 'eu-central-1.evil.com#', 'x@evil-1', '']) {
    const answer = await saveIt({ ...keys, region }, ses)
    expect(answer).toMatchObject({ status: 400, code: 'check-setting:region' })
  }
  expect(amazon.got).toEqual([])
})

test('another service keeps the settings of the first one', async () => {
  const server = await startMailServer({ login })
  const amazon = await startProvider()
  await setUp(fields(server.port))
  await saveIt(keys, ses)
  expect(await read()).toMatchObject({
    service: 'ses',
    server: { port: server.port, hasPassword: true },
  })
  // When this does not work, the one that did stays.
  expect(await saveIt(fields(1, { password: 'wrong' }))).toMatchObject({ code: 'mail-unreachable' })
  expect(await read()).toMatchObject({ service: 'ses', server: { port: server.port } })

  amazon.got.length = 0
  server.got.length = 0
  // Going back is a change, so there is a test email again.
  await setUp(fields(server.port, { password: '' }))
  expect(server.got).toContain('RCPT TO:<admin@example.com>')
  expect(await read()).toMatchObject({ service: 'smtp', ses: { keyId: keys.keyId } })
  expect(amazon.got).toEqual([])
  await setUp({ ...keys, secret: '' }, ses)
  expect(amazon.got).toHaveLength(1)
})

test('Mailjet goes next to Amazon SES, and each keeps its own key', async () => {
  const amazon = await startProvider()
  expect(await saveIt(keys, ses)).toMatchObject({ status: 200 })
  amazon.stop()
  const provider = await startProvider({ body: { Messages: [{ Status: 'success' }] } })
  const own = { key: 'a1'.repeat(16), secret: 'b2'.repeat(16) }
  const service = { service: 'mailjet' }
  expect(await saveIt(own, service)).toEqual({ status: 200, to: 'admin@example.com' })
  const now = await read()
  expect(now).toMatchObject({ service: 'mailjet', mailjet: { key: own.key } })
  expect(now.ses.keyId).toBe(keys.keyId)
  const rows = await db.selectFrom('settings').selectAll().execute()
  expect(JSON.stringify([now, rows, log.map(({ mock }) => mock.calls)])).not.toContain(own.secret)

  // Without a change it sends nothing.
  for (const same of [{ ...own, secret: '' }, own]) {
    expect(await saveIt(same, service)).toEqual({ status: 200 })
  }
  expect(provider.got).toHaveLength(1)
  await setUp({ ...own, secret: '' }, { ...service, sender: { ...sender, name: 'Other' } })
  const other = await saveIt({ key: 'c3'.repeat(16), secret: '' }, service)
  expect(other).toMatchObject({ code: 'secret-needed:secret' })
  expect(provider.got).toHaveLength(2)
})

test('Amazon SES in .env wins from a mail server that was saved', async () => {
  const [server, amazon] = [await startMailServer({ login }), await startProvider()]
  await setUp(fields(server.port))
  const inEnv = {
    SES_REGION: keys.region,
    SES_ACCESS_KEY_ID: keys.keyId,
    SES_SECRET_ACCESS_KEY: keys.secret,
    MAIL_FROM: 'env@example.com',
  }
  const { next, send } = await restart(inEnv)
  const seen = await read(send)
  expect(seen).toMatchObject({ inEnv: true, service: 'ses', ses: { keyId: keys.keyId } })
  // What is saved does not count now, so the page does not show it either.
  expect(seen.server).toBeUndefined()
  expect(JSON.stringify(seen)).not.toContain(keys.secret)
  for (const [typed, change] of [
    [fields(server.port), {}],
    [keys, ses],
  ] as const) {
    expect(await saveIt(typed, change, send)).toMatchObject({ code: 'set-in-env' })
  }
  server.got.length = 0
  await next.browser()('/auth/api/auth/request-password-reset', {
    json: { email: 'admin@example.com' },
  })
  await vi.waitFor(() => expect(amazon.got).toHaveLength(1))
  expect(amazon.got[0]!.body.FromEmailAddress).toBe('env@example.com')
  expect(server.got).toEqual([])
  next.stop()
  await signIn()
  expect(await read()).toMatchObject({ service: 'smtp', server: { port: server.port } })
})

test('the sending speed is a setting of its own, and .env wins', async () => {
  expect((await read()).pace).toEqual({ perSecond: 10, version: 0, inEnv: false })
  const save = (perSecond: string, version = 0, send = admin) =>
    ask(send, '/mail/pace', { perSecond, version }, 'PUT')
  for (const wrong of ['0', '1001', '2.5', '-1', 'fast', '']) {
    expect(await save(wrong)).toMatchObject({ status: 400, code: 'bad-pace' })
  }
  expect((await save('25')).status).toBe(200)
  const { pace } = await read()
  expect(pace).toMatchObject({ perSecond: 25, inEnv: false })
  expect(await save('30')).toMatchObject({ status: 409, code: 'changed-meanwhile' })
  const changes = db.selectFrom('activity').select('details').where('kind', '=', 'mail.pace')
  expect(await changes.execute()).toEqual([{ details: { from: '10', to: '25' } }])

  const { next, send } = await restart({ MAIL_PER_SECOND: '3' })
  expect((await read(send)).pace).toMatchObject({ perSecond: 3, inEnv: true })
  expect(await save('30', pace.version, send)).toMatchObject({ code: 'set-in-env' })
  next.stop()
})
