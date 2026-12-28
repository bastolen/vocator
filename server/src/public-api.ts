import { createHash } from 'node:crypto'
import type {
  ApiApp,
  ApiRequest,
  ApiSchema,
  Database,
  Permissions,
  User,
} from '@vocator/plugin-kit/server'
import express, { Router, type ErrorRequestHandler, type Request, type Response } from 'express'
import { sql, type Generated, type Kysely, type SqlBool } from 'kysely'
import { rangesCover } from './addresses.ts'
import { refuse, sendProblem, type FieldError } from './api-errors.ts'
import { describeApi } from './api-document.ts'
import { apiTools } from './api-request.ts'
import { coreRequests } from './api-requests.ts'
import { hashToken } from './app-keys.ts'
import { readFields } from './contact-fields.ts'
import { hasReached } from './guards.ts'
import { createUser, type PermissionGroup } from './permissions.ts'
import { isSafe, trustProxy } from './visitor.ts'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    apps: {
      id: Generated<string>
      name: string
      permissions: Permissions
      perMinute: Generated<number>
      addresses: Generated<string[]>
      expiresAt: Date | null
      warnedDays: number | null
      madeBy: string | null
      makerName: string
      language: string | null
      createdAt: Generated<Date>
      lastUsedAt: Date | null
      /** An API key, or OAuth: for a `user`, or as a `system` without one. */
      access: Generated<'key' | 'user' | 'system'>
      /** Where a user goes back to, with OAuth. */
      returnAddresses: Generated<string[]>
      hasSecret: Generated<boolean>
    }
    appKeys: {
      hash: string
      appId: string
      short: string
      createdAt: Generated<Date>
      stopsAt: Date | null
    }
    /** The roles that an app can give to users. */
    appRoles: { appId: string; roleId: string }
    appCounts: { appId: string; minute: Date; requests: number }
    wrongKeys: { address: string; since: Date; tries: number; blockedUntil: Date | null }
    appRequests: {
      id: Generated<string>
      appId: string
      at: Generated<Date>
      request: string | null
      status: number
      code: string | null
      milliseconds: number
      address: string | null
    }
    appAnswers: {
      appId: string
      code: string
      request: string
      content: string
      status: number | null
      answer: unknown
      createdAt: Generated<Date>
    }
  }
}

/** A request with the name of who added it. */
export interface KnownRequest extends ApiRequest {
  /** Such as `app.read`, or `hello:greetings.list` for one of a plugin. */
  key: string
  /** The whole path, after `/api/v1`. */
  path: string
  plugin?: { title: string }
}

/** From one address, before it has to wait. A key cannot be guessed, but trying costs work. */
const wrongKeys = { tries: 20, minutes: 5, wait: 15 }

export type PublicApi = ReturnType<typeof createPublicApi>

interface Options extends NonNullable<Parameters<typeof apiTools>[0]> {
  db: Kysely<Database>
  groups: PermissionGroup[]
  publicUrl: string
}

/**
 * Everything under `/api/v1`, for apps with a key. The requests of Vocator itself are in
 * api-requests.ts, and plugins add theirs in the same way.
 */
