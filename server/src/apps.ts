import type { Database, Permissions, PluginContext, User } from '@vocator/plugin-kit/server'
import { Router, type RequestHandler } from 'express'
import { sql, type Kysely } from 'kysely'
import { z } from 'zod'
import { changes, record } from './activity.ts'
import { normalRange } from './addresses.ts'
import { giveKey } from './app-keys.ts'
import { fail, isTaken } from './errors.ts'
import { covers, type PermissionGroup } from './permissions.ts'
import { requestDays, type PublicApi } from './public-api.ts'
import { dayIn, startOfDay } from './time-zone.ts'

const Id = z.object({ id: z.uuid() })
const App = z.object({
  name: z.string().trim().min(1).max(100),
  permissions: z.array(z.string().max(200)).max(1000),
  perMinute: z.int().min(1).max(1_000_000),
  /** The last day that it works. */
  lastDay: z.iso.date().nullable(),
  /** Only an administrator sends these. Empty is any address. */
  addresses: z.array(z.string().trim().max(100)).max(200).optional(),
})
const NewKey = z.object({ oldKey: z.enum(['stop', 'day']) })
const Filter = z.object({
  show: z.enum(['errors']).optional(),
  /** The last request that is already on the screen. */
  before: z.string().regex(/^\d{1,18}$/).optional(),
})

const pageSize = 50
/** After so many days without a request, people see that an app is not used. */
const unusedDays = 90
/** For how long the old key goes on, for someone who has to put the new one somewhere first. */
const graceHours = 24

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  confirmChanges: RequestHandler
  groups: PermissionGroup[]
  publicApi: PublicApi
  publicUrl: string
  timeZone: () => Promise<string>
}

/**
 * The routes for the apps that can use the API, at `/auth/api/apps`. Nobody can give an app more than
 * they may do themselves, or get a key of an app that can do more.
 */
