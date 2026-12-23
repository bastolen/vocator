import type { Reach, User } from '@vocator/plugin-kit/server'
import type { RequestHandler } from 'express'
import { sql, type SqlBool } from 'kysely'
import { fail } from './errors.ts'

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
  return {
    ...row,
    may: (permission) => reachOf(permission) !== undefined,
    reach(permission, ownerColumn) {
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
    },
  }
}

/** Makes `allow`, which keeps a route for users with a permission. */
export function createAllow(groups: PermissionGroup[]) {
  const known = new Set(groups.flatMap((group) => group.permissions.map(({ key }) => key)))
  return (permission: string): RequestHandler => {
    if (!known.has(permission)) throw new Error(`The permission "${permission}" does not exist.`)
    return (request, _response, next) => {
      if (!request.user.may(permission))
        throw fail(403, 'Your role does not allow this.', 'not-allowed')
      next()
    }
  }
}

export const adminOnly: RequestHandler = (request, _response, next) => {
  if (!request.user.admin) throw fail(403, 'Only administrators can do this.', 'not-allowed')
  next()
}
