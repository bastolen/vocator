import type { Database, NewContactDetails, SavedContact, User } from '@vocator/plugin-kit/server'
import { sql, type Kysely } from 'kysely'
import {
  addChange,
  addTagsTo,
  Change,
  changedDetails,
  lockFields,
  nobody,
  notKnown,
  removeTagsFrom,
  withoutEmpty,
  withoutMissing,
} from './contacts.ts'
import { addEvent, type Match } from './contact-events.ts'
import { readValues, type FieldTypes } from './contact-fields.ts'
import {
  checkChanged,
  comparable,
  duplicatesOf,
  findByRule,
  findByUnique,
  findDuplicates,
  haveOtherIds,
  lockDuplicates,
  readRules,
  showPairs,
  type Comparable,
  type PluginWays,
} from './duplicates.ts'
import type { FieldValue } from './field-types.ts'

const Details = Change.omit({ ownerId: true })

/** Software has no role, and sensitive fields are closed to it. */
const software = { may: () => false } satisfies Pick<User, 'may'>

interface Tools {
  fieldTypes: FieldTypes
  ways: PluginWays
  /** The title of the plugin that has the details, for the timeline. */
  plugin?: string
}

/** A contact as it is saved now. */
interface Known extends Comparable {
  sharesEmail: boolean
}

/**
 * Saves the details of someone that come from elsewhere, such as another system. The duplicate rules
 * decide whether that changes a contact or adds one. It never guesses: when more than one contact can
 * be meant, it adds another one and shows them all as possible duplicates.
 */
export function saveContact(
  db: Kysely<Database>,
  given: NewContactDetails,
  tools: Tools,
): Promise<SavedContact> {
  const work = (transaction: Kysely<Database>) => save(transaction, given, tools)
  return db.isTransaction ? work(db) : db.transaction().execute(work)
}

