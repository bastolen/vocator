import type { Database } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { fail, isLinked, isTaken } from './errors.ts'
import type { PermissionGroup } from './permissions.ts'

const Id = z.object({ id: z.uuid() })
const Role = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(200).default(''),
  permissions: z.record(z.string(), z.enum(['own', 'role', 'all'])),
})

/** The routes to manage roles, at `/auth/api/roles`. Only for administrators. */
export function rolesRouter(db: Kysely<Database>, groups: PermissionGroup[]) {
  const router = Router()

  router.get('/', async (_request, response) => {
    const roles = await db
      .selectFrom('roles')
      .select(['id', 'name', 'description', 'admin', 'permissions'])
      .orderBy('admin', 'desc')
      .orderBy('name')
      .execute()
    const users = await db.selectFrom('users').select(['name', 'roleId']).orderBy('name').execute()
    const peopleOf = Map.groupBy(users, ({ roleId }) => roleId)
    response.json({
      roles: roles.map((role) => ({
        ...role,
        people: peopleOf.get(role.id)?.map(({ name }) => name) ?? [],
      })),
      groups,
    })
  })

  router.post('/', async (request, response) => {
    const role = await db
      .insertInto('roles')
      .values(Role.parse(request.body))
      .returning('id')
      .executeTakeFirstOrThrow()
      .catch(explain)
    response.status(201).json(role)
  })

  // The administrator role stays as it is, so nobody can lock everyone out.
  router.put('/:id', async (request, response) => {
    const { id } = Id.parse(request.params)
    const { numUpdatedRows } = await db
      .updateTable('roles')
      .set(Role.parse(request.body))
      .where('id', '=', id)
      .where('admin', '=', false)
      .executeTakeFirstOrThrow()
      .catch(explain)
    if (!numUpdatedRows) throw fail(404, 'There is no role here that you can change.', 'no-role')
    response.json({ id })
  })

  router.delete('/:id', async (request, response) => {
    const { id } = Id.parse(request.params)
    await db
      .deleteFrom('roles')
      .where('id', '=', id)
      .where('admin', '=', false)
      .execute()
      .catch(explain)
    response.json({ id })
  })

  return router
}

function explain(error: unknown): never {
  if (isTaken(error)) throw fail(409, 'There is already a role with this name.', 'name-taken')
  if (isLinked(error))
    throw fail(409, 'Some users still have this role. Give them another one first.', 'role-in-use')
  throw error
}
