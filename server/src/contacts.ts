import type { Database, PluginContext, User } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import { sql, type Kysely, type SelectQueryBuilder, type SqlBool } from 'kysely'
import { z } from 'zod'
import { changes, record } from './activity.ts'
import { Email } from './auth.ts'
import { addEvent, type Change as Changed, type ContactChanges } from './contact-events.ts'
import {
  readFields,
  readValues,
  visibleValues,
  type ContactField,
  type FieldTypes,
} from './contact-fields.ts'
import { Words } from './email-content.ts'
import { fail, isTaken } from './errors.ts'
import type { FieldValue } from './field-types.ts'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactColumns: { userId: string; columns: string[] }
  }
}

const pageSize = 50

/** Nothing in it is the same as empty. */
const Text = (most: number) => Words(most).pipe(z.string().trim())
const orEmpty = <Schema extends z.ZodType<string, string>>(schema: Schema) =>
  z
    .union([z.null(), z.string().regex(/^\s*$/), schema])
    .transform((value) => value?.trim() || null)
    .optional()

const TagNames = z.array(Text(60).pipe(z.string().min(1))).max(100)

/** What is left out stays as it is. */
const Change = z.object({
  email: orEmpty(z.string().max(254).pipe(Email)),
  externalId: orEmpty(Text(200)),
  firstName: orEmpty(Text(200)),
  lastName: orEmpty(Text(200)),
  phone: orEmpty(Text(50).pipe(z.string().regex(/\d/))),
  ownerId: z.uuid().nullable().optional(),
  /** Only what is different, so two people can add a tag at the same time. */
  addTags: TagNames.optional(),
  removeTags: TagNames.optional(),
  /** The values of custom fields, by name. `null` empties one, and the others stay. */
  fields: z.record(z.string(), z.unknown()).optional(),
})

const Search = z.object({
  query: Words(200).default(''),
  sort: z.enum(['activity', 'added', 'name']).default('activity'),
  down: z.boolean().default(true),
  page: z.int().min(1).max(1_000_000).default(1),
  anonymous: z.boolean().default(false),
})

const Unique = z.object({
  id: z.uuid().optional(),
  fields: z.record(z.string(), z.unknown()),
})
const Id = z.object({ id: z.uuid() })
const Columns = z.object({ columns: z.array(z.string().max(200)).max(200) })

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  fieldTypes: FieldTypes
}

