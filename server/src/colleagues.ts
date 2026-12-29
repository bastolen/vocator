import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { createUser } from './permissions.ts';

/** The colleagues that a form can email: who can sign in, and may see entries. */
export async function possibleColleagues(db: Kysely<Database>) {
  const users = await db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name', 'users.email', 'users.roleId'])
    .select(['roles.name as role', 'roles.admin', 'roles.permissions'])
    .where('users.active', '=', true)
    .orderBy('users.name')
    .execute();
  return users
    .filter((user) => createUser(user).may('entries.view'))
    .map(({ id, name }) => ({ id, name }));
}
