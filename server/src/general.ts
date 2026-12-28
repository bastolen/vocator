import type { Database, PluginContext } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { record, type Kind } from './activity.ts'
import { Country, type openCountry } from './default-country.ts'
import { countries } from './fuzzy.ts'
import { inEnv } from './settings.ts'
import { TimeZone, type openTimeZone } from './time-zone.ts'

/** What someone chose, and the version of the setting that they saw. */
const changed = (value: z.ZodType<string, string>) =>
  z.object({ value, version: z.int() }).optional()
const Change = z.object({ timeZone: changed(TimeZone), country: changed(Country) })

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  timeZone: ReturnType<typeof openTimeZone>
  country: ReturnType<typeof openCountry>
  /** Looks for duplicates right away, when that is little work. */
  checkFew: () => Promise<void>
}

/** The routes for the general settings, at `/auth/api/general`. */
export function generalRouter({ db, allow, timeZone, country, checkFew }: Options) {
  const router = Router()

  /** One of them can be in .env, and the other one not. */
  const read = async (group: typeof timeZone | typeof country) => ({
    value: (await group.current()) ?? '',
    version: (await group.saved()).version,
    inEnv: Boolean(group.env),
  })

  router.get('/', allow('general.view'), async (_request, response) => {
    response.json({ timeZone: await read(timeZone), country: await read(country), countries })
  })

  router.put('/', allow('general.edit'), async (request, response) => {
    const { timeZone: zone, country: land } = Change.parse(request.body)
    if ((zone && timeZone.env) || (land && country.env)) throw inEnv()
    const before = { zone: await timeZone.current(), land: (await country.current()) ?? '' }
    await db.transaction().execute(async (transaction) => {
      const write = async (kind: Kind, from: string, to: string) => {
        if (from === to) return
        const entry = { kind, userId: request.user.id, address: request.ip }
        await record(transaction, { ...entry, details: { from, to } })
      }
      if (zone) {
        await timeZone.save(transaction, { timeZone: zone.value }, zone.version)
        await write('general.time-zone', before.zone, zone.value)
      }
      if (land) {
        await country.save(transaction, { country: land.value }, land.version)
        await write('general.country', before.land, land.value)
      }
    })
    if (land) await checkFew()
    response.json({})
  })

  return router
}