export function appsRouter(options: Options) {
  const { db, allow, confirmChanges, groups, publicApi, publicUrl, timeZone } = options
  const router = Router()

  const selectApps = (zone: string) =>
    db
      .selectFrom('apps')
      .leftJoin('users', 'users.id', 'madeBy')
      .select(['apps.id', 'apps.name', 'apps.permissions', 'perMinute', 'addresses', 'expiresAt'])
      .select(['apps.createdAt', 'lastUsedAt'])
      .select(sql<string>`coalesce(users.name, maker_name)`.as('maker'))
      .select(sql<boolean>`made_by is null`.as('makerGone'))
      .select(sql<boolean>`coalesce(expires_at <= now(), false)`.as('expired'))
      .select(
        sql<boolean>`coalesce(last_used_at, apps.created_at)
          < now() - ${unusedDays} * interval '1 day'`.as('unused'),
      )
      .select((row) =>
        row
          .selectFrom('appKeys')
          .select('short')
          .whereRef('appId', '=', 'apps.id')
          .where('stopsAt', 'is', null)
          .as('shortKey'),
      )
      .select((row) =>
        row
          .selectFrom('appKeys')
          .select((old) => old.fn.max('stopsAt').as('stopsAt'))
          .whereRef('appId', '=', 'apps.id')
          .where('stopsAt', '>', new Date())
          .as('oldKeyStopsAt'),
      )
      .$call((query) => ({
        async read(user: User, id?: string) {
          const apps = await query
            .$if(id !== undefined, (one) => one.where('apps.id', '=', id!))
            .orderBy('apps.name')
            .execute()
          return apps.map(({ permissions, addresses, expiresAt, ...app }) => ({
            ...app,
            permissions: Object.keys(permissions),
            lastDay: lastDayOf(expiresAt, zone),
            mayManage: user.may('apps.edit') && mayHave(user, permissions),
            ...(user.admin && { addresses }),
          }))
        },
      }))

  router.get('/', allow('apps.view'), async ({ user }, response) => {
    const zone = await timeZone()
    response.json({
      apps: await selectApps(zone).read(user),
      groups: groupsFor(user),
      today: dayIn(zone, new Date()),
      address: `${publicUrl}/api/v1`,
    })
  })

  router.get('/:id', allow('apps.view'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const zone = await timeZone()
    const [app] = await selectApps(zone).read(request.user, id)
    if (!app) throw noApp()
    response.json({ app, groups: groupsFor(request.user), today: dayIn(zone, new Date()) })
  })

  router.post('/', allow('apps.edit'), confirmChanges, async (request, response) => {
    const { user } = request
    const { addresses, ...sent } = App.parse(request.body)
    const zone = await timeZone()
    const app = await readApp(sent, user, zone)
    const ranges = readAddresses(addresses, user) ?? []
    const made = await db.transaction().execute(async (transaction) => {
      const { id } = await transaction
        .insertInto('apps')
        .values({
          ...{ ...app, addresses: ranges, madeBy: user.id, makerName: user.name },
          warnedDays: daysWarned(app.expiresAt),
          language: request.headers['accept-language']?.slice(0, 100) ?? null,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
        .catch(explain)
      const key = await giveKey(transaction, id)
      await record(transaction, {
        ...{ kind: 'app.made', userId: user.id, address: request.ip },
        subject: { id, name: app.name },
        details: {
          ...{ perMinute: app.perMinute, ...(sent.lastDay && { lastDay: sent.lastDay }) },
          ...app.permissions,
        },
      })
      return { id, key }
    })
    response.status(201).json(made)
  })

  router.put('/:id', allow('apps.edit'), confirmChanges, async (request, response) => {
    const { user } = request
    const { id } = Id.parse(request.params)
    const { addresses, ...sent } = App.parse(request.body)
    const zone = await timeZone()
    const ranges = readAddresses(addresses, user)
    await db.transaction().execute(async (transaction) => {
      const before = await findApp(transaction, id, user)
      const app = await readApp(sent, user, zone, before)
      const isLater = before.expiresAt?.getTime() !== app.expiresAt?.getTime()
      await transaction
        .updateTable('apps')
        .set({
          ...{ ...app, ...(ranges && { addresses: ranges }) },
          ...(isLater && { warnedDays: daysWarned(app.expiresAt) }),
        })
        .where('id', '=', id)
        .execute()
        .catch(explain)
      const flat = ({ name, perMinute, expiresAt, permissions }: typeof app) => ({
        ...{ name, perMinute, lastDay: lastDayOf(expiresAt, zone), ...permissions },
      })
      const details = {
        ...changes(flat(before), flat(app)),
        // Only that it changed, because not everyone who reads the activity log may see addresses here.
        ...(ranges && ranges.join() !== before.addresses.join() && { addresses: ranges.length > 0 }),
      }
      if (!Object.keys(details).length) return
      await record(transaction, {
        ...{ kind: 'app.changed', userId: user.id, address: request.ip, details },
        subject: { id, name: before.name },
      })
    })
    response.json({ id })
  })

  router.post('/:id/key', allow('apps.edit'), confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params)
    const { oldKey } = NewKey.parse(request.body)
    const key = await db.transaction().execute(async (transaction) => {
      const { name } = await findApp(transaction, id, request.user)
      const key = await giveKey(transaction, id, oldKey === 'day' ? graceHours : 0)
      await record(transaction, {
        ...{ kind: 'app.key', userId: request.user.id, address: request.ip },
        ...{ subject: { id, name }, details: { oldKeyStays: oldKey === 'day' } },
      })
      return key
    })
    response.json({ id, key })
  })

  // Also for someone who may do less than the app: it takes rights away, and gives none.
  router.delete('/:id', allow('apps.delete'), confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      const app = await transaction
        .deleteFrom('apps')
        .where('id', '=', id)
        .returning('name')
        .executeTakeFirst()
      if (!app) return
      await record(transaction, {
        ...{ kind: 'app.deleted', userId: request.user.id, address: request.ip },
        subject: { id, name: app.name },
      })
    })
    response.json({ id })
  })

  // What the app asked for. Never what was in it, because that is not kept.
  router.get('/:id/requests', allow('apps.view'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { show, before } = Filter.parse(request.query)
    const rows = await db
      .selectFrom('appRequests')
      .select(['id', 'at', 'request', 'status', 'code', 'milliseconds'])
      .$if(request.user.admin, (query) => query.select('address'))
      .where('appId', '=', id)
      // The command `cleanup:run` deletes older ones, and it can be a while ago that it ran.
      .where('at', '>=', sql<Date>`now() - ${requestDays} * interval '1 day'`)
      .$if(show === 'errors', (query) => query.where(sql<boolean>`status >= 400`))
      .$if(before !== undefined, (query) => query.where('id', '<', before!))
      .orderBy('id', 'desc')
      // One more than fits, to know whether there are older ones.
      .limit(pageSize + 1)
      .execute()
    const known = new Map(publicApi.requests.map((one) => [one.key, one]))
    response.json({
      requests: rows.slice(0, pageSize).map(({ request, ...row }) => {
        const found = request ? known.get(request) : undefined
        return {
          ...row,
          // One of a plugin that is gone only has its key.
          ...{ request: found ? `${found.method} ${found.path}` : request },
        }
      }),
      more: rows.length > pageSize,
      days: requestDays,
    })
  })

  const apiPermissions = new Set(
    groups.flatMap(({ permissions }) => permissions.filter(({ api }) => api).map(({ key }) => key)),
  )

  /** What an app can have, and which of it this person can give. */
  const groupsFor = (user: User) =>
    groups
      .map(({ permissions, ...group }) => ({
        ...group,
        permissions: permissions
          .filter(({ api }) => api)
          // An app is never limited to items of its own, and gets nothing that nobody chose.
          .map(({ needs, api, ...permission }) => ({
            ...{ ...permission, owned: false },
            mayGive: mayHave(user, { [permission.key]: 'all' }),
          })),
      }))
      .filter(({ permissions }) => permissions.length)

  async function readApp(
    { lastDay, permissions: keys, ...app }: Omit<z.infer<typeof App>, 'addresses'>,
    user: User,
    zone: string,
    before?: { permissions: Permissions; expiresAt: Date | null },
  ) {
    const permissions: Permissions = Object.fromEntries(
      keys.toSorted().map((key) => [key, 'all' as const]),
    )
    // One of a plugin that is off for now can stay.
    const isKnown = (key: string) => apiPermissions.has(key) || before?.permissions[key]
    if (!keys.every(isKnown)) throw fail(400, 'An app cannot have this permission.', 'check-input')
    if (!mayHave(user, permissions)) throw tooHigh()
    const isSame = lastDay === lastDayOf(before?.expiresAt ?? null, zone)
    if (lastDay && !isSame && lastDay < dayIn(zone, new Date())) {
      throw fail(400, 'This day is in the past.', 'day-past')
    }
    const next = lastDay && Temporal.PlainDate.from(lastDay).add({ days: 1 }).toString()
    return { ...app, permissions, expiresAt: next ? startOfDay(zone, next) : null }
  }

  return router
}