/** The routes of contacts, at `/auth/api/contacts`. What someone types is never in an address. */
export function contactsRouter({ db, allow, fieldTypes }: Options) {
  const router = Router()

  // Also the number of the page is in here, so this is a POST that changes nothing.
  router.post('/search', allow('contacts.view'), async ({ user, body }, response) => {
    const { query, sort, down, page, anonymous } = Search.parse(body)
    const visible = db
      .selectFrom('contacts')
      .where(user.reach('contacts.view', 'contacts.ownerId'))
    const known = visible.where('known', '=', true)
    let found = anonymous ? visible : known
    for (const words of wordsOf(query)) {
      found = found.where((row) =>
        row.or(
          words.flatMap((word) => {
            const wanted = sql<string>`lower(${pattern(word)})`
            return [row('search', 'like', wanted), row('fieldsSearch', 'like', wanted)]
          }),
        ),
      )
    }
    const direction = down ? 'desc' : 'asc'
    const contacts = await found
      .leftJoin('users', 'users.id', 'contacts.ownerId')
      .select(fields)
      .select(tagsOf)
      // The least active first is the other way round, so it starts with who never did anything.
      .$if(sort === 'activity', (query) =>
        query.orderBy('activeAt', (order) =>
          down ? order.desc().nullsLast() : order.asc().nullsFirst(),
        ),
      )
      // The id is in the order in which contacts were added.
      .$if(sort === 'name', (query) =>
        query.orderBy('sortName', (order) => (down ? order.desc() : order.asc()).nullsLast()),
      )
      .orderBy('contacts.id', direction)
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute()
    const total = await count(found)
    const custom = await readFields(db)
    response.json({
      contacts: contacts.map((contact) => withVisible(contact, custom, user)),
      ...{ total, pageSize },
    })
  })

  /** What the screens need to know once. It has nothing about a contact. */
  router.get('/about', allow('contacts.view'), async ({ user }, response) => {
    const owners = await possibleOwners(db).orderBy('users.name').execute()
    const tags = await db
      .selectFrom('tags')
      .select('name')
      .where((row) =>
        row.exists(row.selectFrom('contactTags').whereRef('tagId', '=', 'tags.id').select('tagId')),
      )
      .orderBy((row) => row.fn('lower', ['name']))
      .execute()
    const chosen = await db
      .selectFrom('contactColumns')
      .select('columns')
      .where('userId', '=', user.id)
      .executeTakeFirst()
    const visitor = await db
      .selectFrom('contacts')
      .select('id')
      .where('known', '=', false)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .limit(1)
      .executeTakeFirst()
    response.json({
      owners,
      tags: tags.map(({ name }) => name),
      fields: await readFields(db),
      maySeeSensitive: user.may('contacts.sensitive'),
      /** Nothing until someone chooses. */
      columns: chosen?.columns ?? null,
      hasAnonymous: Boolean(visitor),
    })
  })

  router.put('/columns', allow('contacts.view', { reach: false }), async (request, response) => {
    const { columns } = Columns.parse(request.body)
    await db
      .insertInto('contactColumns')
      .values({ userId: request.user.id, columns })
      .onConflict((conflict) => conflict.column('userId').doUpdateSet({ columns }))
      .execute()
    response.json({ columns })
  })

  router.post('/', allow('contacts.edit', { reach: false }), async ({ user, body }, response) => {
    const { addTags = [], removeTags: _, fields: given = {}, ...values } = Change.parse(body)
    // An anonymous visitor only comes from a website.
    if (!values.email && !values.externalId) throw notKnown()
    // Someone who only sees some contacts would otherwise lose sight of the new one.
    if (!values.ownerId && user.permissions['contacts.edit'] !== 'all' && !user.admin) {
      values.ownerId = user.id
    }
    const id = await explain(() =>
      db.transaction().execute(async (transaction) => {
        await checkOwner(transaction, values.ownerId)
        const filled = readValues(await lockFields(transaction), given, user, true, fieldTypes)
        const { id } = await transaction
          .insertInto('contacts')
          .values({
            ...values,
            createdBy: user.id,
            fields: JSON.stringify(withoutEmpty(filled)),
          })
          .returning('id')
          .executeTakeFirstOrThrow()
        await addTagsTo(transaction, id, addTags)
        await addEvent(transaction, { contactId: id, kind: 'contact.added', userId: user.id })
        return id
      }),
    )
    response.status(201).json({ id })
  })

  // A unique field does not refuse a value that is used twice, but the form warns about it. Like a
  // taken email address, it only says that the value is used, and not by whom.
  router.post(
    '/used-values',
    allow('contacts.edit', { reach: false }),
    async ({ user, body }, response) => {
      const { id, fields: given } = Unique.parse(body)
      const unique = (await readFields(db)).filter(({ name, isUnique }) => isUnique && name in given)
      const wanted = Object.fromEntries(unique.map(({ name }) => [name, given[name]]))
      const values = withoutEmpty(readValues(unique, wanted, user, false, fieldTypes))
      const used: string[] = []
      for (const [name, value] of Object.entries(values)) {
        const other = await db
          .selectFrom('contacts')
          .select('id')
          .where(sql<boolean>`fields @> ${JSON.stringify({ [name]: value })}::jsonb`)
          .$if(id !== undefined, (query) => query.where('id', '<>', id!))
          .limit(1)
          .executeTakeFirst()
        if (other) used.push(name)
      }
      response.json({ used })
    },
  )

  router.get('/:id', allow('contacts.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    const contact = await db
      .selectFrom('contacts')
      .leftJoin('users', 'users.id', 'contacts.ownerId')
      .leftJoin('users as maker', 'maker.id', 'contacts.createdBy')
      .select(fields)
      .select(tagsOf)
      .select('maker.name as createdBy')
      .select(mayDo(user, 'contacts.edit').as('mayEdit'))
      .select(mayDo(user, 'contacts.delete').as('mayDelete'))
      .where('contacts.id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst()
    if (!contact) throw noContact()
    response.json(withVisible(contact, await readFields(db), user))
  })

  router.patch('/:id', allow('contacts.edit'), async ({ user, params, body }, response) => {
    const { id } = Id.parse(params)
    const { addTags = [], removeTags = [], fields: given = {}, ...values } = Change.parse(body)
    await explain(() =>
      db.transaction().execute(async (transaction) => {
        // Before the contact, in the same order as a change of a field, so they never block each other.
        const custom = await lockFields(transaction)
        const old = await transaction
          .selectFrom('contacts')
          .select([...mainFields, 'ownerId', 'fields'])
          .where('id', '=', id)
          .where(user.reach('contacts.edit', 'contacts.ownerId'))
          .forUpdate()
          .executeTakeFirst()
        if (!old) throw noContact()
        const { email, externalId } = { ...old, ...withoutMissing(values) }
        // An anonymous visitor can have tags and an owner, but no details of a person.
        const { ownerId, ...details } = withoutMissing(values)
        const isPersonal = Object.keys({ ...details, ...given }).length > 0
        if (!email && !externalId && isPersonal) throw notKnown()
        await checkOwner(transaction, ownerId)
        const filled = readValues(custom, given, user, false, fieldTypes)
        const emptied = Object.keys(filled).filter((name) => filled[name] === null)
        await transaction
          .updateTable('contacts')
          .set({ ...withoutMissing(values), changedAt: sql`now()` })
          // Only what is different, so two people can change another field at the same time.
          .$if(Object.keys(filled).length > 0, (query) =>
            query.set({
              fields: sql<string>`(fields || ${JSON.stringify(withoutEmpty(filled))}::jsonb)
                - ${emptied}::text[]`,
            }),
          )
          .where('id', '=', id)
          .execute()
        const removedTags = await removeTagsFrom(transaction, id, removeTags)
        const addedTags = await addTagsTo(transaction, id, addTags)
        const newOwner = ownerId === undefined ? old.ownerId : ownerId
        const changed: ContactChanges = {
          main: changes(pick(old), pick({ ...old, ...details })) as Record<string, Changed<string>>,
          fields: changedFields(custom, old.fields as Record<string, FieldValue>, filled),
          ...(newOwner !== old.ownerId && {
            owner: [await nameOf(transaction, old.ownerId), await nameOf(transaction, newOwner)],
          }),
          ...{ addedTags, removedTags },
        }
        // Saving a form without a change is nothing that happened.
        if (Object.values(changed).some((part) => Object.keys(part).length)) {
          await addEvent(transaction, {
            ...{ contactId: id, kind: 'contact.changed', userId: user.id, details: changed },
          })
        }
      }),
    )
    // Someone who gives a contact to a colleague may not see it any more.
    const visible = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst()
    response.json({ id, visible: Boolean(visible) })
  })

  /** Nothing about the person stays, so the activity log only says how many. */
  router.delete('/:id', allow('contacts.delete'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { user } = request
    await db.transaction().execute(async (transaction) => {
      const deleted = await transaction
        .deleteFrom('contacts')
        .where('id', '=', id)
        .where(user.reach('contacts.delete', 'contacts.ownerId'))
        .returning('id')
        .executeTakeFirst()
      if (!deleted) throw noContact()
      await record(transaction, {
        ...{ kind: 'contact.deleted', userId: user.id, address: request.ip },
        details: { contacts: 1 },
      })
    })
    response.json({ id })
  })

  return router
}

/**
 * Everything that a contact does themselves goes through here, such as opening an email. A change by a
 * colleague is no activity. Within a minute nothing is saved again, because a visitor who looks at ten
 * pages would otherwise change the contact ten times.
 */
export async function contactWasActive(db: Kysely<Database>, contactId: string, at = new Date()) {
  await db
    .updateTable('contacts')
    .set({ activeAt: at })
    .where('id', '=', contactId)
    .where((row) =>
      row.or([
        row('activeAt', 'is', null),
        row('activeAt', '<', new Date(at.getTime() - 60_000)),
      ]),
    )
    .execute()
}

async function count(contacts: SelectQueryBuilder<Database, 'contacts', object>) {
  const { total } = await contacts
    .select((row) => row.fn.countAll<string>().as('total'))
    .executeTakeFirstOrThrow()
  return Number(total)
}

const fields = [
  'contacts.id',
  'contacts.email',
  'contacts.externalId',
  'contacts.firstName',
  'contacts.lastName',
  'contacts.phone',
  'contacts.ownerId',
  'users.name as owner',
  'contacts.createdAt',
  'contacts.activeAt',
  'contacts.fields',
] as const

const tagsOf = sql<string[]>`array(
  select tags.name from contact_tags join tags on tags.id = tag_id
  where contact_id = contacts.id order by lower(tags.name)
)`.as('tags')

/** A field cannot change or go away until the values are saved. */
async function lockFields(db: Kysely<Database>) {
  await sql`lock table contact_fields in share mode`.execute(db)
  return readFields(db)
}

const withoutEmpty = (values: Record<string, FieldValue | null>) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null))

