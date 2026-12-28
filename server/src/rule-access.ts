import type { Database, User } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import { maySeeSensitive } from './contact-fields.ts'
import { fail } from './errors.ts'
import { notAllowed } from './permissions.ts'
import { readSubjects, type PluginRules } from './rule-query.ts'
import {
  allRules,
  isComplete,
  isGroup,
  mostRules,
  type RuleGroup,
  type Subject,
} from './rules.ts'
import { segmentsIn } from './segment-uses.ts'

/** What rules can be about for this person, for the screens that make them. */
export async function aboutRules(db: Kysely<Database>, user: User, plugins: PluginRules) {
  const seesSegments = user.may('segments.view')
  const subjects = await readSubjects(db, plugins)
  const tags = await db
    .selectFrom('tags')
    .select(['id', 'name'])
    .orderBy((row) => row.fn('lower', ['name']))
    .execute()
  // Also who cannot sign in any more, because their contacts can still have them as the owner.
  const owners = await db.selectFrom('users').select(['id', 'name']).orderBy('name').execute()
  const segments = seesSegments
    ? await db
        .selectFrom('segments')
        .select(['id', 'name'])
        .orderBy((row) => row.fn('lower', ['name']))
        .execute()
    : []
  const closed = await findClosed(db, user, plugins)
  return {
    subjects: subjects.filter(
      ({ sensitive, kind }) =>
        (!sensitive || maySeeSensitive(user)) && (kind !== 'segment' || seesSegments),
    ),
    ...{ tags, owners },
    segments: segments.filter(({ id }) => !closed.has(id)),
  }
}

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
export const findClosed = async (
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
) =>
  maySeeSensitive(user) ? new Set<string>() : sensitiveSegments(db, plugins)

/** Refuses rules that Vocator does not understand, or that this person may not use. */
export async function checkUse(
  db: Kysely<Database>,
  rules: RuleGroup,
  user: User,
  plugins: PluginRules,
) {
  const subjects = await readSubjects(db, plugins)
  if (allRules(rules).length > mostRules || !isWellMade(rules)) throw wrongRules()
  for (const rule of allRules(rules)) {
    const subject = subjects.find(({ on }) => on === rule.on)
    if (!isComplete(rule, subject) || !hasOptions(subject!, rule.value)) throw wrongRules()
    if (subject!.sensitive && !maySeeSensitive(user)) throw notAllowed()
  }
  const wanted = allRules(rules).filter(({ on }) => on === 'segment')
  if (!wanted.length) return subjects
  if (!user.may('segments.view')) throw notAllowed()
  const closed = await findClosed(db, user, plugins)
  const segments = await db.selectFrom('segments').select('id').execute()
  for (const id of segmentsIn(rules)) {
    if (closed.has(id)) throw notAllowed()
    if (!segments.some((segment) => segment.id === id)) throw noSegment()
  }
  return subjects
}

/** Only the list around everything can be empty. The screens have no words for "or not". */
const isWellMade = ({ match, rules }: RuleGroup): boolean =>
  rules.every(
    (item) =>
      !(match === 'any' && item.not) &&
      (!isGroup(item) || (item.rules.length > 0 && isWellMade(item))),
  )

const hasOptions = ({ kind, options }: Subject, value: unknown) =>
  (kind !== 'choice' && kind !== 'choices') ||
  !Array.isArray(value) ||
  value.every((wanted) => options.some((option) => option.value === wanted))

export const noSegment = () => fail(404, 'This segment does not exist.', 'no-segment')
const wrongRules = () => fail(400, 'A rule is not finished.', 'segment-rules')
