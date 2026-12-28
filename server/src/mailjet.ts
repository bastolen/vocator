import type { MailProvider } from '@vocator/plugin-kit/server'
import { ascii, post, problem } from './mail-providers.ts'

/** Accounts in the United States have their own address, and the other one does not know their key. */
const hosts = ['api.mailjet.com', 'api.us.mailjet.com']

/** Mailjet, through version 3.1 of its Send API. */
export const mailjet: MailProvider<'key' | 'secret'> = {
  title: 'Mailjet',
  description: 'With an API key of Mailjet.',
  descriptions: { nl: 'Met een API-sleutel van Mailjet.' },
  settings: {
    key: {
      env: 'MAILJET_API_KEY',
      title: 'API key',
      titles: { nl: 'API-sleutel' },
      hint: 'In your account at Mailjet, under API Key management',
      hints: { nl: 'In je account bij Mailjet, onder API Key management' },
      pattern: /^\w{16,100}$/,
    },
    secret: {
      env: 'MAILJET_SECRET_KEY',
      title: 'Secret key',
      titles: { nl: 'Geheime sleutel' },
      pattern: /^\w{16,100}$/,
      secret: true,
    },
  },

  async send({ key, secret }, mail) {
    const { from, to, replyTo, subject, html, text, attachments, headers: more } = mail
    const headers = {
      authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
      'content-type': 'application/json',
    }
    const body = JSON.stringify({
      Messages: [
        {
          From: { Email: ascii(from.address), ...(from.name && { Name: from.name }) },
          To: [{ Email: ascii(to) }],
          ...(replyTo && { ReplyTo: { Email: ascii(replyTo) } }),
          // Mailjet refuses a longer one.
          Subject: subject.slice(0, 255),
          HTMLPart: html,
          TextPart: text,
          InlinedAttachments: attachments.map(({ filename, contentType, base64, cid }) => ({
            Filename: filename,
            ContentType: contentType,
            Base64Content: base64,
            ContentID: cid,
          })),
          ...(more && { Headers: more }),
          // Otherwise links to sign in with go through a server that counts clicks.
          TrackClicks: 'disabled',
          TrackOpens: 'disabled',
        },
      ],
    })
    let refusal: Error | undefined
    for (const host of hosts) {
      const { status, answer } = await post(`https://${host}/v3.1/send`, headers, body)
      const [message] = Array.isArray(answer.Messages) ? answer.Messages : []
      if (status === 200 && message?.Status === 'success') return
      // What is wrong with one email is in that email, sometimes next to status 200.
      const { StatusCode, ErrorCode } = message?.Errors?.[0] ?? answer
      const code = Number(StatusCode) || status
      refusal ??= problem(reasonOf(code, ErrorCode), `Mailjet: ${code}`)
      if (code !== 401) break
    }
    throw refusal
  },
}

function reasonOf(status: number, code: unknown) {
  if (status === 401) return 'key'
  if (code === 'send-0008') return 'sender'
  if (status === 403) return 'access'
  if (status === 429) return 'limit'
  return status >= 500 ? 'offline' : 'refused'
}
