import { expect, test } from 'vitest'
import { providerService } from './mail-providers.ts'
import { mailjet } from './mailjet.ts'
import { startProvider } from './testing-provider.ts'

const service = providerService('mailjet', mailjet)
const values = { key: 'a1'.repeat(16), secret: 'b2'.repeat(16) }
const mail = {
  from: { name: 'Café Noord', address: 'vocator@bücher.example' },
  to: 'ada@example.com',
  subject: 'Héllo',
  html: '<img src="cid:header" />',
  text: 'Hello',
  attachments: [{ filename: 'a.png', path: 'data:image/png;base64,AAEC', cid: 'header' }],
}

test('sends an email without tracking', async () => {
  const { got } = await startProvider({ body: { Messages: [{ Status: 'success' }] } })
  await service.send(values, mail)
  await service.send(values, {
    ...mail,
    from: { ...mail.from, name: '' },
    subject: 'a'.repeat(300),
  })
  expect(got).toHaveLength(2)
  const [first, second] = got.map(({ body }) => body.Messages)
  expect(got[0]!.url).toBe('https://api.mailjet.com/v3.1/send')
  expect(got[0]!.headers.authorization).toBe(
    `Basic ${Buffer.from(`${values.key}:${values.secret}`).toString('base64')}`,
  )
  expect(first).toEqual([
    {
      From: { Email: 'vocator@xn--bcher-kva.example', Name: 'Café Noord' },
      To: [{ Email: 'ada@example.com' }],
      ...{ Subject: 'Héllo', HTMLPart: mail.html, TextPart: 'Hello' },
      InlinedAttachments: [
        {
          ...{ Filename: 'a.png', ContentType: 'image/png' },
          ...{ Base64Content: 'AAEC', ContentID: 'header' },
        },
      ],
      ...{ TrackClicks: 'disabled', TrackOpens: 'disabled' },
    },
  ])
  expect(second[0].From).toEqual({ Email: 'vocator@xn--bcher-kva.example' })
  expect(second[0].Subject).toHaveLength(255)
})

test('answers go to another address than the sender', async () => {
  const { got } = await startProvider({ body: { Messages: [{ Status: 'success' }] } })
  await service.send(values, { ...mail, replyTo: 'answers@example.com' })
  expect(got[0]!.body.Messages[0].ReplyTo).toEqual({ Email: 'answers@example.com' })
})

const inEmail = (StatusCode: number, ErrorCode: string, status = StatusCode) => ({
  status,
  body: {
    Messages: [{ Status: 'error', Errors: [{ StatusCode, ErrorCode, ErrorMessage: 'internal' }] }],
  },
})
const unknownKey = { StatusCode: 401, ErrorCode: 'mj-0015', ErrorMessage: 'internal' }

test.each([
  ['key', { status: 401, body: unknownKey }],
  ['sender', inEmail(403, 'send-0008')],
  // Also when the answer as a whole looks fine.
  ['sender', inEmail(403, 'send-0008', 200)],
  ['access', { status: 403, body: { StatusCode: 403, ErrorCode: 'mj-0002' } }],
  ['refused', inEmail(400, 'mj-0013')],
  ['limit', { status: 429 }],
  ['offline', { status: 500 }],
  ['refused', { status: 200, body: {} }],
])('says %s for its answer %j', async (problem, answer) => {
  await startProvider(answer)
  const error = await service.send(values, mail).catch((error: unknown) => error)
  expect(error).toBeInstanceOf(Error)
  expect(service.problemOf(error)).toBe(problem)
  expect((error as Error).message).not.toMatch(/internal|b2b2/)
})

test('finds an account in the United States, and only looks there for an unknown key', async () => {
  const { got } = await startProvider(({ url }) =>
    url.includes('api.us.')
      ? { body: { Messages: [{ Status: 'success' }] } }
      : { status: 401, body: unknownKey },
  )
  await service.send(values, mail)
  const both = ['https://api.mailjet.com/v3.1/send', 'https://api.us.mailjet.com/v3.1/send']
  expect(got.map(({ url }) => url)).toEqual(both)

  const refusing = await startProvider(inEmail(403, 'send-0008'))
  await expect(service.send(values, mail)).rejects.toThrow('Mailjet: 403')
  expect(refusing.got).toHaveLength(1)
})