async function save(
  db: Kysely<Database>,
  given: NewContactDetails,
  { fieldTypes, ways, plugin }: Tools,
): Promise<SavedContact> {
  const parsed = Details.safeParse(given)
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0]
    return refused('check-input', field === undefined ? undefined : String(field))
  }
  const { addTags = [], removeTags = [], fields: custom = {}, ...rest } = parsed.data
  const values = withoutMissing(rest)
  await lockDuplicates(db)
  const fields = await lockFields(db)
  while (await checkChanged(db, ways));

  /** Refuses in the same way as the form does, before anything changes. */
  const read = (isNew: boolean) => readValues(fields, custom, software, isNew, fieldTypes)
  try {
    const filled = read(false)
    const details: Comparable = { ...nobody, ...values, fields: withoutEmpty(filled) }
    const { contact, candidates, match } = await findOne(db, details, ways)
    // The ID that stayed after merging is the right one.
    if (match?.by === 'oldExternalId') values.externalId = contact!.externalId

    if (!contact) {
      read(true)
      if (!details.email && !details.externalId) {
        return { ...refused('contact-not-known'), possibleDuplicates: candidates }
      }
      const { id } = await db
        .insertInto('contacts')
        .values({
          ...{ email: null, externalId: null, firstName: null, lastName: null, phone: null },
          ...{ ...values, ownerId: null, createdBy: null },
          fields: JSON.stringify(details.fields),
          sharesEmail: (await othersWithEmail(db, details, false)).length > 0,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
      await addTagsTo(db, id, addTags)
      await addEvent(db, { contactId: id, kind: 'contact.added', details: { match, plugin } })
      return finish(id, 'added')
    }

    const after = { ...contact, ...values }
    if (!after.email && !after.externalId) throw notKnown()
    const hasNewEmail = after.email !== contact.email
    if (hasNewEmail || after.externalId !== contact.externalId) {
      const others = await othersWithEmail(db, after, contact.sharesEmail && !hasNewEmail)
      if (others.length) {
        const pairs = others.map((otherId) => ({
          ...{ contactId: contact.id, otherId, reason: 'received' },
        }))
        await showPairs(db, pairs)
        return {
          ...refused('contact-email-taken', 'email'),
          ...{ id: contact.id, possibleDuplicates: await duplicatesOf(db, contact.id) },
        }
      }
    }
    const emptied = Object.keys(filled).filter((name) => filled[name] === null)
    await db
      .updateTable('contacts')
      .set({
        ...{ ...values, changedAt: sql`now()` },
        fields: sql<string>`(fields || ${JSON.stringify(details.fields)}::jsonb)
          - ${emptied}::text[]`,
      })
      .where('id', '=', contact.id)
      .execute()
    const removedTags = await removeTagsFrom(db, contact.id, removeTags)
    const addedTags = await addTagsTo(db, contact.id, addTags)
    const changed = {
      ...changedDetails(fields, contact, values, filled),
      ...{ addedTags, removedTags },
    }
    await addChange(db, contact.id, changed, undefined, { match, plugin })
    return finish(contact.id, 'updated')
  } catch (error) {
    const { status, code, field } = error as { status?: number; code?: string; field?: string }
    if (!status || !code) throw error
    return refused(code, field)
  }

  async function finish(id: string, status: 'added' | 'updated'): Promise<SavedContact> {
    await findDuplicates(db, [id], ways)
    return { status, id, possibleDuplicates: await duplicatesOf(db, id) }
  }
}

const refused = (problem: string, field?: string): SavedContact => ({
  ...{ status: 'refused', problem, possibleDuplicates: [] },
  ...(field !== undefined && { field }),
})

/**
 * The one contact that these details are about. First the external ID decides, then the unique fields,
 * the email address, and the rules that people made. The first that finds someone counts. Without a
 * contact, `candidates` are all who can be meant. `match` says what they have in common.
 */
async function findOne(
  db: Kysely<Database>,
  details: Comparable,
  ways: PluginWays,
): Promise<{ contact?: Known; candidates: string[]; match?: Match }> {
  const { externalId, email } = details
  const one = async ({ id }: { id: string }, match: Match) => ({
    match,
    contact: (await db
      .selectFrom('contacts')
      .select([...comparable, 'sharesEmail'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow()) as Known,
    candidates: [],
  })
  const several = (found: Comparable[], match: Match) => ({
    ...{ match, candidates: found.map(({ id }) => id) },
  })
  const readBy = (column: 'externalId' | 'email', value: string) =>
    db
      .selectFrom('contacts')
      .select(comparable)
      .where(column, '=', value)
      .orderBy('id', 'desc')
      .execute() as Promise<Comparable[]>

  if (externalId) {
    const [found] = await readBy('externalId', externalId)
    if (found) return one(found, { by: 'externalId' })
    const merged = await db
      .selectFrom('oldExternalIds')
      .select('contactId as id')
      .where('externalId', '=', externalId)
      .executeTakeFirst()
    if (merged) return one(merged, { by: 'oldExternalId' })
  }

  const { rules, unique } = await readRules(db, ways)
  const byUnique = new Map<string, Comparable>()
  const names = new Set<string>()
  for (const { name } of unique) {
    const value = details.fields[name] as FieldValue | undefined
    if (value === undefined) continue
    for (const found of await findByUnique(db, name, value)) {
      if (haveOtherIds(details, found)) continue
      byUnique.set(found.id, found)
      names.add(name)
    }
  }
  if (byUnique.size) {
    const found = [...byUnique.values()]
    const match: Match = { by: 'unique', fields: [...names] }
    // When the email address points to one of them too, it is clear who is meant.
    const both = found.filter((contact) => email && contact.email === email)
    if (found.length === 1 || both.length === 1) {
      return one(both.length === 1 ? both[0]! : found[0]!, match)
    }
    return several(found, match)
  }

  if (email) {
    const all = await readBy('email', email)
    const found = all.filter((contact) => !haveOtherIds(details, contact))
    if (found.length === 1) return one(found[0]!, { by: 'email' })
    if (found.length > 1) {
      // The newest one without an external ID was added for this address before.
      const before = externalId ? undefined : found.find((contact) => !contact.externalId)
      return before ? one(before, { by: 'email' }) : several(found, { by: 'email' })
    }
  }

  for (const rule of rules) {
    const found = await findByRule(db, rule, details)
    if (!found.length) continue
    const [first] = found
    const isClear = found.length === 1 && !haveOtherIds(details, first!)
    const match: Match = { by: 'rule', fields: rule.parts.map(({ name }) => name) }
    return rule.action === 'update' && isClear ? one(first!, match) : several(found, match)
  }
  return { candidates: [] }
}

/** The contacts with this email address that cannot share it, in the same way as the database says. */
async function othersWithEmail(
  db: Kysely<Database>,
  { id, email, externalId }: Comparable,
  sharesEmail: boolean,
) {
  if (!email) return []
  const isNew = id === nobody.id
  const others = await db
    .selectFrom('contacts')
    .select(['id', 'externalId', 'sharesEmail'])
    .where('email', '=', email)
    .where('id', '<>', id)
    .execute()
  return others
    .filter((other) => !externalId || !other.externalId)
    .filter((other) => !(!isNew && other.id > id ? other.sharesEmail : sharesEmail))
    .map((other) => other.id)
}
