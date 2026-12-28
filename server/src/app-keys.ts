import { createHash, randomInt } from 'node:crypto'
import type { Database } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'

const letters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const pattern = /^voc_[0-9A-Za-z]{40}$/

/**
 * A new key, with 238 random bits. It starts with `voc_`, so tools that look for leaked keys can
 * recognise it.
 */
export const makeKey = () =>
  `voc_${Array.from({ length: 40 }, () => letters[randomInt(letters.length)]).join('')}`

/** What people see of a key later, such as `voc_abc…wxyz`. What is left out has 196 random bits. */
export const shorten = (key: string) => `${key.slice(0, 7)}…${key.slice(-4)}`

/** A quick hash is enough, because nobody can guess a key. Nothing when it cannot be a key. */
export const hashKey = (key: string) =>
  pattern.test(key) ? createHash('sha256').update(key).digest('base64url') : undefined

/**
 * Gives an app a new key. The database only keeps a hash, so this is the only time that anyone sees it.
 * The old one stops right away, or after `hours`.
 */
export async function giveKey(transaction: Kysely<Database>, appId: string, hours = 0) {
  if (hours) {
    // One that was stopping already does not get more time.
    await transaction
      .updateTable('appKeys')
      .set({ stopsAt: new Date(Date.now() + hours * 60 * 60 * 1000) })
      .where('appId', '=', appId)
      .where('stopsAt', 'is', null)
      .execute()
  } else {
    await transaction.deleteFrom('appKeys').where('appId', '=', appId).execute()
  }
  const key = makeKey()
  await transaction
    .insertInto('appKeys')
    .values({ hash: hashKey(key)!, appId, short: shorten(key) })
    .execute()
  return key
}
