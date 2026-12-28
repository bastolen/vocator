import { isDeepStrictEqual } from 'node:util'
import { emails } from '@vocator/emails'
import type { Database, PluginContext } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { record } from './activity.ts'
import type { Auth } from './auth.ts'
import { lastReports, remember, type ReportAddress } from './mail-reports.ts'
import type { DomainCheck } from './domain-check.ts'
import { mayEmail } from './email-limits.ts'
import { Following, type EmailFollowing } from './email-following.ts'
import { Pace, type openPace } from './email-pace.ts'
import { fail } from './errors.ts'
import { readSender, writeSender, type MailSettings } from './mail.ts'
import { changedMeanwhile, check, inEnv as fromEnv, namesOf } from './settings.ts'

const Change = z.object({
  service: z.string(),
  /** What someone typed for this service, which knows itself what to expect. */
  typed: z.unknown(),
  sender: z.object({ name: z.string().trim().max(100), address: z.string().trim() }).optional(),
  /** Of the settings that they saw. */
  version: z.int(),
})

const ChangeFollowing = z.object({
  /** How opens count, unless an email says something else. */
  opens: Following.opens,
  /** Whether clicks count in new emails. */
  clicks: Following.clicks,
  /** Of the settings that they saw. */
  versions: z.object({ opens: z.int(), clicks: z.int() }),
})

const ChangePace = z.object({
  perSecond: z.string(),
  /** Of the setting that they saw. */
  version: z.int(),
})

interface Options {
  db: Kysely<Database>
  auth: Auth
  allow: PluginContext['allow']
  settings: MailSettings
  pace: ReturnType<typeof openPace>
  following: EmailFollowing
  reportAddress: ReportAddress
  domains: Pick<DomainCheck, 'forget' | 'router'>
}

