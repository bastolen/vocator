import type { RequestHandler, Router } from 'express'
import type { Expression, Generated, Kysely, SqlBool } from 'kysely'

/** The database tables. Vocator and plugins add theirs with `declare module`. */
export interface Database {
  users: {
    id: Generated<string>
    name: string
    email: string
    roleId: string
    active: Generated<boolean>
    invitedBy: string | null
    invitedAt: Date | null
    lastSeenAt: Date | null
    /** Whether a password alone is not enough to sign in. */
    twoFactorEnabled: Generated<boolean>
    /** Light, dark or like the device. Empty until they choose. */
    mode: string | null
    createdAt: Generated<Date>
  }
  roles: {
    id: Generated<string>
    name: string
    description: Generated<string>
    admin: Generated<boolean>
    permissions: Permissions
  }
}

/** Whose items a permission covers: your own, those of everyone with your role, or all. */
export type Reach = 'own' | 'role' | 'all'

/** What a role allows, for example `{ "contacts.view": "all", "contacts.edit": "own" }`. */
export type Permissions = Record<string, Reach>

/** Who sent a request. Every route of a plugin can read it from `request.user`. */
export interface User {
  id: string
  name: string
  email: string
  roleId: string
  /** The name of the role. */
  role: string
  /** Administrators may do everything. */
  admin: boolean
  permissions: Permissions
  may(permission: string): boolean
  /** Selects the rows this permission covers: `.where(user.reach('contacts.view', 'ownerId'))`. */
  reach(permission: string, ownerColumn: string): Expression<SqlBool>
}

declare global {
  namespace Express {
    interface Request {
      user: User
    }
  }
}

/** Changes to the database tables. They run once each, in the order of their names. */
export type Migrations = Record<string, (db: Kysely<any>) => Promise<void>>

/** One line in the activity log, which administrators read under Activity in the settings. */
export interface ActivityEntry {
  /** One of the keys under `activity` in the package.json of the plugin. */
  kind: string
  /** Who did it: `request.user.id`. Leave it out for something that happens by itself. */
  userId?: string
  /** To whom or what. Give the id too when it is a user, so the filter on a person finds it. */
  subject?: { id?: string; name: string }
  /**
   * What else to know. A value that changed is `[old, new]`: `{ name: ['Spring', 'Summer'] }`.
   * Never put a password, link or code in it.
   */
  details?: Record<string, unknown>
  /** The address of the visitor: `request.ip`. */
  address?: string
}

/** What Vocator gives to the server part of a plugin. */
export interface PluginContext {
  /** An Express router. Its routes live under `/auth/api/plugins/<id>`, only for logged-in users. */
  router: Router
  db: Kysely<Database>
  /** Creates or changes the tables of this plugin. Start their names with the id of the plugin. */
  migrate(migrations: Migrations): Promise<void>
  /**
   * Says who may use a route, and has to come first in every one:
   * `router.get('/list', allow('hello.greet'), …)`. A plugin with a route without it does not start.
   *
   * - `allow('signed-in')` is for everyone who is signed in.
   * - After an `owned` permission, the answer has to come from a query with `request.user.reach`.
   *   `{ reach: false }` is for an answer without items of others, such as after making a new one.
   */
  allow(permission: string, options?: { reach?: boolean }): RequestHandler
  /**
   * Writes down what someone did, in the activity log. Give it the transaction of the change, so
   * there is never one without the other. Without a transaction, give it `db`.
   */
  record(db: Kysely<Database>, entry: ActivityEntry): Promise<void>
}

/** The default export of a plugin's `src/server.ts`. */
export type ServerPlugin = (vocator: PluginContext) => void | Promise<void>
