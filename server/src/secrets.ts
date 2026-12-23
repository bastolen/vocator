import type { Database } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import type { Auth } from './auth.ts'

/**
 * Reads SECRET: one secret, or several with their versions, such as `2:new,1:old`. The first one is
 * for everything new, and the others only read what they once encrypted. A secret without a version
 * is version 1.
 */
export function readSecrets(text: string) {
  const secrets = (/^\d+:/.test(text) ? text.split(/,\s*(?=\d+:)/) : [`1:${text}`]).map((part) => {
    const colon = part.indexOf(':')
    return { version: Number(part.slice(0, colon)), value: part.slice(colon + 1).trim() }
  })
  if (secrets.some(({ value }) => value.length < 32)) {
    throw new Error('Set SECRET to at least 32 random characters. ./setup.sh does that for you.')
  }
  if (new Set(secrets.map(({ version }) => version)).size < secrets.length) {
    throw new Error(
      'Two secrets in SECRET have the same version. Give the new one a higher number.',
    )
  }
  return secrets
}

const encrypted = ['secret', 'newSecret', 'backupCodes'] as const

/**
 * Encrypts everything again that still has an older secret, so that one can go from SECRET. What
 * needs a secret that is not there stays as it is, for when someone puts that secret back.
 */
export async function useNewestSecret(db: Kysely<Database>, auth: Auth) {
  const rows = await db
    .selectFrom('secondSteps')
    .select(['userId', ...encrypted])
    .execute()
  const unreadable = new Set<string>()
  for (const { userId, ...row } of rows) {
    for (const column of encrypted) {
      const old = row[column]
      if (!old || auth.hasNewestSecret(old)) continue
      const text = await auth.decrypt(old).catch(() => undefined)
      if (text === undefined) {
        unreadable.add(userId)
        continue
      }
      await db
        .updateTable('secondSteps')
        .set({ [column]: await auth.encrypt(text) })
        .where('userId', '=', userId)
        // Another copy of Vocator can have changed it in the meantime.
        .where(column, '=', old)
        .execute()
    }
  }
  if (unreadable.size) {
    console.warn(
      `The authenticator apps and backup codes of ${unreadable.size} people do not work, because the secret they were made with is not in SECRET.`,
    )
  }
}
