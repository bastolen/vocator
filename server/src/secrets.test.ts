import { base32 } from '@better-auth/utils/base32'
import { createOTP } from '@better-auth/utils/otp'
import { afterAll, expect, test, vi } from 'vitest'
import { readSecrets } from './secrets.ts'
import { createTestDatabase, password, startVocator, testSecret, type Send } from './testing.ts'

const { db, drop } = await createTestDatabase()
afterAll(drop)

const [second, third] = ['b'.repeat(32), 'c'.repeat(32)]

const post = async (send: Send, path: string, json: unknown = {}) => {
  const response = await send(`/auth/api${path}`, { json })
  return { status: response.status, body: await response.json() }
}
const codeOf = (secret: string, later: number) =>
  createOTP(base32.decode(secret)).hotp(Math.floor(Date.now() / 30_000) + later)

test('SECRET holds one secret, or several with a version', () => {
  const read = (text: string) => readSecrets(text).map(({ version, value }) => [version, value])
  expect(read(testSecret)).toEqual([[1, testSecret]])
  expect(read(`2:${second}`)).toEqual([[2, second]])
  // A secret can have a comma or a colon of its own.
  expect(read(`a:${second}`)).toEqual([[1, `a:${second}`]])
  expect(read(`10:${second}, 2:${testSecret},x`)).toEqual([
    [10, second],
    [2, `${testSecret},x`],
  ])
  for (const wrong of ['', 'short', '2:short', `2:${second},1:short`, `2:${second},1:`]) {
    expect(() => readSecrets(wrong), wrong).toThrow('at least 32')
  }
  expect(() => readSecrets(`1:${second},1:${third}`)).toThrow('same version')
})

test('with a new secret, apps and backup codes keep working and everyone signs in again', async () => {
  const email = 'ada@example.com'
  let vocator = await startVocator({ db })
  const port = Number(new URL(vocator.publicUrl).port)
  const admin = await vocator.logInAsAdmin()
  const role = (await post(admin, '/roles', { name: 'Editor', permissions: {} })).body.id
  const { link } = (await post(admin, '/users', { email, roleId: role, send: false })).body
  const browser = vocator.browser()
  await post(browser, '/link/use', { token: new URL(link).hash.slice(1), password })
  const { secret } = (await post(browser, '/security/app')).body
  const confirmed = await post(browser, '/security/app/confirm', { code: await codeOf(secret, -1) })
  const { backupCodes } = confirmed.body
  // An app that this person began to add, but did not finish.
  await post(browser, '/security/app')
  const isIn = async (send: Send) => Boolean((await (await send('/auth/api/session')).json()).user)
  expect(await isIn(browser)).toBe(true)

  const stored = () => db.selectFrom('secondSteps').selectAll().executeTakeFirstOrThrow()
  const versions = async () => {
    const { secret, newSecret, backupCodes } = await stored()
    return [secret, newSecret, backupCodes].map((text) => text?.split('$')[2])
  }
  expect(await versions()).toEqual(['1', '1', '1'])

  const restart = async (setting: string) => {
    vocator.stop()
    vocator = await startVocator({ db, secret: setting, port })
  }
  const verify = async (kind: string, code: string) => {
    const send = vocator.browser()
    await post(send, '/auth/sign-in/email', { email, password })
    // Without the right secret there is no JSON in the answer.
    const json = { code }
    const { status } = await send(`/auth/api/auth/two-factor/verify-${kind}`, { json })
    return status === 200 && isIn(send)
  }

  await restart(`2:${second},1:${testSecret}`)
  expect(await isIn(browser)).toBe(false)
  expect(await versions()).toEqual(['2', '2', '2'])
  expect(await verify('totp', await codeOf(secret, 0))).toBe(true)
  expect(await verify('backup-code', backupCodes[0])).toBe(true)

  // Without the old one, because nothing needs it any more.
  await restart(`2:${second}`)
  expect(await verify('totp', await codeOf(secret, 1))).toBe(true)
  expect(await verify('backup-code', backupCodes[1])).toBe(true)

  // Someone who forgot to keep the old one can still put it back.
  const before = await stored()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  await restart(`3:${third}`)
  expect(await verify('backup-code', backupCodes[2])).toBe(false)
  expect((await stored()).backupCodes).toBe(before.backupCodes)
  expect(warn).toHaveBeenCalledOnce()
  // A different secret with the same number.
  await restart(`2:${third}`)
  expect(warn).toHaveBeenCalledTimes(2)
  await restart(`3:${third},2:${second}`)
  expect(await verify('backup-code', backupCodes[2])).toBe(true)
  vocator.stop()
})
