import type { Database } from '@vocator/plugin-kit/server'
import { sql, type Kysely } from 'kysely'
import { addEvent, type ContactChanges } from './contact-events.ts'

/** Marketing needs a way to unsubscribe. A service email is about something that someone did. */
export const emailKinds = ['marketing', 'service'] as const
export type EmailKind = (typeof emailKinds)[number]

/** Who or what did it, and why. */
export interface Because {
  reason?: string
  /** Since when, for someone who did it in another system. Without it, it is now. */
  since?: Date
  userId?: string
  details?: Pick<ContactChanges, 'app' | 'plugin' | 'import' | 'form' | 'email'>
}

type Way = 'unsubscribed' | 'subscribed' | 'blocked' | 'unblocked'

/** What each of these changes, and who it is for. Someone who has it already stays as they are. */
const ways = {
  unsubscribed: { column: 'unsubscribed', on: true },
  subscribed: { column: 'unsubscribed', on: false },
  blocked: { column: 'blocked', on: true },
  unblocked: { column: 'blocked', on: false },
} as const satisfies Record<Way, { column: 'unsubscribed' | 'blocked'; on: boolean }>

/**
 * Unsubscribes someone, blocks them, or takes that back, and writes it in the timeline. Everything
 * that does so goes through here. Give it a transaction. Says whether it changed anything.
 */
export async function setContactable(
  db: Kysely<Database>,
  contactId: string,
  way: Way,
  { reason, since, userId, details }: Because = {},
) {
  const { column, on } = ways[way]
  const why = reason?.trim() || null
  const changed = await db
    .updateTable('contacts')
    .set({
      [`${column}At`]: on ? (since ?? sql`now()`) : null,
      [`${column}Reason`]: on ? why : null,
      changedAt: sql`now()`,
    })
    .where('id', '=', contactId)
    .where(`${column}At`, on ? 'is' : 'is not', null)
    .returning('id')
    .executeTakeFirst()
  if (!changed) return false
  await addEvent(db, {
    ...{ contactId, userId, kind: `contact.${way}` },
    details: { ...details, ...(why && { why }) },
  })
  return true
}

/** Why this person does not get this kind of email, if so. */
export const refusalFor = (
  { unsubscribedAt, blockedAt }: { unsubscribedAt: Date | null; blockedAt: Date | null },
  kind: EmailKind,
) =>
  blockedAt
    ? ('blocked' as const)
    : kind === 'marketing' && unsubscribedAt
      ? ('unsubscribed' as const)
      : undefined