export function createPublicApi({ db, groups, publicUrl, ...parts }: Options) {
  const requests: KnownRequest[] = []
  const router = Router({ caseSensitive: true })
  const routes = Router({ caseSensitive: true })

  /** Throws when a request is not right, so whoever wrote it notices when Vocator starts. */
  function add(key: string, request: ApiRequest, plugin?: { id: string; title: string }) {
    const { method, params } = request
    if (!/^[a-z][a-z0-9.-]{0,99}$/.test(key)) throw new Error(`"${key}" cannot be the key of a request.`)
    if (!/^(\/([a-z0-9][a-z0-9.-]*|\{[a-z]\w*\}))+$/i.test(request.path)) {
      throw new Error(`"${request.path}" cannot be the path of a request.`)
    }
    if (!request.title || !request.description) {
      throw new Error(`The request "${key}" needs a title and a description.`)
    }
    if (request.onlyReads && method !== 'POST') {
      throw new Error(`Only a POST needs "onlyReads", not the request "${key}".`)
    }
    if (method === 'GET' && request.body) throw new Error(`The request "${key}" cannot have a body.`)
    if (request.path.includes('{') && !params) {
      throw new Error(`The request "${key}" has no "params" for its path.`)
    }
    for (const wanted of permissionsOf(request)) {
      const known = groups
        .flatMap(({ permissions }) => permissions)
        .find((one) => one.key === wanted)
      if (!known) throw new Error(`The permission "${wanted}" does not exist.`)
      if (!known.api) {
        throw new Error(`Apps cannot have the permission "${wanted}". Give it "api": true.`)
      }
    }
    const added: KnownRequest = {
      ...request,
      key: plugin ? `${plugin.id}:${key}` : key,
      path: plugin ? `/plugins/${plugin.id}${request.path}` : request.path,
      ...(plugin && { plugin: { title: plugin.title } }),
    }
    const twin = requests.some(
      (other) =>
        other.key === added.key ||
        (other.method === method && shape(other.path) === shape(added.path)),
    )
    if (twin) throw new Error(`The request "${key}" is there twice.`)
    requests.push(added)
  }

  /** Takes the requests of a plugin away, because it did not start. */
  function removePlugin(id: string) {
    const kept = requests.filter(({ key }) => !key.startsWith(`${id}:`))
    requests.splice(0, requests.length, ...kept)
  }

  /** Opens the requests. After this, none can be added. */
  function open() {
    for (const request of requests) {
      const handlers = [
        ...(request.body ? [express.json({ limit: '1mb', type: isJson })] : []),
        (call: Request, response: Response) => answer(request, call, response),
      ]
      routes[lower(request.method)](expressPath(request.path), (call, response, next) => {
        response.locals.request = request.key
        const { may, user } = response.locals.app as ApiApp
        const missing = permissionsOf(request).find((permission) => !may(permission))
        if (missing) {
          const who = user ? 'Both the app and the user need' : 'The app needs'
          throw refuse('not-allowed', {
            detail: `${who} the permission "${missing}" for this request.`,
          })
        }
        if (request.body && !isJson(call)) throw refuse('not-json')
        next()
      }, ...handlers)
    }
    for (const [path, same] of Map.groupBy(requests, ({ path }) => shape(path))) {
      const allow = same.map(({ method }) => method).join(', ')
      routes.all(path, () => {
        throw refuse('method-not-allowed', { allow })
      })
    }
  }

  async function answer(request: KnownRequest, call: Request, response: Response) {
    const app = response.locals.app as ApiApp
    const input = {
      params: await validate(request.params, call.params, 'path'),
      query: await validate(request.query, { ...call.query }),
      body: await validate(request.body, call.body),
    }
    const later: (() => Promise<unknown>)[] = []
    const afterwards = (work: () => Promise<unknown>) => void later.push(work)
    const finish = async (done: Parameters<typeof send>[1]) => {
      for (const work of later) {
        await work().catch((error) => console.error(`After ${request.key}:`, error))
      }
      send(response, done)
    }
    /** What is not in the schema of the answer never leaves Vocator. */
    const run = async (from: Kysely<Database>) => {
      const result = await request.run({ app, ...input, db: from, address: call.ip, afterwards })
      checkReach(request, app)
      if (!request.answer) return { status: 204 }
      const checked = await readWith(request.answer, result)
      if (checked.issues) {
        throw new Error(
          `The answer of ${request.key} does not fit: ${JSON.stringify(checked.issues.map(toFieldError))}`,
        )
      }
      return { status: statusOf(request), answer: checked.value }
    }
    if (!changes(request)) return finish(await run(db))
    const code = call.get('Idempotency-Key')
    if (code !== undefined && !/^[\x20-\x7e]{1,200}$/.test(code)) throw refuse('idempotency-key')
    const done = await db.transaction().execute(async (transaction) => {
      if (code === undefined) return { ...(await run(transaction)), again: false }
      const mine = {
        appId: app.id,
        // Two users of the same app never get each other's answers.
        code: hash(app.user ? `${app.user.id} ${code}` : code),
        request: request.key,
        content: hash(JSON.stringify([call.params, call.query, call.body ?? null])),
      }
      // When the same request is busy, this waits until that one is done.
      const { numInsertedOrUpdatedRows: added } = await transaction
        .insertInto('appAnswers')
        .values({ ...mine, answer: null, status: null })
        .onConflict((conflict) =>
          conflict
            .columns(['appId', 'code'])
            .doUpdateSet({ ...mine, answer: null, status: null, createdAt: sql`now()` })
            .where('appAnswers.createdAt', '<', sql<Date>`now() - interval '24 hours'`),
        )
        .executeTakeFirstOrThrow()
      const own = transaction.selectFrom('appAnswers').where('appId', '=', app.id)
      if (!added) {
        const earlier = await own
          .selectAll()
          .where('code', '=', mine.code)
          .executeTakeFirstOrThrow()
        if (earlier.request !== mine.request || earlier.content !== mine.content) {
          throw refuse('idempotency-key-used')
        }
        return { status: earlier.status!, answer: earlier.answer, again: true }
      }
      const result = await run(transaction)
      await transaction
        .updateTable('appAnswers')
        .set({
          status: result.status,
          answer: 'answer' in result ? sql`${JSON.stringify(result.answer)}::jsonb` : null,
        })
        .where('appId', '=', app.id)
        .where('code', '=', mine.code)
        .execute()
      return { ...result, again: false }
    })
    if (done.again) response.set('Idempotency-Replayed', 'true')
    await finish(done)
  }

  const owned = new Set(
    groups.flatMap(({ permissions }) => permissions.filter(({ owned }) => owned).map(({ key }) => key)),
  )

  /**
   * An answer without `app.reach` could show or change the items of others. This is an error in the
   * code, and it undoes what the request changed.
   */
  function checkReach(request: KnownRequest, { user }: ApiApp) {
    if (!user || request.reach === false) return
    const forgotten = permissionsOf(request).find(
      (key) => owned.has(key) && user.permissions[key] !== 'all' && !hasReached(user, key),
    )
    if (!forgotten) return
    throw new Error(
      `${request.key} answered without app.reach('${forgotten}', …) in a query, so it could show the items of others. For an answer without such items, give the request "reach: false".`,
    )
  }

  const handleError: ErrorRequestHandler = (error, _call, response, next) => {
    if (response.headersSent) return next(error)
    const { code, status } = sendProblem(response, explain(error))
    Object.assign(response.locals, { code, problem: status === 500 ? error.message : code })
  }

  router.use(async (call, response, next) => {
    const counts = !requests.some((request) => request.unlimited && isFor(request, call))
    await letIn(db, call, response, { publicUrl, counts })
    next()
  })
  router.use(routes)
  router.use(() => {
    throw refuse('not-found')
  })
  router.use(handleError)

  const document = async () =>
    describeApi(requests, { groups, publicUrl, fields: await readFields(db) })
  const tools = apiTools({ publicUrl, ...parts })
  for (const [key, request] of Object.entries(coreRequests(tools, document))) add(key, request)
  return { router, add, removePlugin, open, requests, document }
}

