import type { Database, User } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import { maySeeSensitive } from './contact-fields.ts'
import { readSubjects, type PluginRules } from './rule-query.ts'
import { allRules } from './rules.ts'
import { segmentsIn } from './segment-uses.ts'

/**
 * The segments with a rule about a sensitive field, or about another segment like that. Who is in it
 * would give the value away.
 */
export async function sensitiveSegments(db: Kysely<Database>, plugins: PluginRules) {
  const found = new Set<string>()
  const sensitive = (await readSubjects(db, plugins)).filter((subject) => subject.sensitive)
  if (!sensitive.length) return found
  const segments = await db.selectFrom('segments').select(['id', 'rules']).execute()
  for (let before = -1; before < found.size; ) {
    before = found.size
    for (const { id, rules } of segments) {
      const isSensitive =
        allRules(rules).some(({ on }) => sensitive.some((subject) => subject.on === on)) ||
        segmentsIn(rules).some((other) => found.has(other))
      if (isSensitive) found.add(id)
    }
  }
  return found
}

/** The segments that someone may not look into. */
export const findClosed = async (db: Kysely<Database>, user: User, plugins: PluginRules) =>
  maySeeSensitive(user) ? new Set<string>() : sensitiveSegments(db, plugins)
