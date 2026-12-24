import type { Email } from '@vocator/emails'
import { z } from 'zod'
import type { Setting, Settings, SettingsGroup, Values } from './settings.ts'
import { smtp } from './smtp.ts'

export type SendMail = (mail: Email & { to: string }) => Promise<unknown>

/** Sends Vocator's own emails, such as invitations. */
export interface Mail {
  /** Whether there is something to send with. Screens then offer it. */
  canSend(): Promise<boolean>
  send: SendMail
}

export interface Sender {
  name: string
  address: string
}

/** What was wrong when an email could not be sent. The screens have a text for each. */
export type MailProblem = 'unreachable' | 'timeout' | 'tls' | 'login' | 'address' | 'refused'

/** A way to send emails, such as an SMTP server. */
export interface MailService<S extends Record<string, Setting> = any> {
  /** For example `smtp`. */
  id: string
  settings: S
  /** What the screen shows of it, without anything secret. */
  describe(values: Values<S>): object
  /**
   * Makes the settings of what someone typed. An empty password or key means the saved one, but only
   * when everything that it belongs to is the same.
   */
  complete(typed: unknown, saved?: Values<S>): { [Key in keyof S]: string }
  send(values: Values<S>, mail: Email & { to: string; from: Sender }): Promise<unknown>
  problemOf(error: unknown): MailProblem
}

const services: MailService[] = [smtp]

const address = '[^\\s<>"(),;:\\\\@]+@[^\\s<>"(),;:\\\\@]+'
const Sender = z
  .string()
  .max(500, 'is too long.')
  .transform((text, context): Sender => {
    const [, name, inBrackets, alone] =
      text.match(new RegExp(`^(?:([^<>\\p{Cc}]*?)\\s*<(${address})>|(${address}))$`, 'u')) ?? []
    if (inBrackets || alone) {
      const quoted = name?.match(/^"(.*)"$/)?.[1]
      const plain = quoted === undefined ? (name ?? '') : quoted.replace(/\\(.)/g, '$1')
      return { name: plain, address: (inBrackets ?? alone)! }
    }
    context.addIssue({
      code: 'custom',
      message: 'has to be an email address, or a name with one: Vocator <vocator@example.com>',
    })
    return z.NEVER
  })

const senderGroup = {
  name: 'mail.sender',
  settings: { from: { env: 'MAIL_FROM', rule: Sender } },
} satisfies SettingsGroup

/** Writes a sender as in .env. */
export const writeSender = ({ name, address }: Sender) =>
  name ? `"${name.replace(/["\\]/g, '\\$&')}" <${address}>` : address

/** Checks what someone typed in the same way as .env. */
export const readSender = (sender: Sender) => Sender.safeParse(writeSender(sender)).data

export type MailSettings = ReturnType<typeof openMailSettings>

/** Everything about sending email that can be set. Throws when .env is not right. */
export function openMailSettings(open: Settings) {
  const sender = open(senderGroup)
  const ways = services.map((service) => ({
    service,
    store: open({ name: `mail.${service.id}`, settings: service.settings }),
  }))
  const inEnv = ways.filter(({ store }) => store.env)
  if (inEnv.length && !sender.env) {
    throw new Error('Set MAIL_FROM to the address that Vocator sends its emails from.')
  }
  return {
    sender,
    ways,
    /** The one in .env. What is saved in Vocator does not count then. */
    inEnv: inEnv[0],
    /** The one that counts, with its values. */
    async find() {
      const from = (await sender.read())?.from
      if (!from) return
      for (const { service, store } of inEnv.length ? inEnv : ways) {
        const values = await store.read()
        if (values) return { service, values, from }
      }
    },
  }
}

/**
 * Looks at the settings for every email, so a change counts at once. `otherwise` sends them when
 * nothing is set.
 */
export function createMail(settings: MailSettings, otherwise?: SendMail): Mail {
  return {
    canSend: async () => Boolean(otherwise ?? (await settings.find())),
    async send(mail) {
      const found = await settings.find()
      if (found) return found.service.send(found.values, { from: found.from, ...mail })
      if (!otherwise) throw new Error('Vocator has no mail server to send this with.')
      return otherwise(mail)
    },
  }
}