/** Finds the app of the key, counts the request, and throws when the app cannot go on. */
async function letIn(
  db: Kysely<Database>,
  call: Request,
  response: Response,
  { publicUrl, counts }: { publicUrl: string; counts: boolean },
) {
  const started = performance.now()
  if (!isSafe(call, publicUrl)) throw refuse('https-needed')
  const key = call.get('Authorization')?.match(/^Bearer +(\S+) *$/i)?.[1]
  if (!key) throw refuse('key-missing')

  const from = groupOf(call.ip)
  const { rows } = await sql<{
    wait: number | null
    id: string | null
    name: string
    permissions: Permissions
    perMinute: number
    addresses: string[]
    expired: boolean
    unseen: boolean
    tokenKnown: boolean
    tokenEnded: boolean
    user: PersonOfToken | null
  }>`
    select
      (select ceil(extract(epoch from blocked_until - now()))::int from wrong_keys
        where address = ${from ?? ''} and blocked_until > now()) as wait,
      apps.id, apps.name, apps.permissions, per_minute, addresses,
      coalesce(apps.expires_at <= now(), false) as expired,
      coalesce(apps.last_used_at < now() - interval '1 minute', true) as unseen,
      token.token is not null as token_known,
      coalesce(token.expires_at <= now(), false) as token_ended,
      to_jsonb(person) as user
    from (select ${hashToken(key)} as hash) sent
    left join app_keys on app_keys.hash = sent.hash and (stops_at is null or stops_at > now())
    left join oauth_access_tokens as token on token.token = sent.hash
    left join lateral (
      select users.id, users.name, email, role_id, roles.name as role, admin,
        roles.permissions as may,
        coalesce(consent.last_used_at < now() - interval '1 minute', true) as unseen
      from users
      join roles on roles.id = role_id
      -- Someone can disconnect the app, or be switched off.
      join oauth_consents as consent on consent.user_id = users.id and consent.client_id = token.client_id
      where users.id = token.user_id and active
    ) person on true
    -- The secret of an app with OAuth is no key, and one that acts for a user does nothing without them.
    left join apps on case access
      when 'key' then apps.id = app_id
      when 'system' then apps.id = token.client_id
      else apps.id = token.client_id and person.id is not null end`.execute(db)
  const { wait, id, expired, unseen, permissions, perMinute, addresses, name } = rows[0]!
  const { tokenKnown, tokenEnded, user: person } = rows[0]!
  if (wait) throw refuse('too-many-wrong-keys', { wait })
  if (!id) {
    // A user disconnected the app, and it did not know that yet. That is no guess.
    if (from && !tokenKnown) await countWrongKey(db, from)
    throw refuse('key-unknown')
  }

  response.locals.app = person
    ? appFor(person, { id, name, permissions })
    : ({
        ...{ id, name, permissions: Object.keys(permissions) },
        may: (permission) => Object.hasOwn(permissions, permission),
        reach: () => sql<SqlBool>`true`,
      } satisfies ApiApp)
  const { requests, left } = counts ? await count(db, id) : { requests: 0, left: 0 }
  // After the limit, one line for each minute says enough. The rest would only fill up the log.
  if (requests <= perMinute + 1) {
    response.once('close', () => {
      const { request = null, code = null } = response.locals
      const line = { appId: id, request, code, address: call.ip ?? null }
      // The app does not wait for this.
      db.insertInto('appRequests')
        .values({
          ...line,
          // Whoever sent it can be gone before there is an answer.
          status: response.headersSent ? response.statusCode : 499,
          milliseconds: Math.round(performance.now() - started),
        })
        .execute()
        .catch((error) => console.error('Could not write in the log of an app.', error))
    })
  }
  if (requests > perMinute) throw refuse('too-many-requests', { wait: left })
  if (unseen) {
    await sql`
      update apps set last_used_at = now()
      where id = ${id} and coalesce(last_used_at < now() - interval '1 minute', true)`.execute(db)
  }
  if (person?.unseen) {
    await sql`
      update oauth_consents set last_used_at = now()
      where client_id = ${id} and user_id = ${person.id}`.execute(db)
  }
  if (expired) throw refuse('app-expired')
  if (tokenEnded) throw refuse('token-ended')
  if (addresses.length && !rangesCover(addresses, call.ip)) throw refuse('address-refused')
}

