import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { changes, record } from './activity.ts';
import { fail, isLinked, isTaken } from './errors.ts';
import { withNeeded, type PermissionGroup } from './permissions.ts';

const Id = z.object({ id: z.uuid() });
const Role = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(200).default(''),
  permissions: z.record(z.string(), z.enum(['own', 'role', 'all'])),
});

/** The routes to manage roles, at `/auth/api/roles`. Only for administrators. */
export function rolesRouter(db: Kysely<Database>, groups: PermissionGroup[]) {
  const router = Router();

  router.get('/', async (_request, response) => {
    const roles = await db
      .selectFrom('roles')
      .select(['id', 'name', 'description', 'admin', 'permissions'])
      .orderBy('admin', 'desc')
      .orderBy('name')
      .execute();
    const users = await db.selectFrom('users').select(['name', 'roleId']).orderBy('name').execute();
    const peopleOf = Map.groupBy(users, ({ roleId }) => roleId);
    response.json({
      roles: roles.map((role) => ({
        ...role,
        people: peopleOf.get(role.id)?.map(({ name }) => name) ?? [],
      })),
      groups,
    });
  });

  router.post('/', async (request, response) => {
    const { name, description, ...role } = Role.parse(request.body);
    const permissions = withNeeded(role.permissions, groups);
    const id = await db.transaction().execute(async (transaction) => {
      const { id } = await transaction
        .insertInto('roles')
        .values({ name, description, permissions })
        .returning('id')
        .executeTakeFirstOrThrow()
        .catch(explain);
      await record(transaction, {
        kind: 'role.made',
        userId: request.user.id,
        subject: { id, name },
        details: { ...(description && { description }), ...permissions },
        address: request.ip,
      });
      return id;
    });
    response.status(201).json({ id });
  });

  // The administrator role stays as it is, so nobody can lock everyone out.
  router.put('/:id', async (request, response) => {
    const { id } = Id.parse(request.params);
    const role = Role.parse(request.body);
    role.permissions = withNeeded(role.permissions, groups);
    await db.transaction().execute(async (transaction) => {
      const before = await transaction
        .selectFrom('roles')
        .select(['name', 'description', 'permissions'])
        .where('id', '=', id)
        .where('admin', '=', false)
        .forUpdate()
        .executeTakeFirst();
      if (!before) {
        throw fail(404, 'There is no role here that you can change.', 'no-role');
      }
      await transaction
        .updateTable('roles')
        .set(role)
        .where('id', '=', id)
        .execute()
        .catch(explain);
      const flat = ({ name, description, permissions }: typeof before) => ({
        name,
        description,
        ...permissions,
      });
      const details = changes(flat(before), flat(role));
      if (!Object.keys(details).length) {
        return;
      }
      await record(transaction, {
        kind: 'role.changed',
        userId: request.user.id,
        subject: { id, name: before.name },
        details,
        address: request.ip,
      });
    });
    response.json({ id });
  });

  router.delete('/:id', async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const role = await transaction
        .deleteFrom('roles')
        .where('id', '=', id)
        .where('admin', '=', false)
        .returning('name')
        .executeTakeFirst()
        .catch(explain);
      if (!role) {
        return;
      }
      await record(transaction, {
        kind: 'role.deleted',
        userId: request.user.id,
        subject: { id, name: role.name },
        address: request.ip,
      });
    });
    response.json({ id });
  });

  return router;
}

function explain(error: unknown): never {
  if (isTaken(error)) {
    throw fail(409, 'There is already a role with this name.', 'name-taken');
  }
  if (isLinked(error)) {
    throw fail(409, 'Some users still have this role. Give them another one first.', 'role-in-use');
  }
  throw error;
}