/** The names of the apps that someone made, for when they are deleted. The apps stay. */
export const appsOf = (db: Kysely<Database>, userId: string) =>
  db.selectFrom('apps').select(['id', 'name']).where('madeBy', '=', userId).orderBy('name').execute()

/** Whether someone may do everything that an app with these permissions can do. */
const mayHave = (user: User, permissions: Permissions) =>
  covers(user, { id: '', admin: false, permissions })

async function findApp(transaction: Kysely<Database>, id: string, user: User) {
  const app = await transaction
    .selectFrom('apps')
    .select(['name', 'permissions', 'perMinute', 'addresses', 'expiresAt'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!app) throw noApp()
  if (!mayHave(user, app.permissions)) throw tooHigh()
  return app
}

function readAddresses(addresses: string[] | undefined, user: User) {
  if (!addresses) return undefined
  if (!user.admin) throw fail(403, 'Only administrators can do this.', 'not-allowed')
  return [...new Set(addresses.map(normalRange))]
}

/** An app stops when a day begins, so its last day is the one before. */
const lastDayOf = (expiresAt: Date | null, zone: string) =>
  expiresAt && dayIn(zone, new Date(expiresAt.getTime() - 1))

/** The days before the end that an email goes out. */
export const warnings = [14, 1]

/** Someone who chooses a day that is close by needs no email about it. */
function daysWarned(expiresAt: Date | null) {
  if (!expiresAt) return null
  const days = (expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)
  return warnings.findLast((warning) => days <= warning) ?? null
}

const noApp = () => fail(404, 'This app does not exist.', 'no-app')
const tooHigh = () => fail(403, 'This app can do more than you.', 'app-too-high')

function explain(error: unknown): never {
  if (isTaken(error)) throw fail(409, 'There is already an app with this name.', 'app-name-taken')
  throw error
}
