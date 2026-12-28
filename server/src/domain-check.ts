import { createHash } from 'node:crypto'
import { domainToASCII } from 'node:url'
import type { Database, DomainPart, DomainWhy, PluginContext } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely'
import { z } from 'zod'
import { record } from './activity.ts'
import type { FindTxt } from './dns.ts'
import { checkDkim, checkDmarc, checkSpf } from './domain-records.ts'
import { fail } from './errors.ts'
import type { MailSettings } from './mail.ts'
import { inEnv as fromEnv, type Settings } from './settings.ts'

export const domainParts = ['spf', 'dkim', 'dmarc'] as const
export type DomainPartName = (typeof domainParts)[number]
type Result = Record<DomainPartName, DomainPart>
type Dismissed = Partial<Record<DomainPartName, string>>

declare module '@vocator/plugin-kit/server' {
  interface Database {
    domainChecks: {
      domain: string
      service: string
      result: ColumnType<Result, string, string>
      checkedAt: Generated<Date>
      dismissed: ColumnType<Dismissed, string | undefined, string>
    }
  }
}

/** The page about email looks again after this long. */
const freshFor = 10 * 60_000
/** Someone who keeps clicking does not keep asking the mail service. */
const leastTime = 5000

/** The name of a DKIM record, or only the part before `._domainkey`. Empty when nobody filled it in. */
const DkimName = z
  .string()
  .trim()
  .toLowerCase()
  .max(253, 'is too long.')
  .transform((name) => name.replace(/\.$/, ''))
  .refine(
    (name) => /^$|^[a-z\d_-]+(\.[a-z\d_-]+)*$/.test(name),
    'has to be the name of a DNS record, such as mail._domainkey.example.com',
  )

/** Only the mail server knows this name. Other services tell it themselves. */
const openDkimName = (settings: Settings) =>
  settings({ name: 'mail.dkim', settings: { name: { env: 'MAIL_DKIM_RECORD', rule: DkimName } } })

const ChangeDkim = z.object({
  name: z.string(),
  /** Of the setting that they saw. */
  version: z.int(),
})

const Dismiss = z.object({
  part: z.enum(domainParts),
  /** What they saw, so nobody dismisses a warning that is new. */
  seen: z.string(),
  dismissed: z.boolean(),
})

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  settings: Settings
  mail: MailSettings
  findTxt: FindTxt
}