const withVisible = <Contact extends { fields: Record<string, unknown> }>(
  contact: Contact,
  fields: Awaited<ReturnType<typeof readFields>>,
  user: User,
) => ({
  ...contact,
  fields: visibleValues(fields, contact.fields as Record<string, FieldValue>, user),
})

/** Whether someone may do this with the contact in the row. Without an owner, it is of nobody. */
export const mayDo = (user: User, permission: string) =>
  sql<boolean>`coalesce(${user.reach(permission, 'contacts.ownerId')}, false)`

/**
 * What a contact has to have, in any order. Each is a list of ways to write it: a phone number is also
 * found by its digits.
 */
function wordsOf(query: string) {
  const digits = query.replace(/\D/g, '')
  if (digits.length > 2 && /^[\d\s()+./-]+$/.test(query)) return [[query.trim(), digits]]
  return query
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => [word])
}

const pattern = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`

const isOneOf = (names: string[]) =>
  sql<SqlBool>`lower(name) in (select lower(wanted) from unnest(${names}::text[]) wanted)`

const mainFields = ['email', 'externalId', 'firstName', 'lastName', 'phone'] as const
type Main = Record<(typeof mainFields)[number], string | null>

const pick = (values: Main) =>
  Object.fromEntries(mainFields.map((name) => [name, values[name]])) as Main

/** What is different in the custom fields. Of a sensitive one, only that it changed. */
function changedFields(
  fields: ContactField[],
  before: Record<string, FieldValue>,
  after: Record<string, FieldValue | null>,
): ContactChanges['fields'] {
  return Object.fromEntries(
    fields.flatMap(({ name, sensitive }) => {
      if (after[name] === undefined) return []
      const change: Changed = [before[name] ?? null, after[name]]
      if (JSON.stringify(change[0]) === JSON.stringify(change[1])) return []
      return [[name, sensitive ? null : change]]
    }),
  )
}

async function nameOf(db: Kysely<Database>, userId: string | null) {
  if (!userId) return null
  const user = await db.selectFrom('users').select('name').where('id', '=', userId).executeTakeFirst()
  return user?.name ?? null
}

/** The names of these tags, in the order of the alphabet. */
async function namesOfTags(db: Kysely<Database>, tags: { tagId: string }[]) {
  if (!tags.length) return []
  const ids = tags.map(({ tagId }) => tagId)
  const named = await db
    .selectFrom('tags')
    .select('name')
    .where('id', 'in', ids)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute()
  return named.map(({ name }) => name)
}

/** Gives the names of the tags that the contact had. */
async function removeTagsFrom(db: Kysely<Database>, contactId: string, names: string[]) {
  if (!names.length) return []
  const removed = await db
    .deleteFrom('contactTags')
    .where('contactId', '=', contactId)
    .where('tagId', 'in', (row) => row.selectFrom('tags').select('id').where(isOneOf(names)))
    .returning('tagId')
    .execute()
  return namesOfTags(db, removed)
}

/**
 * Uses a tag that is there already, also when it has other capitals. Gives the names of the tags that
 * the contact did not have yet.
 */
async function addTagsTo(db: Kysely<Database>, contactId: string, names: string[]) {
  if (!names.length) return []
  // In one order, so two people who add the same new tags never wait for each other.
  await sql`
    insert into tags (name)
    select distinct on (lower(wanted)) wanted from unnest(${names}::text[]) wanted
    order by lower(wanted)
    on conflict do nothing`.execute(db)
  const added = await db
    .insertInto('contactTags')
    .columns(['contactId', 'tagId'])
    .expression((row) =>
      row
        .selectFrom('tags')
        .select([sql<string>`${contactId}::uuid`.as('contactId'), 'id as tagId'])
        .where(isOneOf(names)),
    )
    .onConflict((conflict) => conflict.doNothing())
    .returning('tagId')
    .execute()
  return namesOfTags(db, added)
}

/** Colleagues who can sign in, and whose role lets them see contacts. */
const possibleOwners = (db: Kysely<Database>) =>
  db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name'])
    .where('active', '=', true)
    .where(sql<SqlBool>`(admin or permissions ? 'contacts.view')`)

async function checkOwner(db: Kysely<Database>, ownerId?: string | null) {
  if (!ownerId) return
  const owner = await possibleOwners(db).where('users.id', '=', ownerId).executeTakeFirst()
  if (!owner) throw fail(400, 'This person cannot be an owner.', 'no-owner')
}

const withoutMissing = <Values extends object>(values: Values) =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as Partial<Values>

/** Says which field another contact has already. */
async function explain<Result>(work: () => Promise<Result>) {
  try {
    return await work()
  } catch (error) {
    if (!isTaken(error)) throw error
    if ((error as { constraint?: string }).constraint === 'contacts_external_id_key') {
      throw fail(409, 'Another contact has this external ID.', 'external-id-taken')
    }
    throw fail(409, 'Another contact has this email address.', 'contact-email-taken')
  }
}

export const noContact = () => fail(404, 'This contact does not exist.', 'no-contact')
const notKnown = () =>
  fail(400, 'A contact needs an email address or an external ID.', 'contact-not-known')
