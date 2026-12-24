import { isDeepStrictEqual } from 'node:util'
import { emails } from '@vocator/emails'
import type { Database, PluginContext } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { record } from './activity.ts'
import type { Auth } from './auth.ts'
import { mayEmail } from './email-limits.ts'
import { fail } from './errors.ts'
import { readSender, writeSender, type MailSettings } from './mail.ts'
import { changedMeanwhile, check, inEnv, namesOf } from './settings.ts'

const Change = z.object({
  service: z.string(),
  /** What someone typed for this service, which knows itself what to expect. */
  typed: z.unknown(),
  sender: z.object({ name: z.string().trim().max(100), address: z.string().trim() }).optional(),
  /** Of the settings that they saw. */
  version: z.int(),
})

interface Options {
  db: Kysely<Database>
  auth: Auth
  allow: PluginContext['allow']
  settings: MailSettings
}

/** The routes for how Vocator sends email, at `/auth/api/mail`. */
export function mailRouter({ db, auth, allow, settings }: Options) {
  const router = Router()
  const { sender, chosen, ways } = settings

  router.get('/', allow('mail.view'), async (request, response) => {
    const { version, values } = await sender.saved()
    const { id, way } = await settings.current()
    const inEnv = settings.inEnv()
    const services = await Promise.all(
      ways.map(async ({ service, store }) => {
        const { settings, describe, id, title, titles, description, descriptions, fields } = service
        const saved = inEnv ? store.env : (await store.saved()).values
        return {
          ...{ id, title, titles, description, descriptions },
          fields,
          saved: saved && describe(saved),
          env: namesOf(settings),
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
    })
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
    response.json({ to })
  })

  /** The settings of what someone typed, with the saved password when they left it empty. */
  async function readChange({ service: id, typed, sender: other }: z.output<typeof Change>) {
    if (settings.inEnv()) throw inEnv()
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