interface PersonOfToken extends Pick<User, 'id' | 'name' | 'email' | 'roleId' | 'role' | 'admin'> {
  /** What their role may do. */
  may: Permissions
  unseen: boolean
}

/** An app that acts for a user may do what both of them may do now. */
function appFor(
  { may, admin, unseen, ...person }: PersonOfToken,
  { id, name, permissions }: { id: string; name: string; permissions: Permissions },
): ApiApp {
  const both: Permissions = {}
  for (const key of Object.keys(permissions)) {
    const reach = admin ? 'all' : may[key]
    if (reach) both[key] = reach
  }
  const user = createUser({ ...person, admin: false, permissions: both })
  return { id, name, user, permissions: Object.keys(both), may: user.may, reach: user.reach }
}

/** Counts the request in this minute, also when several copies of Vocator run. */
async function count(db: Kysely<Database>, appId: string) {
  const { rows } = await sql<{ requests: number; left: number }>`
    insert into app_counts as counted (app_id, minute, requests)
    values (${appId}, date_trunc('minute', clock_timestamp()), 1)
    on conflict (app_id) do update set
      requests = case when counted.minute >= excluded.minute then counted.requests + 1 else 1 end,
      minute = greatest(counted.minute, excluded.minute)
    returning requests,
      greatest(1, ceil(extract(epoch from minute + interval '1 minute' - clock_timestamp())))::int
        as left`.execute(db)
  return rows[0]!
}

async function countWrongKey(db: Kysely<Database>, address: string) {
  const { tries, minutes, wait } = wrongKeys
  const isNew = sql`tried.since < now() - ${minutes} * interval '1 minute'`
  await sql`
    insert into wrong_keys as tried (address, since, tries) values (${address}, now(), 1)
    on conflict (address) do update set
      tries = case when ${isNew} then 1 else tried.tries + 1 end,
      since = case when ${isNew} then now() else tried.since end,
      blocked_until = case when not ${isNew} and tried.tries + 1 >= ${tries}
        then now() + ${wait} * interval '1 minute' end`.execute(db)
}

/**
 * What counts as one visitor. With IPv6, someone has a whole /64 for themselves. Nothing for an address
 * of this network: that can be the web server in front of Vocator, and then it is everyone at once.
 */
