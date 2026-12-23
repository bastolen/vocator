import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { emails } from '@vocator/emails'
import type { Database } from '@vocator/plugin-kit/server'
import { betterAuth, getCurrentAdapter, type BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api'
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node'
import type { Request, RequestHandler, Response } from 'express'
import { sql, type Kysely } from 'kysely'
import { z } from 'zod'
import { changes, record, toRow, type Entry } from './activity.ts'
import { countAttempt, forgetAttempts, secondsToWait } from './attempts.ts'
import { emailTaken, fail, isTaken } from './errors.ts'
import { countFailure } from './failures.ts'
import type { SendMail } from './mail.ts'
import { hashPassword, createVerifyPassword } from './passwords.ts'
import { createUser } from './permissions.ts'

const hour = 60 * 60
const day = 24 * hour

export const Name = z.string().trim().min(1).max(200)
export const Email = z.string().trim().toLowerCase().pipe(z.email())
/** The same lengths as in `NewPasswordField` of the UI kit. */
export const Password = z.string().min(12).max(128)
const Account = z.object({ name: Name, email: Email })
const FirstUser = Account.extend({ password: Password })
const Link = z.object({ token: z.string().max(200) })
const UsedLink = Link.extend({ password: z.string(), name: Name.optional() })

export type Auth = ReturnType<typeof createAuth>

interface Options {
  db: Kysely<Database>
  /** The address people open Vocator at. */
  publicUrl: string
  /** Signs the cookies. */
  secret: string
  sendMail?: SendMail
}

/** Everything about logging in. Better Auth does the passwords, sessions and cookies. */
export function createAuth({ db, publicUrl, secret, sendMail }: Options) {
  if (secret.length < 32) {
    throw new Error('Set SECRET to at least 32 random characters. ./setup.sh does that for you.')
  }
  const passwordUrl = (token: string) => `${publicUrl}/auth/choose-password#${token}`

  /** The entry for the activity log that belongs to the password being saved. */
  const newPassword = new AsyncLocalStorage<Entry>()

  /** Better Auth saves a password in a transaction of its own, so the entry goes along with it. */
  async function recordPassword(_change: unknown, context: AuthContext | null) {
    const entry = newPassword.getStore()
    if (!entry || !context) return
    const adapter = await getCurrentAdapter(context.context.adapter)
    await adapter.create({ model: 'activity', data: await toRow(db, entry) })
  }

  const auth = betterAuth({
    baseURL: publicUrl,
    basePath: '/auth/api/auth',
    secret,
    database: { db, type: 'postgres', transaction: true },
    user: {
      modelName: 'users',
      // `input: false` keeps people from choosing their own role.
      additionalFields: { roleId: { type: 'string', required: true, input: false } },
    },
    // Ends after a week without a visit, and see `findUser` for the longest it can last.
    session: { modelName: 'userSessions', expiresIn: 7 * day },
    account: { modelName: 'userLogins' },
    verification: { modelName: 'userLinks', storeIdentifier: 'hashed' },
    plugins: [activityTable],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      resetPasswordTokenExpiresIn: hour,
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: createVerifyPassword(db) },
      async onPasswordReset({ user }) {
        await deleteLinks(user.id)
        await forgetAttempts(db, user.email)
      },
      sendResetPassword:
        sendMail &&
        (async ({ user, token }, request) => {
          // Not waiting for the log or the mail server, because that would give away which users exist.
          record(db, { kind: 'password.asked', subject: user, address: addressOf(request) }).catch(
            (error) => console.error('Could not write in the activity log.', error),
          )
          emails(request?.headers.get('accept-language'))
            .newPassword({ name: user.name, link: passwordUrl(token), hours: 1 })
            .then((mail) => sendMail({ to: user.email, ...mail }))
            .catch((error) => console.error('Could not send a password email.', error))
        }),
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        const email = await findGuessedAccount(context)
        if (email) await countAttempt(db, email).catch(toApiError)
      }),
      after: createAuthMiddleware(async (context) => {
        const email = await findGuessedAccount(context)
        if (!email) return
        const { returned } = context.context
        const address = addressOf(context)
        const signedIn = context.path !== '/sign-in/email'
        if (!isAPIError(returned)) {
          const userId = context.context.newSession?.user.id
          if (!signedIn && userId) await record(db, { kind: 'login.in', userId, address })
          return forgetAttempts(db, email)
        }
        // Not waiting for this, because it takes longer for an account that exists.
        if (wrongPassword.includes(returned.body?.code ?? '')) {
          countFailure(db, { email, signedIn, address }).catch((error) =>
            console.error('Could not count a wrong password.', error),
          )
        }
        // Says after a wrong password how long the next try has to wait.
        const wait = returned.status !== 'TOO_MANY_REQUESTS' && (await secondsToWait(db, email))
        if (wait) throw new APIError(returned.status, { ...returned.body, wait })
      }),
    },
    databaseHooks: {
      account: { create: { before: recordPassword }, update: { before: recordPassword } },
      session: {
        delete: {
          async after({ userId }, context) {
            if (context?.path !== '/sign-out') return
            await record(db, { kind: 'login.out', userId, address: addressOf(context) })
          },
        },
        create: {
          async before({ userId }) {
            const user = await db
              .selectFrom('users')
              .select('active')
              .where('id', '=', userId)
              .executeTakeFirst()
            if (!user?.active) {
              throw new APIError('FORBIDDEN', {
                message: 'Your account is switched off. Ask an administrator.',
                code: 'switched-off',
              })
            }
          },
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'rateLimits',
      customRules: { '/sign-in/email': { window: 5 * 60, max: 20 } },
    },
    advanced: {
      cookiePrefix: 'vocator',
      database: { generateId: 'uuid' },
      ipAddress: { ipAddressHeaders: ['x-client-ip'] },
    },
    logger: { level: 'error' },
    telemetry: { enabled: false },
  })
  const handle = toNodeHandler(auth)

  async function deleteLinks(userId: string) {
    await db.deleteFrom('userLinks').where('value', '=', userId).execute()
  }

  /** Lets Better Auth answer a request. */
  const handler: RequestHandler = (request, response) => {
    // Express knows which proxies to trust, so it decides what the visitor's address is.
    request.headers['x-client-ip'] = request.ip
    return handle(request, response)
  }

  /** For someone who changes their own password. */
  const changePassword: RequestHandler = (request, response, next) =>
    newPassword.run(
      { kind: 'password.changed', userId: request.user.id, address: request.ip },
      () => handler(request, response, next),
    )

  /** Puts the logged-in user on `request.user`, and refuses everyone else. */
  const requireLogin: RequestHandler = async (request, response, next) => {
    const { user, sessionId } = await findUser(request, response)
    if (!user) throw fail(401, 'Log in first.', 'log-in')
    request.user = user
    response.locals.sessionId = sessionId
    next()
  }

  /** Refuses changes when someone gave their password more than 15 minutes ago. */
  const confirmChanges: RequestHandler = async (request, response, next) => {
    if (request.method !== 'GET') await requireRecentPassword(response)
    next()
  }

  async function requireRecentPassword(response: Response) {
    const confirmed = await db
      .selectFrom('userSessions')
      .select('id')
      .where('id', '=', response.locals.sessionId)
      .where('confirmedAt', '>', new Date(Date.now() - 15 * 60 * 1000))
      .executeTakeFirst()
    if (!confirmed) throw fail(403, 'Confirm your password first.', 'confirm-password')
  }

  /** Answers a request with a password in it, so the next changes are allowed. */
  const confirmPassword: RequestHandler = async (request, response) => {
    const { password } = z.object({ password: z.string().max(128) }).parse(request.body)
    request.headers['x-client-ip'] = request.ip
    await auth.api
      .verifyPassword({ body: { password }, headers: fromNodeHeaders(request.headers) })
      .catch(explain)
    await db
      .updateTable('userSessions')
      .set({ confirmedAt: new Date() })
      .where('id', '=', response.locals.sessionId)
      .execute()
    response.json({ confirmed: true })
  }

  /** Who is logged in. A visit makes the login last longer, so the answer can get a new cookie. */
  async function findUser(request: Request, response: Response) {
    const { response: session, headers } = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
      returnHeaders: true,
    })
    const cookies = headers.getSetCookie()
    if (cookies.length) response.append('Set-Cookie', cookies)
    // Everyone logs in again after 30 days, so a stolen cookie does not work forever.
    if (session && session.session.createdAt.getTime() < Date.now() - 30 * day * 1000) {
      await db.deleteFrom('userSessions').where('id', '=', session.session.id).execute()
      return { user: null }
    }
    const row =
      session &&
      (await db
        .selectFrom('users')
        .innerJoin('roles', 'roles.id', 'users.roleId')
        .select(['users.id', 'users.name', 'users.email', 'users.roleId'])
        .select(['users.lastSeenAt', 'users.mode'])
        .select(['roles.name as role', 'roles.admin', 'roles.permissions'])
        .where('users.id', '=', session.user.id)
        .where('users.active', '=', true)
        .executeTakeFirst())
    if (!row) return { user: null }
    const { lastSeenAt, mode, ...user } = row
    if (!lastSeenAt || lastSeenAt.getTime() < Date.now() - 60 * 1000) {
      await db
        .updateTable('users')
        .set({ lastSeenAt: new Date() })
        .where('id', '=', user.id)
        .execute()
    }
    return {
      user: createUser(user),
      mode,
      sessionId: session?.session.id,
    }
  }

  /**
   * Makes a link to choose a password with, for 48 hours. Earlier links keep working until one is
   * used, so copying a link does not break the one in the email.
   */
  async function createPasswordLink(userId: string) {
    const token = randomBytes(24).toString('base64url')
    const { internalAdapter } = await auth.$context
    await internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`,
      value: userId,
      expiresAt: new Date(Date.now() + 48 * hour * 1000),
    })
    return passwordUrl(token)
  }

  /** Changes someone's password from the command line, and logs them out everywhere. */
  async function setPassword(subject: { id: string; name: string }, password: string) {
    const token = new URL(await createPasswordLink(subject.id)).hash.slice(1)
    await newPassword.run({ kind: 'password.changed', subject }, () =>
      auth.api.resetPassword({ body: { token, newPassword: password } }),
    )
  }

  /** Whose link this is, so the screen can greet them. */
  async function findLink(token: string) {
    const { internalAdapter } = await auth.$context
    const link = await internalAdapter.findVerificationValue(`reset-password:${token}`)
    const user =
      link &&
      link.expiresAt > new Date() &&
      (await db
        .selectFrom('users')
        .leftJoin('users as inviter', 'inviter.id', 'users.invitedBy')
        .select(['users.id', 'users.name', 'users.email', 'inviter.name as invitedBy'])
        .select(hasNoPassword.as('invited'))
        .where('users.id', '=', link.value)
        .where('users.active', '=', true)
        .executeTakeFirst())
    if (!user) throw fail(400, 'This link no longer works.', 'INVALID_TOKEN')
    return user
  }

  const showLink: RequestHandler = async (request, response) => {
    const { id, ...person } = await findLink(Link.parse(request.body).token)
    response.json(person)
  }

  /** Saves the password someone chose with their link, and logs them in with it. */
  const usePasswordLink: RequestHandler = async (request, response) => {
    const { token, password, name } = UsedLink.parse(request.body)
    const { id, name: before, email, invited } = await findLink(token)
    const about = { userId: id, address: request.ip }
    await newPassword
      .run({ kind: invited ? 'user.joined' : 'password.reset', ...about }, () =>
        auth.api.resetPassword({ body: { token, newPassword: password } }),
      )
      .catch(explain)
    if (invited && name && name !== before) {
      await db.transaction().execute(async (transaction) => {
        await transaction.updateTable('users').set({ name }).where('id', '=', id).execute()
        const details = changes({ name: before }, { name })
        await record(transaction, { kind: 'user.changed', ...about, details })
      })
    }
    request.headers['x-client-ip'] = request.ip
    const { headers } = await auth.api
      .signInEmail({
        body: { email, password },
        headers: fromNodeHeaders(request.headers),
        returnHeaders: true,
      })
      .catch(explain)
    response.append('Set-Cookie', headers.getSetCookie()).json({ id })
  }

  /** Whether Vocator has users. Without any, the first visitor can make themselves one. */
  const hasUsers = async (from: Kysely<Database> = db) =>
    Boolean(await from.selectFrom('users').select('id').limit(1).executeTakeFirst())

  /** Makes the first user, who is an administrator. It works only once. */
  const setUp: RequestHandler = async (request, response) => {
    const alreadySetUp = () =>
      fail(409, 'This Vocator has just been set up. If that was you, sign in.', 'already-set-up')
    if (await hasUsers()) throw alreadySetUp()
    const { name, email, password } = FirstUser.parse(request.body)
    const hash = await hashPassword(password)
    await db.transaction().execute(async (transaction) => {
      // When two people send the form at the same moment, the second one waits here for the first.
      await sql`lock table users in share row exclusive mode`.execute(transaction)
      if (await hasUsers(transaction)) throw alreadySetUp()
      const { id } = await transaction
        .insertInto('users')
        .columns(['name', 'email', 'roleId'])
        .expression((query) =>
          query
            .selectFrom('roles')
            .select([sql.val(name).as('name'), sql.val(email).as('email'), 'id'])
            .where('admin', '=', true),
        )
        .returning('id')
        .executeTakeFirstOrThrow()
      await transaction
        .insertInto('userLogins')
        .values({ userId: id, accountId: id, providerId: 'credential', password: hash })
        .execute()
      await record(transaction, { kind: 'user.first', userId: id, address: request.ip })
    })
    response.status(201).json({ email })
  }

  /** Lets people change their own name and email address. */
  const changeAccount: RequestHandler = async (request, response) => {
    const { name, email } = Account.parse(request.body)
    // The address is what someone logs in with, so a borrowed computer is not enough to change it.
    if (email !== request.user.email) {
      await requireRecentPassword(response)
      await deleteLinks(request.user.id)
    }
    const { id, name: oldName, email: oldEmail } = request.user
    await db.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('users')
        .set({ name, email })
        .where('id', '=', id)
        .execute()
        .catch((error) => {
          throw isTaken(error) ? emailTaken() : error
        })
      const details = changes({ name: oldName, email: oldEmail }, { name, email })
      if (!Object.keys(details).length) return
      await record(transaction, { kind: 'user.changed', userId: id, details, address: request.ip })
    })
    response.json({ name, email })
  }

  /** Remembers light or dark for every device of this person. */
  const changeMode: RequestHandler = async (request, response) => {
    const { mode } = z.object({ mode: z.enum(['device', 'light', 'dark']) }).parse(request.body)
    await db.updateTable('users').set({ mode }).where('id', '=', request.user.id).execute()
    response.json({ mode })
  }

  return {
    handler,
    changePassword,
    requireLogin,
    confirmChanges,
    confirmPassword,
    findUser,
    createPasswordLink,
    setPassword,
    deleteLinks,
    hasUsers,
    setUp,
    showLink,
    usePasswordLink,
    changeAccount,
    changeMode,
  }
}

/** Someone who was invited has no password until they use their link. */
export const hasNoPassword = sql<boolean>`
  not exists (select from user_logins where user_logins.user_id = users.id)`

type AuthContext = Parameters<typeof getSessionFromCtx>[0]

/** Tells Better Auth about the table, so an entry can go in its own transactions. */
const activityTable = {
  id: 'activity',
  schema: {
    activity: {
      disableMigration: true,
      fields: {
        kind: { type: 'string' },
        userId: { type: 'string', required: false },
        userName: { type: 'string', required: false },
        subjectId: { type: 'string', required: false },
        subjectName: { type: 'string', required: false },
        details: { type: 'json' },
        address: { type: 'string', required: false },
      },
    },
  },
} satisfies BetterAuthPlugin

/** What Better Auth says when the password was wrong, or right for an account that is off. */
const wrongPassword = ['INVALID_EMAIL_OR_PASSWORD', 'INVALID_PASSWORD', 'switched-off']

/** The visitor's address, as `handler` found it. */
const addressOf = (from?: { headers?: Headers }) => from?.headers?.get('x-client-ip') ?? undefined

/** Turns an error of Better Auth into one of Vocator. */
function explain(error: unknown): never {
  if (!isAPIError(error)) throw error
  throw fail(
    error.statusCode,
    error.message,
    error.body?.code,
    error.body?.wait as number | undefined,
  )
}

/** The email address of the account whose password a request tries, if it tries one. */
async function findGuessedAccount(context: AuthContext) {
  if (context.path === '/sign-in/email')
    return z.email().safeParse(context.body?.email).data?.toLowerCase()
  if (context.path === '/change-password' || context.path === '/verify-password') {
    return (await getSessionFromCtx(context))?.user.email
  }
}

function toApiError(error: Error & { status?: number; code?: string; wait?: number }): never {
  throw error.status === 429
    ? new APIError('TOO_MANY_REQUESTS', {
        message: error.message,
        code: error.code,
        wait: error.wait,
      })
    : error
}
