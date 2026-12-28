import { PassThrough } from 'node:stream'
import type { Bounce } from '@vocator/plugin-kit/server'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { fail } from './errors.ts'
import type { MailProblem, MailService } from './mail.ts'

interface Server {
  host: string
  port: number
  /** `tls` is encrypted from the start. With `starttls` the mail server first switches to it. */
  security: 'tls' | 'starttls'
  user: string
  password: string
}

const usualPorts = { tls: 465, starttls: 587 }
const isHost = (host: string) => /^([\w.-]+|\[[\da-f:.]+\])$/i.test(host)

const SmtpUrl = z
  .string()
  .max(6000, 'is too long.')
  .transform((text, context): Server => {
    // It can have a password in it, so a message does not repeat it.
    const wrong = (message: string) => {
      context.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    if (!URL.canParse(text)) return wrong('is not an address of a mail server.')
    const url = new URL(text)
    if (!['smtp:', 'smtps:'].includes(url.protocol)) {
      return wrong('has to start with smtp:// or smtps://')
    }
    // Some programs read settings from there, also ones that switch the encryption off. It can also
    // be the rest of a password, and then the name before it is not the mail server.
    if (url.search || url.hash || !['', '/'].includes(url.pathname)) {
      return wrong(
        'cannot have a question mark, # or / behind the server. Write those in the password as %3F, %23 and %2F.',
      )
    }
    if (!isHost(url.hostname)) return wrong('is not an address of a mail server.')
    const security = url.protocol === 'smtps:' ? 'tls' : 'starttls'
    return {
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: Number(url.port) || usualPorts[security],
      security,
      user: decode(url.username),
      password: decode(url.password),
    }
  })

/** A % that does not belong to a code is just a %. */
function decode(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

const Typed = z.union([
  z.object({ url: z.string().trim().min(1) }),
  z.object({
    host: z.string().trim(),
    port: z.int().min(1).max(65535).optional(),
    security: z.enum(['tls', 'starttls']),
    user: z.string().trim().max(500),
    password: z.string().max(1000),
  }),
])

function write({ host, port, security, user, password }: Server) {
  const login = user && `${encodeURIComponent(user)}:${encodeURIComponent(password)}@`
  const name = host.includes(':') ? `[${host}]` : host
  return `${security === 'tls' ? 'smtps' : 'smtp'}://${login}${name}:${port}`
}

const isThisComputer = (host: string) =>
  host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)

export const smtp: MailService<{ url: { env: string; rule: typeof SmtpUrl; secret: true } }> = {
  id: 'smtp',
  title: 'SMTP',
  description: 'With any mail server, such as the one of your email provider.',
  descriptions: { nl: 'Met elke mailserver, zoals die van je e-mailprovider.' },
  // The whole address is one setting, so its password never goes to another server.
  settings: { url: { env: 'SMTP_URL', rule: SmtpUrl, secret: true } },

  describe: ({ url: { password, ...server } }) => ({
    ...server,
    hasPassword: Boolean(password),
    local: isThisComputer(server.host),
  }),

  complete(input, saved) {
    const typed = Typed.parse(input)
    let server: Server
    if ('url' in typed) {
      const { data } = SmtpUrl.safeParse(typed.url)
      if (!data) throw fail(400, 'This is not an SMTP URL.', 'smtp-url')
      server = data
    } else {
      const host = typed.host.replace(/^\[|\]$/g, '')
      if (!isHost(host.includes(':') ? `[${host}]` : host)) {
        throw fail(400, 'This is not the name of a mail server.', 'smtp-host')
      }
      server = { ...typed, host, port: typed.port ?? usualPorts[typed.security] }
    }
    if (!server.user) server.password = ''
    else if (!server.password) {
      const old = saved?.url
      const same = (['host', 'port', 'security', 'user'] as const).every(
        (key) => old?.[key] === server[key],
      )
      if (!same || !old?.password) {
        throw fail(400, 'Give the password for this mail server.', 'password-needed')
      }
      server.password = old.password
    }
    return { url: write(server) }
  },

  async send({ url: { host, port, security, user, password } }, mail) {
    // These emails have links to log in with, so nobody on the way may read them.
    const local = isThisComputer(host)
    const transport = nodemailer.createTransport({
      host,
      port,
      secure: security === 'tls',
      requireTLS: !local,
      ignoreTLS: local,
      auth: user ? { user, pass: password } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 40_000,
    })
    let handedOver = false
    transport.use('stream', ({ message }, done) => {
      message.transform(
        () =>
          new PassThrough({
            flush(done) {
              handedOver = true
              done()
            },
          }),
      )
      done()
    })
    try {
      return await transport.sendMail(mail)
    } catch (error) {
      const { responseCode } = error as { responseCode?: number }
      // The server had the email and then said nothing, so nobody knows whether it goes on.
      const bounce = bounceOf(error)
      const maybeSent = handedOver && !responseCode
      throw Object.assign(error as Error, { maybeSent, ...(bounce && { bounce }) })
    }
  },

  isForNow(error) {
    const { responseCode } = error as { responseCode?: number }
    // Many servers refuse the first email of a new sender with a 4xx, and take it a bit later.
    if (responseCode) return responseCode < 500
    return ['unreachable', 'timeout', 'tls'].includes(this.problemOf(error))
  },

  problemOf(error): MailProblem {
    const { code, syscall } = error as { code?: string; syscall?: string }
    if (code === 'ETIMEDOUT') return 'timeout'
    if (code === 'EAUTH') return 'login'
    if (code === 'EENVELOPE') return 'address'
    // After it connected, what goes wrong with the connection itself is the encryption.
    if (code === 'ETLS' || (code === 'ESOCKET' && syscall !== 'connect')) return 'tls'
    if (['ESOCKET', 'EDNS', 'ECONNECTION'].includes(code ?? '')) return 'unreachable'
    return 'refused'
  },
}

/**
 * What a server says about an address that does not work. It also refuses an address when Vocator may not
 * send from there, so only an answer that is clearly about the mailbox counts.
 */
export function bounceOf(error: unknown): Bounce | undefined {
  const { command, response = '', responseCode = 0 } = (error ?? {}) as {
    command?: string
    response?: string
    responseCode?: number
  }
  if (responseCode < 500 || !['RCPT TO', 'DATA'].includes(command ?? '')) return
  const [, code = ''] = response.match(/^\d{3}[ -](5\.\d{1,3}\.\d{1,3})\b/) ?? []
  // This is about who sends it.
  if (code.startsWith('5.7.')) return
  const said = { permanent: true, answer: response }
  if (['5.1.2', '5.1.10', '5.4.4'].includes(code)) return { ...said, reason: 'no-domain' }
  if (['5.1.1', '5.1.3', '5.1.6', '5.2.1'].includes(code) || noMailbox.test(response)) {
    return { ...said, reason: 'no-mailbox' }
  }
  if (code === '5.2.2') return { ...said, permanent: false, reason: 'full' }
}

const noMailbox =
  /\b(user unknown|unknown user|no such (user|mailbox)|(user|mailbox|recipient) (not found|does not exist))\b/i