/** Looks whether inboxes can trust emails from the domain of the sender. It never stops an email. */
export function createDomainCheck({ db, allow, settings, mail, findTxt }: Options) {
  const dkimName = openDkimName(settings)

  /** The domain that Vocator sends from. There is none for a server on the own network. */
  async function current() {
    const found = await mail.find()
    if (!found) return
    const { address } = found.from
    const domain = domainToASCII(address.slice(address.lastIndexOf('@') + 1)).toLowerCase()
    if (!domain.includes('.') || /^[\d.]+$/.test(domain)) return
    return { ...found, address, domain }
  }
  type Current = NonNullable<Awaited<ReturnType<typeof current>>>

  const saved = ({ domain, service }: Current) =>
    db
      .selectFrom('domainChecks')
      .selectAll()
      .where('domain', '=', domain)
      .where('service', '=', service.id)
      .executeTakeFirst()

  /** Without an answer of the DNS, that part is unknown. */
  const look = (part: Promise<DomainPart>) =>
    part.catch((): DomainPart => ({ state: 'unknown', why: 'dns' }))

  async function checkSender({ service, values, address, domain }: Current) {
    if (service.checkDomain) {
      return service.checkDomain(values as Record<string, string>, { address, domain }, { findTxt })
        .catch((error) => {
          const { problem } = (error ?? {}) as { problem?: string }
          console.warn(`The mail service did not say how the domain is: ${problem ?? 'refused'}.`)
          const why: DomainWhy = problem === 'key' || problem === 'access' ? problem : 'offline'
          const part: DomainPart = { state: 'unknown', why }
          return { spf: part, dkim: part }
        })
    }
    const name = (await dkimName.read())?.name
    const record = name?.includes('.') ? name : `${name}._domainkey.${domain}`
    const [spf, dkim] = await Promise.all([
      look(checkSpf(domain, findTxt)),
      name ? look(checkDkim(record, findTxt)) : ({ state: 'unknown', why: 'no-name' } as const),
    ])
    return { spf, dkim }
  }

  async function check(now: Current) {
    const [sender, dmarc] = await Promise.all([
      checkSender(now),
      look(checkDmarc(now.domain, findTxt)),
    ])
    const { spf, dkim } = sender
    const result = JSON.stringify({ spf, dkim, dmarc } satisfies Result)
    return db
      .insertInto('domainChecks')
      .values({ domain: now.domain, service: now.service.id, result })
      .onConflict((conflict) =>
        conflict.columns(['domain', 'service']).doUpdateSet({ result, checkedAt: sql`now()` }),
      )
      .returningAll()
      .executeTakeFirstOrThrow()
  }

  /** What is known, or a new look when that is too old. */
  async function read(age: number) {
    const now = await current()
    if (!now) return
    const old = await saved(now)
    const isFresh = old && Date.now() - old.checkedAt.getTime() < age
    return { ...now, row: isFresh ? old : await check(now) }
  }

  async function show(age: number) {
    const found = await read(age)
    if (!found) return null
    const { domain, service, row } = found
    const { version, values } = await dkimName.saved()
    const parts = domainParts.map((name) => {
      const part = row.result[name]
      const seen = markOf(part)
      return { ...part, part: name, seen, dismissed: row.dismissed[name] === seen }
    })
    return {
      ...{ domain, checkedAt: row.checkedAt, parts },
      // The other services say it themselves.
      dkimName: service.checkDomain
        ? null
        : {
            name: dkimName.env?.name ?? values?.name ?? '',
            ...{ version, inEnv: Boolean(dkimName.env) },
          },
    }
  }

  const router = Router()
  router.get('/', allow('mail.view'), async (_request, response) => {
    response.json({ check: await show(freshFor) })
  })

  router.post('/', allow('mail.view'), async (_request, response) => {
    response.json({ check: await show(leastTime) })
  })

  /** A warning stays away for everyone, until the result is another one. */
  router.put('/dismissed', allow('mail.edit'), async (request, response) => {
    const { part, seen, dismissed } = Dismiss.parse(request.body)
    const now = await current()
    const row = now && (await saved(now))
    if (!row || markOf(row.result[part]) !== seen) {
      throw fail(409, 'The result is another one now.', 'changed-meanwhile')
    }
    if ((row.dismissed[part] === seen) !== dismissed) {
      await db.transaction().execute(async (transaction) => {
        const change = JSON.stringify({ [part]: dismissed ? seen : null })
        await transaction
          .updateTable('domainChecks')
          .set({ dismissed: sql`jsonb_strip_nulls(dismissed || ${change}::jsonb)` })
          .where('domain', '=', row.domain)
          .where('service', '=', row.service)
          .execute()
        await record(transaction, {
          ...{ kind: 'mail.warning', userId: request.user.id, address: request.ip },
          details: { part, domain: row.domain, dismissed },
        })
      })
    }
    response.json({})
  })

  router.put('/dkim', allow('mail.edit'), async (request, response) => {
    const { name: typed, version } = ChangeDkim.parse(request.body)
    if (dkimName.env) throw fromEnv()
    const { data: name, error } = DkimName.safeParse(typed)
    if (error) throw fail(400, `The name ${error.issues[0]!.message}.`, 'bad-dkim-name')
    await db.transaction().execute(async (transaction) => {
      await dkimName.save(transaction, { name }, version)
      await record(transaction, {
        ...{ kind: 'mail.dkim', userId: request.user.id, address: request.ip },
        details: { to: name },
      })
    })
    await forget()
    response.json({})
  })

  /** Makes the next one look again. What someone dismissed stays. */
  const forget = () =>
    db
      .updateTable('domainChecks')
      .set({ checkedAt: new Date(0) })
      .execute()

  return {
    router,
    forget,
    /** For the command. Gives the parts that need attention, or nothing without a domain. */
    async run() {
      const found = await read(0)
      return found && { domain: found.domain, wrong: wrongIn(found.row) }
    },
    /** What the last check found, without a new look. */
    async wrong() {
      const now = await current()
      const row = now && (await saved(now))
      return row && { domain: row.domain, wrong: wrongIn(row) }
    },
  }
}

export type DomainCheck = ReturnType<typeof createDomainCheck>

const wrongIn = ({ result, dismissed }: { result: Result; dismissed: Dismissed }) =>
  domainParts.filter(
    (part) => result[part].state === 'wrong' && dismissed[part] !== markOf(result[part]),
  )

/** Another one for every other result. The order in the database is not the one of the code. */
function markOf(part: DomainPart) {
  const { state, why, name, found, records = [] } = part
  const lines = records.map(({ type, name, value }) => [type, name, value]).sort()
  const text = JSON.stringify([state, why, name, found, lines])
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}
