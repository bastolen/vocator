import { emails } from '@vocator/emails'
import type { Database } from '@vocator/plugin-kit/server'
import { Router, type Request } from 'express'
import type { Kysely, Selectable } from 'kysely'
import { z } from 'zod'
import { Email, hasNoPassword, Name, type Auth } from './auth.ts'
import { emailTaken, fail, isLinked, isTaken } from './errors.ts'
import type { SendMail } from './mail.ts'

const Id = z.object({ id: z.uuid() })
// Without `send`, the link is only for the administrator to pass on.
const NewLink = z.object({ send: z.boolean().default(true) })
const NewUser = NewLink.extend({ email: Email, roleId: z.uuid() })
const ChangedUser = z.object({ name: Name, email: Email, roleId: z.uuid(), active: z.boolean() })

interface Options {
  db: Kysely<Database>
  auth: Auth
  organisation?: string
  sendMail?: SendMail
}

/** The routes to manage users, at `/auth/api/users`. Only for administrators. */
export function usersRouter({ db, auth, organisation, sendMail }: Options) {
  const router = Router()

  router.get('/', async (_request, response) => {
    const users = await db
      .selectFrom('users')
      .innerJoin('roles', 'roles.id', 'users.roleId')
      .select([
        'users.id',
        'users.name',
        'email',
        'roleId',
        'roles.name as role',
        'admin',
        'active',
      ])
      .select(['invitedAt', 'lastSeenAt', hasNoPassword.as('invited')])
      // Who was here last comes first, and who is switched off comes last.
      .orderBy('users.active', 'desc')
      .orderBy('users.lastSeenAt', (order) => order.desc().nullsLast())
      .orderBy('users.name')
      .execute()
    response.json(users)
  })

  router.post('/', async (request, response) => {
    const { email, roleId, send } = NewUser.parse(request.body)
    const user = await db
      .insertInto('users')
      .values({
        email,
        roleId,
        name: nameFrom(email),
        invitedBy: request.user.id,
        invitedAt: new Date(),
      })
      .returning(['id', 'name', 'email'])
      .executeTakeFirstOrThrow()
      .catch(explain)
    response.status(201).json(await createLink(user, request, send))
  })

  router.put('/:id', async (request, response) => {
    const { id } = Id.parse(request.params)
    const user = ChangedUser.parse(request.body)
    // So there is always an administrator left.
    if (id === request.user.id && (user.roleId !== request.user.roleId || !user.active)) {
      throw fail(400, 'You cannot change your own role or switch yourself off.', 'own-account')
    }
    const before = await db
      .selectFrom('users')
      .select('email')
      .where('id', '=', id)
      .executeTakeFirst()
    const { numUpdatedRows } = await db
      .updateTable('users')
      .set(user)
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
      .catch(explain)
    if (!numUpdatedRows) throw fail(404, 'This user does not exist.', 'no-user')
    // Links that went to an earlier address, or to someone who may no longer come in.
    if (!user.active || user.email !== before?.email) await auth.deleteLinks(id)
    if (!user.active) await db.deleteFrom('userSessions').where('userId', '=', id).execute()
    response.json({ id })
  })

  router.delete('/:id', async (request, response) => {
    const { id } = Id.parse(request.params)
    if (id === request.user.id) throw fail(400, 'You cannot delete yourself.', 'own-account')
    await db.deleteFrom('users').where('id', '=', id).execute().catch(explain)
    response.json({ id })
  })

  // For someone whose invitation expired, or who forgot their password.
  router.post('/:id/link', async (request, response) => {
    const { id } = Id.parse(request.params)
    const { send } = NewLink.parse(request.body)
    const user = await db
      .selectFrom('users')
      .select(['id', 'name', 'email', hasNoPassword.as('invited')])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!user) throw fail(404, 'This user does not exist.', 'no-user')
    if (user.invited && send) {
      await db.updateTable('users').set({ invitedAt: new Date() }).where('id', '=', id).execute()
    }
    response.json(await createLink(user, request, send))
  })

  /** The link is emailed when possible. The administrator gets it too, to pass on. */
  async function createLink(
    {
      id,
      name,
      email,
      invited = true,
    }: Pick<Selectable<Database['users']>, 'id' | 'name' | 'email'> & { invited?: boolean },
    request: Request,
    send: boolean,
  ) {
    const link = await auth.createPasswordLink(id)
    let emailed = false
    try {
      if (send && sendMail) {
        const make = emails(request.headers['accept-language'])
        const mail = invited
          ? await make.invitation({ name, link, from: request.user.name, organisation })
          : await make.newPassword({ name, link, hours: 48 })
        await sendMail({ to: email, ...mail })
        emailed = true
      }
    } catch (error) {
      console.error('Could not send an invitation.', error)
    }
    return { id, link, emailed }
  }

  return router
}

function explain(error: unknown): never {
  if (isTaken(error)) throw emailTaken()
  if (isLinked(error))
    throw fail(
      409,
      'This role does not exist, or something still belongs to this user.',
      'still-linked',
    )
  throw error
}

/** A first guess: `ruben.de-boer@…` becomes "Ruben De Boer". People correct it when they come in. */
const nameFrom = (email: string) =>
  email
    .split('@')[0]!
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ') || email

/** Makes someone an administrator, for the command line. Creates the user when needed. */
export async function makeAdmin(db: Kysely<Database>, email: string, name: string) {
  const { id: roleId } = await db
    .selectFrom('roles')
    .select('id')
    .where('admin', '=', true)
    .executeTakeFirstOrThrow()
  const user = await db
    .insertInto('users')
    .values({ email, name, roleId })
    .onConflict((conflict) => conflict.column('email').doUpdateSet({ roleId, active: true }))
    .returning('id')
    .executeTakeFirstOrThrow()
  return user.id
}
