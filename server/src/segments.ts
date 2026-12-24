import type { Database, PluginContext, User } from '@vocator/plugin-kit/server'
import { Router, type Request } from 'express'
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely'
import { z } from 'zod'
import { record, type Kind } from './activity.ts'
import { addEvent } from './contact-events.ts'
import { maySeeSensitive } from './contact-fields.ts'
import { lockFields } from './contacts.ts'
import { Words } from './email-content.ts'
import { fail, isTaken } from './errors.ts'
import { notAllowed } from './permissions.ts'
import { findClosed, sensitiveSegments } from './rule-access.ts'
import { readSubjects, type PluginRules } from './rule-query.ts'
import { hideMoves, movedDetails, recount, segmentsIn, usersOf } from './segment-uses.ts'
import {
  allRules,
  areSame,
  isComplete,
  isGroup,
  mostRules,
  Rules,
  type RuleGroup,
  type Subject,
} from './rules.ts'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    segments: {
      id: Generated<string>
      name: string
      description: Generated<string>
      rules: ColumnType<RuleGroup, string | undefined, string>
      createdBy: string | null
      createdAt: Generated<Date>
      rulesChangedAt: Generated<Date>
      updatedAt: ColumnType<Date | null, never, Date>
      people: Generated<number>
      withEmail: Generated<number>
      withPhone: Generated<number>
      joined: Generated<number>
      left: Generated<number>
    }
    segmentCounts: {
      segmentId: string
      at: Generated<Date>
      people: number
      joined: number
      left: number
    }
    segmentMembers: { segmentId: string; contactId: string; joinedAt: Generated<Date> }
    segmentChoices: {
      segmentId: string
      contactId: string
      included: boolean
      chosenBy: string | null
      chosenAt: Generated<Date>
    }
  }
}

const pageSize = 50

/** One moment in the graph. For a day, a week or a month, it is the first day. */
interface Point {
  at: string
  people: number
  joined: number
  left: number
}

const Name = Words(100).pipe(z.string().trim().min(1))
const Description = Words(500).pipe(z.string().trim())
const NewSegment = z.object({
  name: Name,
  description: Description.default(''),
  rules: Rules.optional(),
})
const Changed = z.object({ name: Name, description: Description, rules: Rules }).partial()
const Copy = z.object({ name: Name, description: Description.optional() })
const Id = z.object({ id: z.uuid() })
const People = z.object({
  show: z.enum(['in', 'added', 'removed']).default('in'),
  page: z.int().min(1).max(1_000_000).default(1),
})
const ByHand = z.object({
  contactId: z.uuid(),
  /** Nothing leaves it to the rules again, from the next update on. */
  choice: z.enum(['in', 'out']).nullable(),
})

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  rules: PluginRules
  timeZone: () => Promise<string>
}

