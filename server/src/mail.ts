import type { Email } from '@vocator/emails'
import type {
  Bounce,
  MailProvider,
  MailReports,
  MailSetting,
  ProviderProblem,
} from '@vocator/plugin-kit/server'
import { z } from 'zod'
import { providerService } from './mail-providers.ts'
import { mailjet } from './mailjet.ts'
import { ses } from './ses.ts'
import {
  namesOf,
  type Setting,
  type Settings,
  type SettingsGroup,
  type Values,
} from './settings.ts'
import { smtp } from './smtp.ts'

export type SendMail = (
  mail: Email & { id?: string; to: string; replyTo?: string; headers?: Record<string, string> },
) => Promise<unknown>

/** Sends Vocator's own emails, such as invitations. */
export interface Mail {
  /** Whether there is something to send with. Screens then offer it. */
  canSend(): Promise<boolean>
  /** Who the emails come from, and the service that sends them. */
  sender(): Promise<MailSender | undefined>
  send: SendMail
  /** Sends an email that can be tried again. Gives what went wrong, or how the service calls it. */
  attempt(mail: Parameters<SendMail>[0]): Promise<Failure | { serviceId?: string }>
}

/** Why an email did not go out, and what to do now. */
export interface Failure {
  problem: MailProblem | 'no-service'
  /** Whether it can work later without someone changing anything. */
  forNow: boolean
  /** The service got it and did not answer. Sending it again can mean that someone gets it twice. */
  maybeSent: boolean
  /** When the service says right away that the address is wrong. */
  bounce?: Bounce
}

export interface Sender {
  name: string
  address: string
}

/** A sender, and the service that its emails go through. */
export interface MailSender extends Sender {
  service: { title: string; titles?: Record<string, string> }
}

/** What was wrong when an email could not be sent. The screens have a text for each. */
export type MailProblem = ProviderProblem | 'unreachable' | 'timeout' | 'tls' | 'login' | 'address'

/** A way to send emails, such as an SMTP server. */
export interface MailService<S extends Record<string, Setting> = any> {
  /** For example `smtp`. That of a plugin starts with `plugin.`, so it is never one of Vocator. */
  id: string
  title: string
  titles?: Record<string, string>
  description: string
  descriptions?: Record<string, string>
  settings: S
  /** What the screen asks for. SMTP has its own form. */
  fields?: (Omit<MailSetting, 'env' | 'pattern'> & { key: string })[]
  /** What the screen shows of it, without anything secret. */
  describe(values: Values<S>): object
  /**
   * Makes the settings of what someone typed. An empty password or key means the saved one, but only
   * when everything that it belongs to is the same.
   */
  complete(typed: unknown, saved?: Values<S>): { [Key in keyof S]: string }
  send(values: Values<S>, mail: Parameters<SendMail>[0] & { from: Sender }): Promise<unknown>
  /** Whether the same email can work later, without a change of the settings. */
  isForNow(error: unknown): boolean
  problemOf(error: unknown): MailProblem
  /** How it tells later what happened to an email. */
  reports?: MailReports
  /** How it finds out whether the domain of a sender is right. */
  checkDomain?: MailProvider['checkDomain']
}

const services: MailService[] = [
  smtp,
  providerService('ses', ses),
  providerService('mailjet', mailjet),
]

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

/** The service that someone chose. In .env, it is the one that is there. */
const chosenGroup = {
  name: 'mail.service',
  settings: { id: { rule: z.string() } },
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
  const chosen = open(chosenGroup)
  const openWay = (service: MailService) => ({
    service,
    store: open({ name: `mail.${service.id}`, settings: service.settings }),
  })
  const ways: ReturnType<typeof openWay>[] = []
  /** The one in .env. What is saved in Vocator does not count then. */
  const inEnv = () => ways.find(({ store }) => store.env)

  /** Only adds: a plugin cannot take the place of another service, or read its settings. */
  function add(service: MailService) {
    const taken = ['MAIL_FROM', ...ways.flatMap(({ service }) => namesOf(service.settings))]
    const twin = namesOf(service.settings).find((name) => taken.includes(name))
    if (twin) throw new Error(`${twin} is already the name of another setting.`)
    const way = openWay(service)
    const other = inEnv()
    if (way.store.env && other) {
      const both = [other.service, service].map(({ settings }) => namesOf(settings)[0])
      throw new Error(`Set ${both.join(' or ')}, not both: Vocator sends email in one way.`)
    }
    if (way.store.env && !sender.env) {
      throw new Error('Set MAIL_FROM to the address that Vocator sends its emails from.')
    }
    ways.push(way)
  }
  services.forEach(add)

  /** The one in .env, or else the one that someone chose. */
  async function current() {
    const way = inEnv()
    if (way) return { id: way.service.id, way }
    const id = (await chosen.read())?.id ?? smtp.id
    return { id, way: ways.find(({ service }) => service.id === id) }
  }

  return {
    sender,
    chosen,
    ways,
    add,
    current,
    inEnv,
    /** The one that counts, with its values. */
    async find() {
      const from = (await sender.read())?.from
      if (!from) return
      const { way } = await current()
      const values = await way?.store.read()
      if (way && values) return { service: way.service, values, from }
    },
  }
}

/**
 * Looks at the settings for every email, so a change counts at once. `otherwise` sends them when
 * nothing is set.
 */
export function createMail(
  settings: MailSettings,
  otherwise?: SendMail,
  /** Who the emails of `otherwise` come from. */
  otherSender?: MailSender,
): Mail {
  return {
    canSend: async () => Boolean(otherwise ?? (await settings.find())),
    async sender() {
      const found = await settings.find()
      if (!found) return otherSender
      const { title, titles } = found.service
      return { ...found.from, service: { title, titles } }
    },
    async send(mail) {
      const found = await settings.find()
      if (found) return found.service.send(found.values, { from: found.from, ...mail })
      if (!otherwise) throw new Error('Vocator has no mail server to send this with.')
      return otherwise(mail)
    },
    async attempt(mail) {
      const found = await settings.find()
      if (!found && !otherwise) return { problem: 'no-service', forNow: true, maybeSent: false }
      try {
        const answer = found
          ? await found.service.send(found.values, { from: found.from, ...mail })
          : await otherwise!(mail)
        const { id } = (answer ?? {}) as { id?: unknown }
        const hasId = found?.service.reports && typeof id === 'string' && id
        return hasId ? { serviceId: `${found.service.id}:${id}` } : {}
      } catch (error) {
        const { maybeSent = false, bounce, ...rest } = (error ?? {}) as Partial<Failure>
        // A wrong address says something about one person, and nothing about the service.
        const problem = bounce
          ? 'recipient'
          : (found?.service.problemOf(error) ?? rest.problem ?? 'refused')
        const forNow = found?.service.isForNow(error) ?? rest.forNow ?? false
        // Only the kind, because the answer of a server can have an email address in it.
        console.warn(`An email could not be sent: ${problem}.`)
        return { problem, forNow, maybeSent, ...(bounce && { bounce }) }
      }
    },
  }
}
