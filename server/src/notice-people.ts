import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

/**
 * Who gets an email about something that someone made: that person, or else the administrators.
 * Someone who is switched off cannot do anything about it, so that counts as gone.
 */
export async function findPeople(db: Kysely<Database>, madeBy: string | null) {
  const users = db.selectFrom('users').select(['users.name', 'email']).where('active', '=', true);
  const maker = madeBy && (await users.where('id', '=', madeBy).executeTakeFirst());
  if (maker) {
    return [maker];
  }
  return users
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .where('roles.admin', '=', true)
    .execute();
}