/** The routes of segments, at `/auth/api/segments`. */
export function segmentsRouter({ db, allow, rules: pluginRules, timeZone }: Options) {
  const router = Router()

  router.get('/', allow('segments.view'), async ({ user }, response) => {
    const segments = await db
      .selectFrom('segments')
      .select(['id', 'name', 'description', 'rules', 'rulesChangedAt', 'updatedAt'])
      .select(['people', 'withEmail', 'withPhone'])
      .orderBy((row) => row.fn('lower', ['name']))
      .execute()
    const closed = await findClosed(db, user, pluginRules)
    response.json(
      segments.map(({ rules, ...segment }) => ({
        ...segment,
        hasRules: rules.rules.length > 0,
        closed: closed.has(segment.id),
      })),
    )
  })

  /** What rules can be about, for the screen that makes them. */
  router.get('/about', allow('segments.view'), async ({ user }, response) => {
    const subjects = await readSubjects(db, pluginRules)
    const tags = await db
      .selectFrom('tags')
      .select(['id', 'name'])
      .orderBy((row) => row.fn('lower', ['name']))
      .execute()
    // Also who cannot sign in any more, because their contacts can still have them as the owner.
    const owners = await db.selectFrom('users').select(['id', 'name']).orderBy('name').execute()
    const segments = await db
      .selectFrom('segments')
      .select(['id', 'name'])
      .orderBy((row) => row.fn('lower', ['name']))
      .execute()
    const closed = await findClosed(db, user, pluginRules)
    response.json({
      subjects: subjects.filter(({ sensitive }) => !sensitive || maySeeSensitive(user)),
      ...{ tags, owners },
      segments: segments.filter(({ id }) => !closed.has(id)),
    })
  })

  router.post('/', allow('segments.edit'), async (request, response) => {
    const { name, description, rules } = NewSegment.parse(request.body)
    const id = await explain(() =>
      db.transaction().execute(async (transaction) => {
        if (rules) await checkRules(transaction, rules, request.user, pluginRules)
        const { id } = await transaction
          .insertInto('segments')
          .values({
            ...{ name, description, createdBy: request.user.id },
            ...(rules && { rules: JSON.stringify(rules) }),
          })
          .returning('id')
          .executeTakeFirstOrThrow()
        await write(transaction, request, 'segment.made', { id, name })
        return id
      }),
    )
    response.status(201).json({ id })
  })

  /** The segments of one contact, for its page. */
  router.get('/of/:id', allow('contacts.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    if (!user.may('segments.view')) throw notAllowed()
    await checkContact(db, user, id)
    const closed = await findClosed(db, user, pluginRules)
    const segments = await db
      .selectFrom('segments')
      .leftJoin('segmentMembers as member', (join) =>
        join.onRef('member.segmentId', '=', 'segments.id').on('member.contactId', '=', id),
      )
      .leftJoin('segmentChoices as choice', (join) =>
        join.onRef('choice.segmentId', '=', 'segments.id').on('choice.contactId', '=', id),
      )
      .leftJoin('users', 'users.id', 'choice.chosenBy')
      .select(['segments.id', 'segments.name', 'member.joinedAt', 'choice.included'])
      .select(['choice.chosenAt', 'users.name as chosenBy'])
      .where((row) =>
        row.or([row('member.contactId', 'is not', null), row('choice.contactId', 'is not', null)]),
      )
      .orderBy((row) => row.fn('lower', ['segments.name']))
      .execute()
    response.json(segments.filter((segment) => !closed.has(segment.id)))
  })

  router.get('/:id', allow('segments.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    const segment = await db
      .selectFrom('segments')
      .leftJoin('users', 'users.id', 'segments.createdBy')
      .select(['segments.id', 'segments.name', 'segments.description', 'segments.rules'])
      .select(['segments.rulesChangedAt', 'segments.updatedAt', 'segments.createdAt'])
      .select('users.name as createdBy')
      .select(['segments.people', 'segments.withEmail', 'segments.withPhone'])
      .select(['segments.joined', 'segments.left'])
      .where('segments.id', '=', id)
      .executeTakeFirst()
    if (!segment) throw noSegment()
    const { all } = await db
      .selectFrom('contacts')
      .select((row) => row.fn.countAll<string>().as('all'))
      .where('known', '=', true)
      .executeTakeFirstOrThrow()
    const closed = (await findClosed(db, user, pluginRules)).has(id)
    const { rules, ...rest } = segment
    response.json({ ...rest, closed, rules: closed ? null : rules, all: Number(all) })
  })

  /** How many people were in it, joined and left in each hour, day, week or month, for the graph. */
  router.get('/:id/history', allow('segments.view'), async ({ params }, response) => {
    const { id } = Id.parse(params)
    const { since } = await db
      .selectFrom('segmentCounts')
      .select((row) => row.fn.min('at').as('since'))
      .where('segmentId', '=', id)
      .executeTakeFirstOrThrow()
    if (!since) return void response.json({ unit: 'hour', points: [] })
    const days = (Date.now() - since.getTime()) / 86_400_000
    const unit = days <= 2 ? 'hour' : days <= 60 ? 'day' : days <= 400 ? 'week' : 'month'
    const zone = await timeZone()
    const { rows: points } = await sql<Point>`
      select ${
        unit === 'hour' ? sql`period` : sql`to_char(period at time zone ${zone}, 'YYYY-MM-DD')`
      } as at,
        (select people from segment_counts
          where segment_id = ${id} and at < date_add(period, step, ${zone})
          order by at desc limit 1) as people,
        coalesce(sum(joined), 0)::int as joined,
        coalesce(sum("left"), 0)::int as "left"
      from (
        select ${`1 ${unit}`}::interval as step, min(at) as first
        from segment_counts where segment_id = ${id}
      ) start
      cross join
        generate_series(date_trunc(${unit}, first, ${zone}), now(), step, ${zone}) as period
      left join segment_counts on segment_id = ${id}
        and at >= period and at < date_add(period, step, ${zone})
      group by period, step order by period`.execute(db)
    response.json({ unit, points })
  })

  router.patch('/:id', allow('segments.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { rules, ...values } = Changed.parse(request.body)
    await explain(() =>
      db.transaction().execute(async (transaction) => {
        if (rules) await checkRules(transaction, rules, request.user, pluginRules, id)
        const old = await transaction
          .selectFrom('segments')
          .select(['name', 'rules'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst()
        if (!old) throw noSegment()
        await checkOpen(transaction, request.user, pluginRules, id)
        const isNew = rules && !areSame(rules, old.rules)
        const change = {
          ...values,
          ...(isNew && { rules: JSON.stringify(rules), rulesChangedAt: sql<Date>`clock_timestamp()` }),
        }
        if (!Object.keys(change).length) return
        await transaction.updateTable('segments').set(change).where('id', '=', id).execute()
        await write(transaction, request, 'segment.changed', { id, name: values.name ?? old.name })
      }),
    )
    response.json({ id })
  })

  /** With the rules and who was added or removed by hand. The people come with the next update. */
  router.post('/:id/copy', allow('segments.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params)
    const { name, description } = Copy.parse(request.body)
    const id = await explain(() =>
      db.transaction().execute(async (transaction) => {
        await lockRules(transaction)
        const old = await transaction
          .selectFrom('segments')
          .select(['name', 'description', 'rules'])
          .where('id', '=', from)
          .executeTakeFirst()
        if (!old) throw noSegment()
        await checkOpen(transaction, request.user, pluginRules, from)
        const { id } = await transaction
          .insertInto('segments')
          .values({
            ...{ name, createdBy: request.user.id },
            description: description ?? old.description,
            rules: JSON.stringify(old.rules),
          })
          .returning('id')
          .executeTakeFirstOrThrow()
        await transaction
          .insertInto('segmentChoices')
          .columns(['segmentId', 'contactId', 'included', 'chosenBy', 'chosenAt'])
          .expression((row) =>
            row
              .selectFrom('segmentChoices')
              .select([sql<string>`${id}::uuid`.as('segmentId'), 'contactId', 'included'])
              .select(['chosenBy', 'chosenAt'])
              .where('segmentId', '=', from),
          )
          .execute()
        await write(transaction, request, 'segment.copied', { id, name }, { copyOf: old.name })
        return id
      }),
    )
    response.status(201).json({ id })
  })

  /** The other segments with a rule about this one. */
  router.get('/:id/use', allow('segments.view'), async ({ params }, response) => {
    const { id } = Id.parse(params)
    response.json({ segments: await usersOf(db, id) })
  })

  router.delete('/:id', allow('segments.delete'), async (request, response) => {
    const { id } = Id.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      await lockRules(transaction)
      // Without it, "not in this segment" would suddenly be everyone.
      if ((await usersOf(transaction, id)).length) {
        throw fail(409, 'Another segment uses this one.', 'segment-in-use')
      }
      const sensitive = await sensitiveSegments(transaction, pluginRules)
      const deleted = await transaction
        .deleteFrom('segments')
        .where('id', '=', id)
        .returning('name')
        .executeTakeFirst()
      if (!deleted) throw noSegment()
      if (sensitive.has(id)) await hideMoves(transaction, id)
      await write(transaction, request, 'segment.deleted', { id, name: deleted.name })
    })
    response.json({ id })
  })

  /** Who is in it now, or who someone added or removed by hand. */
  router.post('/:id/people', allow('contacts.view'), async ({ user, params, body }, response) => {
    const { id } = Id.parse(params)
    const { show, page } = People.parse(body)
    await checkReader(db, user, pluginRules, id)
    const people = db
      .selectFrom('contacts')
      .leftJoin('segmentMembers as member', (join) =>
        join.onRef('member.contactId', '=', 'contacts.id').on('member.segmentId', '=', id),
      )
      .leftJoin('segmentChoices as choice', (join) =>
        join.onRef('choice.contactId', '=', 'contacts.id').on('choice.segmentId', '=', id),
      )
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .$if(show === 'in', (query) => query.where('member.contactId', 'is not', null))
      .$if(show !== 'in', (query) => query.where('choice.included', '=', show === 'added'))
    const { total } = await people
      .select((row) => row.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow()
    const found = await people
      .select(who)
      .select(['member.joinedAt', 'choice.included'])
      .orderBy('member.joinedAt', (order) => order.desc().nullsLast())
      .orderBy('contacts.id', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute()
    response.json({ people: found, total: Number(total), pageSize })
  })

  /** This works right away, also before the next update. */
  router.post('/:id/by-hand', allow('contacts.view'), async ({ user, params, body }, response) => {
    const { id: segmentId } = Id.parse(params)
    const { contactId, choice } = ByHand.parse(body)
    if (!user.may('segments.edit')) throw notAllowed()
    await db.transaction().execute(async (transaction) => {
      // An update that runs now would otherwise not see this choice, and turn it back.
      const segment = await transaction
        .selectFrom('segments')
        .select(['id', 'name'])
        .where('id', '=', segmentId)
        .forUpdate()
        .executeTakeFirst()
      if (!segment) throw noSegment()
      await checkOpen(transaction, user, pluginRules, segmentId)
      await checkContact(transaction, user, contactId)
      if (!choice) {
        await transaction
          .deleteFrom('segmentChoices')
          .where('segmentId', '=', segmentId)
          .where('contactId', '=', contactId)
          .execute()
        return
      }
      const included = choice === 'in'
      const chosen = { included, chosenBy: user.id, chosenAt: sql<Date>`clock_timestamp()` }
      await transaction
        .insertInto('segmentChoices')
        .values({ segmentId, contactId, ...chosen })
        .onConflict((conflict) =>
          conflict.columns(['segmentId', 'contactId']).doUpdateSet(chosen),
        )
        .execute()
      const moved = included
        ? await transaction
            .insertInto('segmentMembers')
            .values({ segmentId, contactId })
            .onConflict((conflict) => conflict.doNothing())
            .returning('contactId')
            .execute()
        : await transaction
            .deleteFrom('segmentMembers')
            .where('segmentId', '=', segmentId)
            .where('contactId', '=', contactId)
            .returning('contactId')
            .execute()
      if (!moved.length) return
      const sensitive = await sensitiveSegments(transaction, pluginRules)
      await addEvent(transaction, {
        ...{ contactId, kind: included ? 'segment.joined' : 'segment.left', userId: user.id },
        details: movedDetails(segment, sensitive, 'user'),
      })
      await recount(transaction, contactId, included ? 1 : -1, segmentId)
    })
    response.json({ choice })
  })

  return router
}

const who = [
  'contacts.id',
  'contacts.firstName',
  'contacts.lastName',
  'contacts.email',
  'contacts.externalId',
] as const

/**
 * Rules point to other segments, so only one change of rules goes at a time. Two changes could
 * otherwise make a circle together, or point to a segment that someone deletes.
 */
const lockRules = (db: Kysely<Database>) =>
  sql`select pg_advisory_xact_lock(hashtext('segments.rules'))`.execute(db)

async function checkOpen(db: Kysely<Database>, user: User, plugins: PluginRules, id: string) {
  if ((await findClosed(db, user, plugins)).has(id)) throw notAllowed()
}

/** Whoever sees the people of a segment needs both permissions. */
async function checkReader(db: Kysely<Database>, user: User, plugins: PluginRules, id: string) {
  if (!user.may('segments.view')) throw notAllowed()
  const segment = await db
    .selectFrom('segments')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst()
  if (!segment) throw noSegment()
  await checkOpen(db, user, plugins, id)
}

/** An anonymous visitor is no contact yet, so they cannot be in a segment. */
async function checkContact(db: Kysely<Database>, user: User, id: string) {
  const contact = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', '=', id)
    .where('known', '=', true)
    .where(user.reach('contacts.view', 'contacts.ownerId'))
    .executeTakeFirst()
  if (!contact) throw fail(404, 'This contact does not exist.', 'no-contact')
}

/** Refuses rules that Vocator does not understand, or that this person may not use. */
async function checkRules(
  db: Kysely<Database>,
  rules: RuleGroup,
  user: User,
  plugins: PluginRules,
  id?: string,
) {
  await lockRules(db)
  // Before anything else, so nobody deletes a field in the meantime.
  await lockFields(db)
  const subjects = await readSubjects(db, plugins)
  if (allRules(rules).length > mostRules || !isWellMade(rules)) throw wrongRules()
  for (const rule of allRules(rules)) {
    const subject = subjects.find(({ on }) => on === rule.on)
    if (!isComplete(rule, subject) || !hasOptions(subject!, rule.value)) throw wrongRules()
    if (subject!.sensitive && !maySeeSensitive(user)) throw notAllowed()
  }
  const wanted = segmentsIn(rules)
  if (!wanted.length) return
  const closed = await findClosed(db, user, plugins)
  if (wanted.some((other) => closed.has(other))) throw notAllowed()
  const segments = await db.selectFrom('segments').select(['id', 'rules']).execute()
  const others = new Map(segments.map(({ id, rules }) => [id, segmentsIn(rules)]))
  if (wanted.some((other) => !others.has(other))) throw noSegment()
  if (id && reaches(others, wanted, id)) {
    throw fail(400, 'A segment cannot be about itself.', 'segment-circle')
  }
}

/** Whether a segment is found by going from one to the next. */
function reaches(others: Map<string, string[]>, from: string[], id: string) {
  const seen = new Set<string>()
  const left = [...from]
  for (let next = left.pop(); next; next = left.pop()) {
    if (next === id) return true
    if (seen.has(next)) continue
    seen.add(next)
    left.push(...(others.get(next) ?? []))
  }
  return false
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

const write = (
  db: Kysely<Database>,
  { user, ip }: Request,
  kind: Kind,
  subject: { id: string; name: string },
  details?: Record<string, unknown>,
) => record(db, { kind, userId: user.id, subject, address: ip, details })

async function explain<Result>(work: () => Promise<Result>) {
  try {
    return await work()
  } catch (error) {
    if (!isTaken(error)) throw error
    throw fail(409, 'There is already a segment with this name.', 'segment-name-taken')
  }
}

const noSegment = () => fail(404, 'This segment does not exist.', 'no-segment')
const wrongRules = () => fail(400, 'A rule is not finished.', 'segment-rules')