/** The routes for how Vocator sends email, at `/auth/api/mail`. */
export function mailRouter(options: Options) {
  const { db, auth, allow, settings, pace, following, reportAddress, domains } = options
  const router = Router()
  router.use('/domain', domains.router)
  const { sender, chosen, ways } = settings

  router.get('/', allow('mail.view'), async (request, response) => {
    const { version, values } = await sender.saved()
    const { id, way } = await settings.current()
    const inEnv = settings.inEnv()
    const heard = await lastReports(db)
    // Whoever has the address can report anything, so it is only for who may set it up.
    const mayEdit = request.user.may('mail.edit')
    const services = await Promise.all(
      ways.map(async ({ service, store }) => {
        const { settings, describe, id, title, titles, description, descriptions, fields } = service
        const saved = inEnv ? store.env : (await store.saved()).values
        return {
          ...{ id, title, titles, description, descriptions },
          fields,
          saved: saved && describe(saved),
          env: namesOf(settings),
          ...(service.reports && {
            reports: {
              steps: service.reports.steps,
              stepsIn: service.reports.stepsIn,
              canTurnOn: Boolean(service.reports.turnOn),
              address: mayEdit ? await reportAddress.of(db, id) : null,
              turnedOnAt: heard.get(id)?.turnedOnAt ?? null,
              heardAt: heard.get(id)?.heardAt ?? null,
            },
          }),
        }
      }),
    )
    response.json({
      version,
      inEnv: Boolean(inEnv),
      senderInEnv: Boolean(sender.env),
      service: id,
      services,
      // Something is saved, but its secret is not in SECRET any more.
      broken: Boolean(!inEnv && (await way?.store.saved())?.broken),
      // The plugin that sent the emails is not there any more, or did not start.
      gone: !way,
      sender: sender.env?.from ?? values?.from,
      // Where the test email goes.
      to: request.user.email,
      pace: {
        perSecond: await pace.current(),
        version: (await pace.saved()).version,
        inEnv: Boolean(pace.env),
      },
      following: await readFollowing(),
    })
  })

  /** How many emails go out in a second. Nothing about it can be wrong, so there is no test email. */
  router.put('/pace', allow('mail.edit'), async (request, response) => {
    const { perSecond, version } = ChangePace.parse(request.body)
    if (pace.env) throw fromEnv()
    const { data: to, error } = Pace.safeParse(perSecond)
    if (error) throw fail(400, `The number ${error.issues[0]!.message}.`, 'bad-pace')
    const from = await pace.current()
    if (from !== to) {
      await db.transaction().execute(async (transaction) => {
        await pace.save(transaction, { perSecond: String(to) }, version)
        const { id: userId } = request.user
        await record(transaction, {
          ...{ kind: 'mail.pace', userId, address: request.ip },
          details: { from: String(from), to: String(to) },
        })
      })
    }
    response.json({})
  })

  /** Tells the mail service where its reports go. */
  router.post('/reports', allow('mail.edit'), async (request, response) => {
    const now = await settings.find()
    const turnOn = now?.service.reports?.turnOn
    if (!now || !turnOn) throw fail(409, 'This service has no reports to turn on.', 'no-reports')
    const address = await reportAddress.of(db, now.service.id)
    if (!address.startsWith('https:')) {
      throw fail(409, 'Reports need an address with https.', 'reports-need-https')
    }
    try {
      await turnOn(now.values as Record<string, string>, address)
    } catch (error) {
      if ((error as { problem?: string }).problem === 'taken') {
        throw fail(409, 'The service sends its reports to something else.', 'reports-taken')
      }
      const problem = now.service.problemOf(error)
      console.warn(`The reports could not be turned on: ${problem}.`)
      throw fail(400, 'The reports could not be turned on.', `reports-${problem}`)
    }
    await remember(db, now.service.id, { turnedOnAt: new Date() })
    await record(db, {
      ...{ kind: 'mail.reports', userId: request.user.id, address: request.ip },
    })
    response.json({})
  })

  async function readFollowing() {
    const { opens, clicks } = await following.current()
    return {
      ...{ opens, clicks: clicks ? ('on' as const) : ('off' as const) },
      versions: {
        opens: (await following.opens.saved()).version,
        clicks: (await following.clicks.saved()).version,
      },
      inEnv: { opens: Boolean(following.opens.env), clicks: Boolean(following.clicks.env) },
    }
  }

  /** What counts in emails. What is in .env stays as it is there. */
  router.put('/following', allow('mail.edit'), async (request, response) => {
    const { versions, ...wanted } = ChangeFollowing.parse(request.body)
    const now = await readFollowing()
    const keys = (['opens', 'clicks'] as const).filter((key) => wanted[key] !== now[key])
    if (keys.some((key) => now.inEnv[key])) throw fromEnv()
    await db.transaction().execute(async (transaction) => {
      for (const key of keys) {
        await following[key].save(transaction, { way: wanted[key] }, versions[key])
        await record(transaction, {
          ...{ kind: 'mail.following', userId: request.user.id, address: request.ip },
          details: { what: key, from: now[key], to: wanted[key] },
        })
      }
    })
    response.json({})
  })

  /** Saves only what works: first it sends an email with exactly these settings, when they are new. */
  router.put('/', allow('mail.edit'), auth.confirmChanges, async (request, response) => {
    const change = Change.parse(request.body)
    const { service, store, texts, from } = await readChange(change)
    const { version, values } = await sender.saved()
    // Saving checks this too. Here it is so nobody gets an email that says that it is saved.
    if (change.version !== version) throw changedMeanwhile()
    const typed = check(service.settings, texts)
    const now = await settings.find()
    // Someone already got a test email of these, so there is nothing to test or save.
    if (now && isDeepStrictEqual(now, { service, values: typed, from })) {
      return void response.json({})
    }
    const { id: userId, name, email: to } = request.user
    if (!(await mayEmail(db, userId, 'test'))) {
      throw fail(429, 'Too many tests. Wait an hour.', 'too-many-tests')
    }
    const mail = await emails(request.headers['accept-language']).test({ name })
    try {
      await service.send(typed, { ...mail, to, from })
    } catch (error) {
      const problem = service.problemOf(error)
      // Only the kind, because the answer of the server can say things that are nobody's business.
      console.warn(`A test email could not be sent: ${problem}.`)
      throw fail(400, 'The test email could not be sent.', `mail-${problem}`)
    }
    // Kept for when it is not in .env any more. The one from there was in the test too.
    const kept = sender.env ? (values?.from ?? from) : from
    await db.transaction().execute(async (transaction) => {
      // The sender goes first: its version is the one of this whole page.
      await sender.save(transaction, { from: writeSender(kept) }, change.version)
      await store.save(transaction, texts)
      await chosen.save(transaction, { id: service.id })
      await record(transaction, { kind: 'mail.changed', userId, address: request.ip })
    })
    await domains.forget()
    response.json({ to })
  })

  /** The settings of what someone typed, with the saved password when they left it empty. */
  async function readChange({ service: id, typed, sender: other }: z.output<typeof Change>) {
    if (settings.inEnv()) throw fromEnv()
    const way = ways.find(({ service }) => service.id === id)
    if (!way) throw fail(400, 'Vocator cannot send email in this way.', 'check-input')
    const { service, store } = way
    const texts = service.complete(typed, (await store.saved()).values)
    if (sender.env) return { service, store, texts, from: sender.env.from }
    const from = other && readSender(other)
    if (!from) throw fail(400, 'This is not an email address.', 'bad-sender')
    return { service, store, texts, from }
  }

  return router
}
