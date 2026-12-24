import { afterAll, expect, test } from 'vitest'
import { createMail, openMailSettings } from './mail.ts'
import { createVault } from './secrets.ts'
import { createSettings, type Env } from './settings.ts'
import { startMailServer } from './testing-mail-server.ts'
import { createTestDatabase, testSecret } from './testing.ts'

const { db, drop } = await createTestDatabase()
afterAll(drop)

const mail = { to: 'ada@example.com', subject: 'Hello', html: '', text: 'secret', attachments: [] }
const openMail = (env: Env) =>
  createMail(openMailSettings(createSettings(db, createVault(testSecret), env)))
const MAIL_FROM = 'vocator@example.com'

test('email only goes over an encrypted connection, except on this computer', async () => {
  const { got, port } = await startMailServer()
  // Also reaches this computer, but does not say so.
  const elsewhere = openMail({ SMTP_URL: `smtp://name:password@0.0.0.0:${port}`, MAIL_FROM })
  await expect(elsewhere.send(mail)).rejects.toThrow()
  expect(got.join()).not.toMatch(/secret|AUTH|MAIL FROM/)

  await openMail({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM }).send(mail)
  expect(got.join()).toContain('secret')
})

test('the address of the mail server cannot switch the encryption off', () => {
  const open = (SMTP_URL: string) => () => openMail({ SMTP_URL, MAIL_FROM })
  expect(open('smtps://mail.example.com?tls.rejectUnauthorized=false')).toThrow('question mark')
  // The rest of a password, so "name" would be the mail server.
  expect(open('smtp://name:12/34@mail.example.com')).toThrow('question mark')
  expect(open('smtp://name:12#34@mail.example.com')).toThrow('question mark')
  expect(open('http://mail.example.com')).toThrow('smtp://')
  // An error can end up in a log, so it does not repeat the password.
  expect(open('mail.example.com:password')).toThrow(/^SMTP_URL (?!.*password)/)
  expect(open('smtps://name:password@mail.example.com')).not.toThrow()
})

test('nothing in .env means no email, and a mail server there needs a sender', async () => {
  expect(await openMail({}).canSend()).toBe(false)
  // As Docker Compose passes them on.
  const empty = openMail({ SMTP_URL: '', MAIL_FROM: '' })
  expect(await empty.canSend()).toBe(false)
  await expect(empty.send(mail)).rejects.toThrow('no mail server')
  // A sender alone never stopped Vocator from starting.
  expect(await openMail({ MAIL_FROM }).canSend()).toBe(false)
  expect(() => openMail({ SMTP_URL: 'smtp://mail.example.com' })).toThrow('Set MAIL_FROM')
})

test('a sender is an address, or a name with one', async () => {
  const { got, port } = await startMailServer()
  const headerFor = async (MAIL_FROM: string) => {
    got.length = 0
    await openMail({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM }).send(mail)
    return got.find((line) => line.startsWith('From:'))
  }
  expect(await headerFor('vocator@localhost')).toBe('From: vocator@localhost')
  expect(await headerFor('Vocator <v@example.com>')).toBe('From: Vocator <v@example.com>')
  expect(await headerFor('"Noord, \\"A\\"" <v@example.com>')).toBe(
    'From: "Noord, \\"A\\"" <v@example.com>',
  )
  for (const wrong of ['Vocator', 'a@b.com, c@d.com', 'Vo\ncator <v@example.com>', '<v@x> y']) {
    expect(() => openMail({ MAIL_FROM: wrong }), wrong).toThrow('MAIL_FROM has to be')
  }
})
