import { createHash, createHmac } from 'node:crypto'
import { domainToASCII } from 'node:url'
import type { MailProvider } from '@vocator/plugin-kit/server'
import { post, problem } from './mail-providers.ts'

/** Amazon SES, through version 2 of its API. */
export const ses: MailProvider<'region' | 'keyId' | 'secret'> = {
  title: 'Amazon SES',
  description: 'With an access key of Amazon Web Services.',
  descriptions: { nl: 'Met een toegangssleutel van Amazon Web Services.' },
  settings: {
    region: {
      env: 'SES_REGION',
      title: 'Region',
      titles: { nl: 'Regio' },
      hint: 'Where you verified the sender at Amazon, such as eu-central-1',
      hints: { nl: 'Waar je de afzender bij Amazon hebt geverifieerd, zoals eu-central-1' },
      // It becomes a part of the address, so nothing else may be in it.
      pattern: /^[a-z]{2,4}(-[a-z]+){1,3}-\d{1,2}$/,
    },
    keyId: {
      env: 'SES_ACCESS_KEY_ID',
      title: 'Access key ID',
      titles: { nl: 'Toegangssleutel-ID' },
      hint: 'Starts with AKIA',
      hints: { nl: 'Begint met AKIA' },
      pattern: /^[A-Z\d]{16,128}$/,
    },
    secret: {
      env: 'SES_SECRET_ACCESS_KEY',
      title: 'Secret access key',
      titles: { nl: 'Geheime toegangssleutel' },
      pattern: /^\S{16,200}$/,
      secret: true,
    },
  },

  async send({ region, keyId, secret }, { from, to, subject, html, text, attachments }) {
    const data = (Data: string) => ({ Data, Charset: 'UTF-8' })
    const sender = ascii(from.address)
    const body = JSON.stringify({
      FromEmailAddress: from.name ? `${encodeName(from.name)} <${sender}>` : sender,
      Destination: { ToAddresses: [ascii(to)] },
      Content: {
        Simple: {
          Subject: data(subject),
          Body: { Html: data(html), Text: data(text) },
          Attachments: attachments.map(({ filename, contentType, base64, cid }) => ({
            FileName: filename,
            ContentType: contentType,
            RawContent: base64,
            ContentId: cid,
            ContentDisposition: 'INLINE',
            ContentTransferEncoding: 'BASE64',
          })),
        },
      },
      // Otherwise links to sign in with can go through a server that counts clicks.
      ConfigurationOverrides: {
        Tracking: { ClickTrackingEnabled: 'DISABLED', OpenTrackingEnabled: 'DISABLED' },
      },
    })
    const host = `email.${region}.amazonaws.com`
    const path = '/v2/email/outbound-emails'
    const { host: _, ...headers } = sign({
      ...{ path, body, region, keyId, secret, service: 'ses', date: new Date() },
      headers: { 'content-type': 'application/json', host },
    })
    const { status, headers: about, answer } = await post(`https://${host}${path}`, headers, body)
    if (status === 200) return
    // Such as `AccessDeniedException:http://…` or `com.amazon.coral.service#AccessDeniedException`.
    const name = String(about.get('x-amzn-errortype') ?? answer.__type ?? '')
    const kind = name.match(/^(?:[\w.]+#)?(\w+)/)?.[1] ?? ''
    const message = String(answer.message ?? answer.Message ?? '')
    throw problem(reasonOf(status, kind, message, sender, to), `Amazon SES: ${status} ${kind}`)
  },
}

function reasonOf(status: number, kind: string, message: string, sender: string, to: string) {
  if (kind === 'AccessDeniedException' || kind === 'NotAuthorized') return 'access'
  if (status === 401 || status === 403) return 'key'
  if (status === 429 || /^(Throttling|LimitExceeded)/.test(kind)) return 'limit'
  if (status >= 500) return 'offline'
  if (kind === 'MailFromDomainNotVerifiedException') return 'sender'
  if (/not verified/i.test(message)) {
    // It names the addresses that are not verified. For a new account, that can be the other one.
    const named = message.toLowerCase()
    const isRecipient = named.includes(to.toLowerCase()) && !named.includes(sender.toLowerCase())
    return isRecipient ? 'recipient' : 'sender'
  }
  return 'refused'
}

/** Amazon only takes ASCII in an address. */
function ascii(address: string) {
  const at = address.lastIndexOf('@') + 1
  return address.slice(0, at) + (domainToASCII(address.slice(at)) || address.slice(at))
}

/** Writes a name as in the header of an email, where each part has at most 75 characters. */
function encodeName(name: string) {
  if (/^[\x20-\x7e]*$/.test(name)) return `"${name.replace(/["\\]/g, '\\$&')}"`
  const parts = ['']
  for (const character of name) {
    if (Buffer.byteLength(parts.at(-1)! + character) > 45) parts.push('')
    parts[parts.length - 1] += character
  }
  return parts.map((part) => `=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`).join(' ')
}

interface ToSign {
  path: string
  /** All of them, with small letters and also `host`. */
  headers: Record<string, string>
  body: string
  date: Date
  service: string
  region: string
  keyId: string
  secret: string
}

/** The headers of a POST request with a signature, by version 4 of how Amazon does this. */
export function sign({ path, headers, body, date, service, region, keyId, secret }: ToSign) {
  const time = date.toISOString().replace(/[-:]|\.\d+/g, '')
  const day = time.slice(0, 8)
  const all: Record<string, string> = { ...headers, 'x-amz-date': time }
  const names = Object.keys(all).sort()
  const signed = names.join(';')
  const request = [
    ...['POST', path, ''],
    ...names.map((name) => `${name}:${all[name]}`),
    ...['', signed, sha256(body)],
  ].join('\n')
  const scope = `${day}/${region}/${service}/aws4_request`
  const text = ['AWS4-HMAC-SHA256', time, scope, sha256(request)].join('\n')
  const key = [day, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secret}`)
  const signature = hmac(key, text).toString('hex')
  const authorization = `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`
  return { ...all, authorization } as Record<string, string>
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest()
