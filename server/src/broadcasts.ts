import { emails } from '@vocator/emails'
import type { Database, PluginContext, User } from '@vocator/plugin-kit/server'
import { Router, type Request } from 'express'
import {
  sql,
  type ColumnType,
  type Generated,
  type Kysely,
  type Selectable,
  type SqlBool,
} from 'kysely'
import { z } from 'zod'
import { record, type Kind } from './activity.ts'
import { countReports, type Bounces } from './bounces.ts'
import { addPeople, countAudience, type Audience } from './broadcast-people.ts'
import { noEmail } from './emails.ts'
import { fail } from './errors.ts'
import type { EmailLimit } from './email-limit.ts'
import type { Mail } from './mail.ts'
import { findUser, notAllowed } from './permissions.ts'
import { findClosed, noSegment } from './rule-access.ts'
import type { PluginRules } from './rule-query.ts'
import { isRunning } from './run-once.ts'
import { settingsProblems, type Sending, type SendProblem, type SentStatus } from './sending.ts'

interface Segment {
  id: string
  name: string
}

export type BroadcastStatus = 'planned' | 'sending' | 'paused' | 'sent' | 'stopped'
/**
 * Why Vocator paused a broadcast by itself: the page that sent it was closed, who sent it may not do so
 * any more, the mail service refuses every email, or too many came back or were marked as spam.
 */
export type BroadcastProblem = 'closed' | 'no-right' | 'bounces' | 'spam' | SendProblem

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** An email to everyone in one or more segments. */
    broadcasts: {
      id: string
      emailId: string | null
      name: string
      segments: ColumnType<Segment[], string, string>
      without: ColumnType<Segment[], string, string>
      again: boolean
      way: 'background' | 'browser'
      status: Generated<BroadcastStatus>
      problem: ColumnType<BroadcastProblem | null, string | null | undefined, string | null>
      startAt: Generated<Date>
      startedAt: Date | null
      endedAt: Date | null
      seenAt: Date | null
      total: number | null
      /** How many people were left out at the start, because they got enough marketing emails. */
      limited: Generated<number>
      userId: string | null
      userName: string
      createdAt: Generated<Date>
      /** Someone saw how many came back, and continued it. */
      ignoresReports: Generated<boolean>
      /** For the email that says that it paused. */
      language: string | null
    }
  }
}

/** Without a word from the page for so long, nobody is sending from it any more. */
const mostSilence = 60
/** For how many seconds of emails a page asks at once, so it can show how far it is. */
const perRequest = 2
/** No plan is further away than this, so a wrong year is noticed. */
const mostDays = 366

const Id = z.object({ id: z.uuid() })
const Segments = z.array(z.uuid()).max(100)
const People = z.object({
  email: z.uuid(),
  segments: Segments.min(1),
  without: Segments.default([]),
  again: z.boolean().default(false),
})
const NewBroadcast = People.extend({
  /** Made by the screen, so an answer that got lost never means a second broadcast. */
  id: z.uuid(),
  /** Without it, it starts now. */
  startAt: z.iso.datetime({ offset: true }).optional(),
  way: z.enum(['background', 'browser']),
})
const Way = z.object({ way: z.enum(['background', 'browser']) })
const OfEmail = z.object({ email: z.uuid() })

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  rules: PluginRules
  mail: Mail
  sending: Sending
  /** How many emails go out in a second. */
  pace: () => Promise<number>
  /** After how many marketing emails someone is left out. */
  limit: EmailLimit['today']
  bounces: Pick<Bounces, 'whenPaused'>
  publicUrl: string
}

