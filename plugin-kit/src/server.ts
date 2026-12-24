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

/** One thing to fill in for a mail provider, such as an API key. It is text, and never empty. */
export interface MailSetting {
  /** Its name in .env. For a plugin it starts with the id of the plugin: `HELLO_API_KEY`. */
  env: string
  /** In front of the field, and in other languages: `{ nl: 'API-sleutel' }`. */
  title: string
  titles?: Record<string, string>
  /** Under the field, such as where to find it or an example. */
  hint?: string
  hints?: Record<string, string>
  /** What it has to look like. */
  pattern?: RegExp
  /** Encrypts it in the database, and never shows it again. */
  secret?: true
}

export interface OutgoingMail {
  from: { name: string; address: string }
  to: string
  subject: string
  html: string
  text: string
  /** Pictures in the HTML, which points to them with `cid:`. */
  attachments: { filename: string; contentType: string; base64: string; cid: string }[]
}

/**
 * Why a provider did not take an email. The page about email has a text for each:
 *
 * - `offline`: Vocator could not reach it, or it did not answer.
 * - `key`: it does not know the key, or the secret is not right.
 * - `access`: the key is right, but may not send this email.
 * - `sender` and `recipient`: it does not send from or to this address yet.
 * - `limit`: it takes no more emails for now.
 * - `refused`: anything else.
 */
export type ProviderProblem =
  'offline' | 'key' | 'access' | 'sender' | 'recipient' | 'limit' | 'refused'

/** A service that Vocator can send its own emails with. */
export interface MailProvider<Key extends string = string> {
  /** Its name, and one short line about it, both also in other languages. */
  title: string
  titles?: Record<string, string>
  description: string
  descriptions?: Record<string, string>
  settings: Record<Key, MailSetting>
  /**
   * Sends one email, and is done when the provider took it. Throw an error when it did not, with a
   * `problem` if you know why: `Object.assign(new Error('No such key'), { problem: 'key' })`.
   * Turn off the tracking of clicks, because these emails have links to sign in with.
   */
  send(settings: Record<Key, string>, mail: OutgoingMail): Promise<unknown>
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
  /**
   * Adds a way to send email to the page about email, next to those of Vocator. One for each plugin.
   * It is used once an administrator chooses it.
   */
  addMailProvider(provider: MailProvider): void
}

/** The default export of a plugin's `src/server.ts`. */
export type ServerPlugin = (vocator: PluginContext) => void | Promise<void>