export function groupOf(address: string | undefined) {
  if (!address || trustProxy(address, 0)) return undefined
  if (!address.includes(':')) return address
  const [start = '', end = ''] = address.split('::')
  const first = start.split(':').filter(Boolean)
  const last = end.split(':').filter(Boolean)
  const zeros = address.includes('::') ? 8 - first.length - last.length : 0
  return `${[...first, ...Array<string>(zeros).fill('0'), ...last].slice(0, 4).join(':')}::/64`
}

/** Deletes what the API does not keep: requests after 7 days, answers after one, and old keys. */
export async function forgetRequests(db: Kysely<Database>) {
  await sql`delete from app_keys where stops_at < now()`.execute(db)
  await sql`delete from wrong_keys where greatest(blocked_until, since) < now() - interval '1 day'`.execute(db)
  // In parts, because there can be millions. One long delete would hold up the rest of the database.
  const parts = [
    sql`delete from app_answers where ctid = any(array(
      select ctid from app_answers where created_at < now() - interval '24 hours' limit 10000))`,
    sql`delete from app_requests where ctid = any(array(
      select ctid from app_requests where at < now() - ${requestDays} * interval '1 day' limit 10000))`,
  ]
  for (const part of parts) while ((await part.execute(db)).numAffectedRows) continue
}

/** For so many days, people can see what an app asked for. */
export const requestDays = 7

/** Whether it can change something, so it needs a transaction and can have an Idempotency-Key. */
export const changes = ({ method, onlyReads }: ApiRequest) => method !== 'GET' && !onlyReads

/** All the permissions that an app needs for it. */
export const permissionsOf = ({ permission }: Pick<ApiRequest, 'permission'>) =>
  permission === null ? [] : [permission].flat()

export const statusOf = (request: ApiRequest) =>
  request.answer
    ? (request.status ?? (request.method === 'POST' && changes(request) ? 201 : 200))
    : 204

/** Two paths with the same one are the same address, whatever the names between { and } are. */
function shape(path: string) {
  let count = 0
  return path.replace(/\{\w+\}/g, () => `:part${count++}`)
}
/** Whether a call is for this request, before the router looks at it. */
function isFor({ method, path }: KnownRequest, call: Request) {
  const parts = path.split('/')
  const sent = call.path.replace(/\/$/, '').split('/')
  const fits = parts.every((part, index) => (part.startsWith('{') ? sent[index] : part === sent[index]))
  return method === call.method && parts.length === sent.length && fits
}
const expressPath = (path: string) => path.replace(/\{(\w+)\}/g, ':$1')
const lower = (method: ApiRequest['method']) =>
  method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete'
const hash = (text: string) => createHash('sha256').update(text).digest('base64url')
const isJson = (call: { headers: { 'content-type'?: string } }) =>
  /^application\/json *(;|$)/i.test(call.headers['content-type'] ?? '')

function send(response: Response, { status, answer }: { status: number; answer?: unknown }) {
  response.status(status)
  if (status === 204) response.end()
  else response.json(answer)
}

interface Issue {
  message: string
  path?: readonly (PropertyKey | { key: PropertyKey })[]
}
type Checked = { value: unknown; issues?: undefined } | { issues: readonly Issue[] }

const readWith = async (schema: ApiSchema, value: unknown) =>
  (await schema['~standard'].validate(value)) as Checked

async function validate(schema: ApiSchema | undefined, value: unknown, place?: 'path') {
  if (!schema) return undefined
  const checked = await readWith(schema, value)
  if (!checked.issues) return checked.value
  // A wrong ID in the path is an address where nothing is.
  if (place === 'path') throw refuse('not-found')
  throw refuse('check-input', { errors: checked.issues.map(toFieldError) })
}

const toFieldError = ({ path = [], message }: Issue): FieldError => ({
  field: path.map((part) => String(typeof part === 'object' ? part.key : part)).join('.'),
  message,
})

/** Mistakes that Express and Zod find themselves. */
function explain(error: any) {
  if (error?.name === 'ZodError') {
    return refuse('check-input', { errors: error.issues.map(toFieldError) })
  }
  if (error?.type === 'entity.too.large') return refuse('too-large')
  if (error?.type === 'entity.parse.failed') return refuse('bad-json')
  if (error?.type === 'charset.unsupported' || error?.type === 'encoding.unsupported') {
    return refuse('not-json')
  }
  // An address such as /%ff.
  if (error instanceof URIError) return refuse('not-found')
  return error
}