/** Sends an email to everyone in segments, at `/auth/api/broadcasts`. */
export function createBroadcasts(options: Options) {
  const { db, allow, rules, mail, sending, pace, limit, bounces, publicUrl } = options
  const router = Router()

  async function readAudience(user: User, { email: id, ...wanted }: z.output<typeof People>) {
    if (!user.may('segments.view') || !user.may('contacts.view')) throw notAllowed()
    const email = await db
      .selectFrom('emails')
      .select(['name', 'kind', 'publishedRevision'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!email) throw noEmail()
    if (!email.publishedRevision) {
      throw fail(409, 'Publish this email before you send it.', 'not-published')
    }
    const ids = [...wanted.segments, ...wanted.without]
    const found = await db
      .selectFrom('segments')
      .select(['id', 'name'])
      .where('id', 'in', ids)
      .execute()
    // How many people are in it would give away what is in a sensitive field.
    const closed = await findClosed(db, user, rules)
    if (ids.some((id) => closed.has(id))) throw notAllowed()
    const named = (ids: string[]) =>
      [...new Set(ids)].map((id) => {
        const segment = found.find((segment) => segment.id === id)
        if (!segment) throw noSegment()
        return segment
      })
    return {
      name: email.name,
      segments: named(wanted.segments),
      without: named(wanted.without),
      audience: { emailId: id, kind: email.kind, ...wanted, limit: await limit() } satisfies Audience,
    }
  }

  router.get('/', allow('emails.view'), async ({ user, query }, response) => {
    const { email } = OfEmail.parse(query)
    await pauseClosed(db)
    response.json(await list(db, user, rules, { email }))
  })

  router.get('/:id', allow('emails.view'), async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    await pauseClosed(db)
    response.json(await readOne(user, id))
  })

  async function readOne(user: User, id: string) {
    const [broadcast] = await list(db, user, rules, { id })
    if (!broadcast) throw noBroadcast()
    return broadcast
  }

  router.post('/count', allow('emails.send'), async ({ user, body }, response) => {
    const { audience } = await readAudience(user, People.parse(body))
    response.json(await countAudience(db, audience, user))
  })

  router.post('/', allow('emails.send'), async (request, response) => {
    const { user } = request
    const { id, startAt, way, ...people } = NewBroadcast.parse(request.body)
    const { name, segments, without, audience } = await readAudience(user, people)
    if (!(await mail.canSend())) {
      throw fail(409, 'This Vocator cannot send email yet.', 'cannot-email')
    }
    const start = startAt === undefined ? undefined : new Date(startAt)
    if (start && start.getTime() < Date.now()) {
      throw fail(400, 'Choose a moment that is still to come.', 'moment-past')
    }
    if (start && start.getTime() > Date.now() + mostDays * 24 * 60 * 60_000) {
      throw fail(400, 'Choose a moment within a year.', 'moment-far')
    }
    await db.transaction().execute(async (transaction) => {
      const added = await transaction
        .insertInto('broadcasts')
        .values({
          ...{ id, emailId: audience.emailId, name, again: audience.again },
          ...{ segments: JSON.stringify(segments), without: JSON.stringify(without) },
          ...{ userId: user.id, userName: user.name, ...(start && { startAt: start }) },
          language: request.headers['accept-language']?.slice(0, 100),
          // Nobody keeps a page open for a moment that is still to come.
          way: start ? 'background' : way,
          ...(!start && way === 'browser' && { seenAt: sql<Date>`now()` }),
        })
        .onConflict((conflict) => conflict.column('id').doNothing())
        .returning('id')
        .executeTakeFirst()
      if (!added) return
      const kind = start ? 'broadcast.planned' : 'broadcast.sent'
      await write(transaction, request, kind, { emailId: audience.emailId, name })
    })
    response.status(201).json(await readOne(user, id))
  })

  /** Changes a broadcast that did not end, and writes down who did it. */
  async function change(
    request: Request,
    { kind, from }: { kind: Kind; from: BroadcastStatus[] },
    apply: (transaction: Kysely<Database>, row: Row) => Promise<unknown>,
  ) {
    const { id } = Id.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      const row = await transaction
        .selectFrom('broadcasts')
        .selectAll()
        .where('id', '=', id)
        // An email that goes out now refers to this row, and stopping waits for that email. With a
        // stronger lock, they would wait for each other.
        .forNoKeyUpdate()
        .executeTakeFirst()
      if (!row) throw noBroadcast()
      // Someone else did the same, or it is done by now. The answer shows how it is.
      if (!from.includes(row.status)) return
      await apply(transaction, row)
      await write(transaction, request, kind, row)
    })
    return readOne(request.user, id)
  }

  router.post('/:id/pause', allow('emails.send'), async (request, response) => {
    const paused = await change(
      request,
      { kind: 'broadcast.paused', from: ['sending'] },
      (transaction, { id }) =>
        transaction
          .updateTable('broadcasts')
          .set({ status: 'paused', problem: null })
          .where('id', '=', id)
          .execute(),
    )
    response.json(paused)
  })

  router.post('/:id/continue', allow('emails.send'), async (request, response) => {
    const { way } = Way.parse(request.body)
    const { user } = request
    const going = await change(
      request,
      { kind: 'broadcast.continued', from: ['paused'] },
      async (transaction, { id, startedAt, problem }) => {
        const sawReports = problem === 'bounces' || problem === 'spam'
        await transaction
          .updateTable('broadcasts')
          .set({ status: startedAt ? 'sending' : 'planned', problem: null, way })
          .set({ seenAt: way === 'browser' ? sql`now()` : null })
          .set(sawReports ? { ignoresReports: true } : {})
          // Before the start, it goes to the people that this person may reach.
          .set(startedAt ? {} : { userId: user.id, userName: user.name })
          .where('id', '=', id)
          .execute()
      },
    )
    response.json(going)
  })

  router.post('/:id/stop', allow('emails.send'), async (request, response) => {
    const stopped = await change(
      request,
      { kind: 'broadcast.stopped', from: ['planned', 'sending', 'paused'] },
      async (transaction, { id }) => {
        await transaction
          .updateTable('broadcasts')
          .set({ status: 'stopped', problem: null, endedAt: sql`now()` })
          .where('id', '=', id)
          .execute()
        // Nothing happened to these people. The ones that failed for now have that in their timeline.
        await sql`
          with gone as (
            delete from sent_emails where broadcast_id = ${id} and status = 'waiting'
            returning id, contact_id, tries
          )
          delete from contact_events using gone
          where gone.tries > 0 and contact_events.contact_id = gone.contact_id
            and kind = 'email.waiting' and details #>> '{email,sent}' = gone.id::text`.execute(
          transaction,
        )
      },
    )
    response.json(stopped)
  })

  /** Sends the next few emails, for a page that stays open. It says how far it is. */
  router.post('/:id/next', allow('emails.send'), async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    const taken = await db
      .updateTable('broadcasts')
      .set({ seenAt: sql`now()` })
      .where('id', '=', id)
      .where('way', '=', 'browser')
      .where('status', 'in', ['planned', 'sending'])
      .returning('status')
      .executeTakeFirst()
    if (taken) {
      if (taken.status === 'planned') await begin(id)
      await sending.settleStuck()
      const most = Math.min(100, (await pace()) * perRequest)
      const results = await sending.sendSome(sql<SqlBool>`broadcast_id = ${id}`, { most })
      await finish()
      const busy = results?.some(({ isServiceBusy }) => isServiceBusy)
      const isEmpty = !results?.length
      // It is of no use to ask again right away.
      const wait = busy ? 60 : isEmpty ? 5 : 0
      return void response.json({ ...(await readOne(user, id)), wait })
    }
    response.json({ ...(await readOne(user, id)), wait: 0 })
  })

  /** Looks who is in the segments now, and lets their emails wait. From then on nobody comes in. */
  const begin = (id: string) =>
    db.transaction().execute(async (transaction) => {
      const row = await transaction
        .selectFrom('broadcasts')
        .selectAll()
        .where('id', '=', id)
        .where('status', '=', 'planned')
        .where('startAt', '<=', sql<Date>`now()`)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst()
      if (!row) return
      const pause = (problem: BroadcastProblem) =>
        transaction
          .updateTable('broadcasts')
          .set({ status: 'paused', problem })
          .where('id', '=', id)
          .execute()
      const email =
        row.emailId &&
        (await transaction
          .selectFrom('emails')
          .select('kind')
          .where('id', '=', row.emailId)
          .executeTakeFirst())
      if (!email) return void (await pause('no-email'))
      // Their role can be another one by now.
      const user = row.userId ? await findUser(transaction, row.userId) : undefined
      const needed = ['emails.send', 'segments.view', 'contacts.view']
      if (!user || !needed.every((permission) => user.may(permission))) {
        return void (await pause('no-right'))
      }
      const audience: Audience = {
        ...{ emailId: row.emailId!, kind: email.kind, again: row.again },
        segments: row.segments.map(({ id }) => id),
        without: row.without.map(({ id }) => id),
        limit: await limit(),
      }
      const added = await addPeople(transaction, audience, user, row)
      await transaction
        .updateTable('broadcasts')
        .set({ status: 'sending', ...added, startedAt: sql`now()` })
        .where('id', '=', id)
        .execute()
    })

  /** Starts everything whose moment came. */
  async function beginAll() {
    const due = await db
      .selectFrom('broadcasts')
      .select('id')
      .where('status', '=', 'planned')
      .where('way', '=', 'background')
      .where('startAt', '<=', sql<Date>`now()`)
      .orderBy('startAt')
      .execute()
    for (const { id } of due) await begin(id)
  }

  /** Ends the broadcasts with nothing left to send. */
  const finish = () =>
    db
      .updateTable('broadcasts')
      .set({ status: 'sent', endedAt: sql`now()` })
      .where('status', '=', 'sending')
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('sentEmails')
              .select('sentEmails.id')
              .whereRef('broadcastId', '=', 'broadcasts.id')
              .where('sentEmails.status', 'in', ['waiting', 'sending']),
          ),
        ),
      )
      .execute()

  bounces.whenPaused(async (id) => {
    const row = await db
      .selectFrom('broadcasts')
      .innerJoin('users', 'users.id', 'userId')
      .select(['broadcasts.name', 'emailId', 'problem', 'broadcasts.language'])
      .select(['users.name as to', 'users.email as address'])
      .where('broadcasts.id', '=', id)
      .where('users.active', '=', true)
      .executeTakeFirst()
    if (!row || !(await mail.canSend())) return
    const { to, address, name, emailId, language } = row
    const { sent, bounced, spam } = await countReports(db, id)
    const isSpam = row.problem === 'spam'
    const message = await emails(language).broadcastPaused({
      ...{ name: to, email: name, isSpam, sent, count: isSpam ? spam : bounced },
      link: `${publicUrl}/auth/emails/${emailId}?tab=send`,
    })
    await mail.send({ to: address, ...message })
  })

  return {
    router,

    /** Sends everything that waits and starts what is planned, for the command `email:send`. */
    async run(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
      const stuck = await sending.settleStuck()
      const problems = new Map<SendProblem, number>()
      let tried = 0
      let sent = 0
      const busy = new Set<string>()
      while (!signal.aborted) {
        await pauseClosed(db)
        await beginAll()
        const results = await sending.sendSome(
          // When its service takes nothing, the rest of a broadcast stays for the next minute. Another
          // one can have another service.
          sql<SqlBool>`${isForCommand}
            and (broadcast_id is null or broadcast_id <> all(${[...busy]}::uuid[]))`,
          { signal },
        )
        await finish()
        if (!results) break
        for (const { went, problem, isServiceBusy, broadcastId } of results) {
          tried++
          if (went) sent++
          if (problem) problems.set(problem, (problems.get(problem) ?? 0) + 1)
          if (isServiceBusy && broadcastId) busy.add(broadcastId)
        }
      }
      if (stuck) log.log(`Not clear whether they were sent: ${stuck}.`)
      log.log(tried ? `Sent ${sent} of ${tried} emails.` : 'No emails were waiting.')
      for (const [problem, count] of problems) log.error(`Not sent, ${problem}: ${count}.`)
      if (signal.aborted) log.log('Stopped. The next time goes on from here.')
      // What is wrong with one address is no problem of the command.
      return !settingsProblems.some((problem) => problems.has(problem))
    },
  }
}

