import type { Database } from '@vocator/plugin-kit/server'
import { sql, type Generated, type Kysely } from 'kysely'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactEvents: {
      id: Generated<string>
      contactId: string
      at: Generated<Date>
      kind: string
      userId: string | null
      userName: string | null
      details: Generated<Record<string, unknown>>
      note: string | null
      changedAt: Date | null
    }
  }
}

/** What changed is `[old, new]`, and `null` is empty. */
export type Change<Value = unknown> = [Value | null, Value | null]

/** Why the details of another system changed this contact, or why someone may be this person too. */
export interface Match {
  by: 'externalId' | 'oldExternalId' | 'email' | 'unique' | 'rule'
  /** The fields of the rule, or the unique ones, such as `last_name`. */
  fields?: string[]
}

/** What is in `contact.changed`, and in `contact.merged`. Only what is different is in it. */
export interface ContactChanges {
  /** The main fields, such as `email`. */
  main?: Record<string, Change<string>>
  /** The names of the owners, which stay the same when someone leaves. */
  owner?: Change<string>
  addedTags?: string[]
  removedTags?: string[]
  /** The custom fields by name. `null` says that one changed, without what it was or became. */
  fields?: Record<string, Change | null>
  match?: Match
  /** The title of the plugin that did it. */
  plugin?: string
  /** Who was merged into this contact. */
  merged?: string
  /** What that contact had, and what did not stay. */
  notKept?: { main?: Record<string, string>; fields?: Record<string, unknown>; owner?: string }
  /** Whether someone said that `otherId` is another person, or took that back. */
  different?: boolean
  otherId?: string
}

interface NewEvent {
  contactId: string
  /** One of a plugin looks like `hello:greeted`. */
  kind:
    | `contact.${'added' | 'changed' | 'merged' | 'different'}`
    | `segment.${'joined' | 'left'}`
    | 'note'
    | `${string}:${string}`
  /** The colleague who did it. */
  userId?: string
  /** Without it, it is now. */
  at?: Date
  details?: object
  note?: string
}

/**
 * Adds something to the timeline of a contact. Everything that adds or changes a contact goes through
 * here, except an update of a segment, which adds many at once. Give it the transaction of the change,
 * so there is never one without the other. Never put the value of a sensitive field in it.
 */
export async function addEvent(
  db: Kysely<Database>,
  { contactId, kind, userId, at, details = {}, note }: NewEvent,
) {
  const { id } = await db
    .insertInto('contactEvents')
    .values({
      ...{ contactId, kind, note, userId },
      details: { ...details },
      userName: userId && sql<string>`(select name from users where id = ${userId})`,
      // Not when the transaction began, because it can wait for another change. A clock that is wrong
      // would otherwise keep something at the top.
      at: sql<Date>`least(${at ?? null}::timestamptz, clock_timestamp())`,
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  return id
}

/** Erases the values of a field from every timeline. That it changed stays. */
export async function forgetValues(db: Kysely<Database>, field: string) {
  for (const path of [['fields'], ['notKept', 'fields']]) {
    await sql`
      update contact_events set details = jsonb_set(details, ${[...path, field]}::text[], 'null')
      where details #> ${path}::text[] ? ${field}`.execute(db)
  }
}
