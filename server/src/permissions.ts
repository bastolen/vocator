import type { PluginContext, Reach, User } from '@vocator/plugin-kit/server'
import { sql, type SqlBool } from 'kysely'
import { fail } from './errors.ts'
import { guard, markReached } from './guards.ts'

export interface Permission {
  /** For example `contacts.view`. The screen has columns for view, edit, delete and send. */
  key: string
  label: string
  /** The label in other languages, such as `{ nl: 'Hallo zeggen' }`. */
  labels: Record<string, string>
  /** Whether a role can have this only for its own items. */
  owned: boolean
}

export interface PermissionGroup {
  title: string
  titles: Record<string, string>
  /** Whether a plugin added it. */
  plugin: boolean
  permissions: Permission[]
}

/** The permissions of Vocator itself. Each feature adds its group here. */
export const corePermissions: PermissionGroup[] = []

export function createUser(row: Omit<User, 'may' | 'reach'>): User {
  const reachOf = (permission: string): Reach | undefined =>
    row.admin ? 'all' : row.permissions[permission]
  function rows(permission: string, ownerColumn: string) {
    const owner = sql.ref(ownerColumn)
    switch (reachOf(permission)) {
      case 'all':
        return sql<SqlBool>`true`
      case 'role':
        return sql<SqlBool>`${owner} in (select id from users where role_id = ${row.roleId})`
      case 'own':
        return sql<SqlBool>`${owner} = ${row.id}`
      default:
        return sql<SqlBool>`false`
    }
  }
  const user: User = {
    ...row,
    may: (permission) => reachOf(permission) !== undefined,
    reach: (permission, ownerColumn) => ({
      expressionType: undefined,
      // Kysely calls this when it builds the query, so asking for the reach alone does not count.
      toOperationNode() {
        markReached(user, permission)
        return rows(permission, ownerColumn).toOperationNode()
      },
    }),
  }
  return user
}

/** Makes `allow`, which says who may use a route. */
export function createAllow(groups: PermissionGroup[]): PluginContext['allow'] {
  const permissions = groups.flatMap((group) => group.permissions)
  return (key, { reach = true } = {}) => {
    // For everyone, because a request only gets this far after the login. A permission has a dot.
    if (key === 'signed-in') return guard(() => {})
    const permission = permissions.find((permission) => permission.key === key)
    if (!permission) throw new Error(`The permission "${key}" does not exist.`)
    return guard(
      ({ user }) => {
        if (!user.may(key)) throw fail(403, 'Your role does not allow this.', 'not-allowed')
      },
      permission.owned && reach ? key : undefined,
    )
  }
}

export const adminOnly = guard(({ user }) => {
  if (!user.admin) throw fail(403, 'Only administrators can do this.', 'not-allowed')
})