type Row = Selectable<Database['broadcasts']>

/** Everything except what is paused, or what someone sends from a page. */
const isForCommand = sql<SqlBool>`(broadcast_id is null or exists (
  select from broadcasts where broadcasts.id = broadcast_id
    and broadcasts.status = 'sending' and way = 'background'
))`

/** Pauses what was being sent from a page that is closed now. */
export const pauseClosed = (db: Kysely<Database>) =>
  db
    .updateTable('broadcasts')
    .set({ status: 'paused', problem: 'closed' })
    .where('way', '=', 'browser')
    .where('status', 'in', ['planned', 'sending'])
    .where('seenAt', '<', sql<Date>`now() - ${mostSilence} * interval '1 second'`)
    .execute()

export type Broadcast = Awaited<ReturnType<typeof list>>[number]

/** Broadcasts with how far they are, the newest first. */
async function list(
  db: Kysely<Database>,
  user: User,
  rules: PluginRules,
  { email, id }: { email?: string; id?: string },
) {
  const rows = await db
    .selectFrom('broadcasts')
    .select(['id', 'emailId', 'segments', 'without', 'again', 'way', 'status', 'problem'])
    .select(['startAt', 'startedAt', 'endedAt', 'total', 'limited', 'userName', 'createdAt'])
    .$if(email !== undefined, (all) => all.where('emailId', '=', email!))
    .$if(id !== undefined, (all) => all.where('id', '=', id!))
    .orderBy('createdAt', 'desc')
    .limit(100)
    .execute()
  if (!rows.length) return []
  const counts = await db
    .selectFrom('sentEmails')
    .select(['broadcastId', 'status'])
    .select((row) => row.fn.countAll<string>().as('count'))
    .select((row) => row.fn.min('tryAt').as('next'))
    .where('broadcastId', 'in', rows.map(({ id }) => id))
    .groupBy(['broadcastId', 'status'])
    .execute()
  const reports = new Map(
    await Promise.all(
      rows
        .filter(({ problem }) => problem === 'bounces' || problem === 'spam')
        .map(async ({ id }) => [id, await countReports(db, id)] as const),
    ),
  )
  const closed = user.may('segments.view') ? await findClosed(db, user, rules) : undefined
  const open = (segments: Segment[]) =>
    segments.map(({ id, name }) => ({ id, name: closed && !closed.has(id) ? name : null }))
  // Nothing goes out in the background when nobody set up the command.
  const isBusy = await isRunning(db, 'email:send')
  return rows.map((row) => {
    const own = counts.filter(({ broadcastId }) => broadcastId === row.id)
    const count: Partial<Record<SentStatus, number>> = Object.fromEntries(
      own.map(({ status, count }) => [status, Number(count)]),
    )
    const next = own.find(({ status }) => status === 'waiting')?.next ?? null
    const { segments, without, status, startAt } = row
    const isDue = status === 'planned' && startAt.getTime() <= Date.now()
    return {
      ...{ ...row, segments: open(segments), without: open(without), count },
      /** What came back, when it paused because of that. */
      reports: reports.get(row.id) ?? null,
      /** When all that is left waits for another try, this is the moment of the first one. */
      nextTry: next && next.getTime() > Date.now() ? next : null,
      /** Its turn came, and the command does not run now. */
      isWaiting: row.way === 'background' && !isBusy && (status === 'sending' || isDue),
    }
  })
}

/** Whether a broadcast that did not end uses one of these, which then has to stay. */
export async function isInBroadcast(
  db: Kysely<Database>,
  what: { email: string } | { segment: string },
) {
  const found = await db
    .selectFrom('broadcasts')
    .select('id')
    .where(
      'email' in what
        ? sql<SqlBool>`email_id = ${what.email} and status in ('planned', 'sending', 'paused')`
        : sql<SqlBool>`started_at is null and status in ('planned', 'paused')
            and (segments || without) @> ${JSON.stringify([{ id: what.segment }])}::jsonb`,
    )
    .limit(1)
    .executeTakeFirst()
  return Boolean(found)
}

const write = (
  db: Kysely<Database>,
  { user, ip }: Request,
  kind: Kind,
  { emailId, name }: { emailId: string | null; name: string },
) =>
  record(db, {
    ...{ kind, userId: user.id, address: ip },
    ...(emailId && { subject: { id: emailId, name } }),
  })

const noBroadcast = () => fail(404, 'This broadcast does not exist.', 'no-broadcast')
