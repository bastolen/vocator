import { sql, type Kysely, type SqlBool } from 'kysely';

import type { ApiApp, Database, Permissions, User } from '@vocator/plugin-kit/server';

import { createUser, findUser } from './permissions.ts';

interface App {
  id: string;
  name: string;
  permissions: Permissions;
}

export interface PersonOfApp extends Pick<
  User,
  'id' | 'name' | 'email' | 'roleId' | 'role' | 'admin'
> {
  /** What their role may do. */
  may: Permissions;
}

/** An app that acts for itself reaches the items of everyone. */
export const appAlone = ({ id, name, permissions }: App): ApiApp => ({
  ...{ id, name, permissions: Object.keys(permissions) },
  may: (permission) => Object.hasOwn(permissions, permission),
  reach: () => sql<SqlBool>`true`,
});

/** An app that acts for a user may do what both of them may do now. */
export function appFor(
  { id: userId, name: userName, email, roleId, role, admin, may }: PersonOfApp,
  { id, name, permissions }: App,
): ApiApp {
  const both: Permissions = {};
  for (const key of Object.keys(permissions)) {
    const reach = admin ? 'all' : may[key];
    if (reach) {
      both[key] = reach;
    }
  }
  const user = createUser({
    ...{ id: userId, name: userName, email, roleId, role },
    ...{ admin: false, permissions: both },
  });
  return { id, name, user, permissions: Object.keys(both), may: user.may, reach: user.reach };
}

/**
 * An app with what it may do now, for work that goes on without it. Nothing when it stopped, or when
 * the user that it acts for is gone or disconnected it.
 */
export async function findApp(db: Kysely<Database>, id: string, userId: string | null) {
  const app = await db
    .selectFrom('apps')
    .select(['id', 'name', 'permissions', 'access'])
    .where('id', '=', id)
    .where((row) => row.or([row('expiresAt', 'is', null), row('expiresAt', '>', sql<Date>`now()`)]))
    .executeTakeFirst();
  if (!app) {
    return;
  }
  if (app.access !== 'user') {
    return appAlone(app);
  }
  const user = userId ? await findUser(db, userId) : undefined;
  const isConnected =
    user &&
    (await db
      .selectFrom('oauthConsents')
      .select('id')
      .where('clientId', '=', id)
      .where('userId', '=', user.id)
      .executeTakeFirst());
  return isConnected ? appFor({ ...user, may: user.permissions }, app) : undefined;
}
