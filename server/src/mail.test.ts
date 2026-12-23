import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { expect, onTestFinished, test } from 'vitest'
import { createMailer } from './mail.ts'

/** A mail server without encryption. Returns its port and what it was sent. */
async function plainMailServer() {
  const got: string[] = []
  const server = createServer((socket) => {
    let inMail = false
    socket.write('220 mail\r\n')
    socket.on('error', () => {})
    socket.on('data', (data) => {
      for (const line of data.toString().split('\r\n').filter(Boolean)) {
        got.push(line)
        if (inMail && line !== '.') continue
        if (line === 'QUIT') return void socket.end('221 bye\r\n')
        inMail = line === 'DATA'
        socket.write(inMail ? '354 go\r\n' : '250 ok\r\n')
      }
    })
  }).listen(0)
  onTestFinished(() => void server.close())
  await once(server, 'listening')
  return { got, port: (server.address() as AddressInfo).port }
}

const mail = { to: 'ada@example.com', subject: 'Hello', html: '', text: 'secret', attachments: [] }

test('email only goes over an encrypted connection, except on this computer', async () => {
  const { got, port } = await plainMailServer()
  // Also reaches this computer, but does not say so.
  const elsewhere = createMailer(`smtp://name:password@0.0.0.0:${port}`, 'vocator@example.com')!
  await expect(elsewhere(mail)).rejects.toThrow()
  expect(got.join()).not.toMatch(/secret|AUTH|MAIL FROM/)

  await createMailer(`smtp://127.0.0.1:${port}`, 'vocator@example.com')!(mail)
  expect(got.join()).toContain('secret')
})

test('the address of the mail server cannot switch the encryption off', () => {
  const make = (url: string) => () => createMailer(url, 'vocator@example.com')
  expect(make('smtps://mail.example.com?tls.rejectUnauthorized=false')).toThrow('question mark')
  expect(make('http://mail.example.com')).toThrow('smtp://')
  // An error can end up in a log, so it does not repeat the password.
  expect(make('mail.example.com:password')).toThrow(/^SMTP_URL (?!.*password)/)
  expect(make('smtps://name:password@mail.example.com')).not.toThrow()
})
