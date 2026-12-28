import { randomBytes } from 'node:crypto'
import type { Database, EmailHold, SentEmail } from '@vocator/plugin-kit/server'
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely'
import { addEvent, type ContactChanges } from './contact-events.ts'
import { currentId } from './contacts.ts'
import { isTheirAddress, readEntryValues } from './entry-values.ts'
import type { Part, Person } from './email-content.ts'
import { fail } from './errors.ts'
import { fieldsIn, fill, fillHtml, fillSubject } from './email-render.ts'
import type { Pacer } from './email-pace.ts'
import { findNewestHtml, lockHtml } from './finished-html.ts'
import type { Failure, Mail } from './mail.ts'
import { linksFor, unsubscribeAddress } from './merge-sources.ts'
import { readPerson } from './merge-values.ts'
import { withSources } from './old-fields.ts'
import type { Maker } from './plugin-blocks.ts'
import { needsLine, withLine, type LineFor } from './unsubscribe-line.ts'
import type { Line } from './unsubscribe-text.ts'
import { refusalFor, type EmailKind } from './unsubscribing.ts'
import { within } from './within.ts'

/** What sent an email. The names are copies, for when it is gone. */
export type EmailSource =
  | { type: 'user'; id: string; name: string }
  | { type: 'plugin'; id: string; name: string; why?: string }
  /** The reply to an entry of a form. */
  | { type: 'form'; id: string; name: string; entry: string }

export type SentStatus = 'waiting' | 'sending' | 'sent' | 'failed' | 'held' | 'unclear'

type Json<T> = ColumnType<T, string | undefined, string>

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Every email to a contact, also the ones that wait. */
    sentEmails: {
      id: Generated<string>
      contactId: string
      emailId: string | null
      name: string
      version: number | null
      htmlId: string | null
      subject: ColumnType<Part[] | null, string | undefined, string | null>
      /** What was filled in, also of sensitive fields. Use `hideSensitive` for a colleague. */
      filled: Json<Person>
      address: string | null
      code: string
      source: ColumnType<EmailSource, string, never>
      once: string | null
      status: Generated<SentStatus>
      problem: string | null
      createdAt: Generated<Date>
      tries: Generated<number>
      tryAt: Generated<Date>
      startedAt: Date | null
      endedAt: Date | null
      kind: EmailKind | null
      line: ColumnType<Line | null, never, string | null>
    }
  }
}

/** Why an email did not go out. The screens have a text for each. */
export type SendProblem =
  | Failure['problem']
  | ('no-address' | 'no-email' | 'no-entry' | 'broken' | 'unsubscribed' | 'blocked')

export interface SendResult {
  id: string
  status: SentStatus
  problem: SendProblem | null
}

/** Looks at an email right before it goes out. */
type Check = (
  db: Kysely<Database>,
  email: SentEmail,
) => Promise<(EmailHold & { plugin?: string }) | undefined>
type Told = (email: SentEmail) => Promise<unknown>

/** After how many minutes it tries again. The last one repeats, until a day has passed. */
const pauses = [1, 5, 15, 30, 60, 120, 240, 480]
const longest = 24 * 60 * 60_000

/** No service takes longer, so an email that is still being sent then belongs to a server that stopped. */
const mostMinutes = 5
/** The request that adds an email also sends it. The command only does so when that did not happen. */
const headStart = 2

/** An email that is being sent for too long. Nobody knows whether it went out. */
export const isStuck = sql<boolean>`(
  status = 'sending' and started_at < now() - ${mostMinutes} * interval '1 minute'
)`

interface Options {
  db: Kysely<Database>
  maker: Maker
  mail: Mail
  timeZone: () => Promise<string>
  /** The line to unsubscribe, in the language of the contact. */
  lineFor: LineFor
  pacer: Pacer
}

interface NewEmail {
  contactId: string
  emailId: string
  source: EmailSource
  /** The same text twice sends one email. */
  once?: string
  /** The address that someone filled in, for the reply to an entry. Others go to the one of the contact. */
  address?: string
}

/**
 * How many replies to forms one address gets in a day. Otherwise anyone can fill the inbox of someone
 * else by sending a form with their address again and again.
 */
export const mostReplies = 5

export type Sending = ReturnType<typeof createSending>

/**
 * Sends emails to contacts. Everything that sends one goes through here: people, plugins, and the
 * parts of Vocator that do it by themselves.
 */
export function createSending({ db, maker, mail, timeZone, lineFor, pacer }: Options) {
  const checks: Check[] = []
  const listeners: Told[] = []
  const { publicUrl, plugins } = maker

  /** Adds an email and sends it right away. When that does not work now, `email:send` tries again. */
  async function send({ contactId, emailId, source, once, address }: NewEmail): Promise<SendResult> {
    const email = await db
      .selectFrom('emails')
      .select('name')
      .where('id', '=', emailId)
      .executeTakeFirst()
    const values = {
      ...{ contactId: await currentId(db, contactId), name: email?.name ?? '' },
      ...{ emailId: email ? emailId : null, source: JSON.stringify(source), once, address },
      code: randomBytes(24).toString('base64url'),
      tryAt: sql<Date>`now() + ${headStart} * interval '1 minute'`,
    }
    const added = await db.transaction().execute(async (transaction) => {
      if (source.type === 'form') await checkReplies(transaction, address!, once)
      return transaction
        .insertInto('sentEmails')
        .values(values)
        .onConflict((conflict) => conflict.column('once').doNothing())
        .returning('id')
        .executeTakeFirst()
    })
    if (added) {
      await pacer.skip()
      await attempt(added.id)
    }
    return db
      .selectFrom('sentEmails')
      .select(['id', 'status'])
      .select((row) => row.ref('problem').$castTo<SendProblem | null>().as('problem'))
      .where(added ? 'id' : 'once', '=', added?.id ?? once!)
      .executeTakeFirstOrThrow()
  }

  /** Refuses one more reply to an address that got enough of them. The same one again is no problem. */
  async function checkReplies(transaction: Kysely<Database>, address: string, once = '') {
    // Two entries at the same time would both see the same number.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`reply:${address.toLowerCase()}`}, 0))`.execute(
      transaction,
    )
    const { rows } = await sql`
      select from sent_emails
      where source ->> 'type' = 'form' and lower(address) = lower(${address})
        and created_at > now() - interval '1 day' and once is distinct from ${once}
      limit ${mostReplies}`.execute(transaction)
    if (rows.length === mostReplies) {
      throw fail(429, 'This address got enough emails today.', 'too-many-replies')
    }
  }

  /** Tries to send one that waits. Says whether it went out, and the problem if there is one. */
  async function attempt(id: string): Promise<{ went: boolean; problem?: SendProblem }> {
    let ready: Awaited<ReturnType<typeof prepare>>
    try {
      ready = await db.transaction().execute((transaction) => prepare(transaction, id))
    } catch (error) {
      console.error('Could not make an email ready to send.', error)
      await later(id, 'broken')
      return { went: false, problem: 'broken' }
    }
    if (!ready) return { went: false }
    if ('problem' in ready) return { went: false, problem: ready.problem }
    const { email, message } = ready
    // From here on it can have gone out, so it never goes back to waiting without an answer.
    const failure = await mail.attempt(message)
    if (!failure) {
      await end(id, 'sent')
      for (const tell of listeners) {
        await tell(email).catch((error) => console.error('Something after an email failed.', error))
      }
      return { went: true }
    }
    if (failure.maybeSent) await end(id, 'unclear', failure)
    else if (failure.forNow) await later(id, failure.problem)
    else await end(id, 'failed', failure)
    return { went: false, problem: failure.problem }
  }

  /**
   * Makes an email with the newest version and the details of now, and says that it is being sent. The
   * transaction holds the row, so two servers never take the same one.
   */
  async function prepare(transaction: Kysely<Database>, id: string) {
    // Otherwise someone can delete the finished HTML while this reads it.
    await lockHtml(transaction, 'one')
    const row = await transaction
      .selectFrom('sentEmails')
      .selectAll()
      .where('id', '=', id)
      .where('status', '=', 'waiting')
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!row) return
    const { contactId, emailId, code, source } = row
    const stop = async (problem: SendProblem) => {
      await end(id, 'failed', { problem }, transaction)
      return { problem }
    }
    const newest =
      emailId &&
      (await transaction
        .selectFrom('emailVersions')
        .innerJoin('emails', 'emails.id', 'emailId')
        .select(['emailVersions.id', 'name', 'number', 'content', 'kind'])
        .where('emailId', '=', emailId)
        .orderBy('number', 'desc')
        .limit(1)
        .executeTakeFirst())
    if (!newest) return stop('no-email')
    const { kind } = newest
    const { email: own, language, ...state } = await transaction
      .selectFrom('contacts')
      .select(['email', 'unsubscribedAt', 'blockedAt'])
      .select(sql<string | null>`fields ->> 'language'`.as('language'))
      .where('id', '=', contactId)
      .executeTakeFirstOrThrow()
    const address = source.type === 'form' ? row.address : own
    if (!address) return stop('no-address')
    // Right before it goes out, because someone can unsubscribe while it waits.
    const refusal = refusalFor(state, kind)
    if (refusal) {
      await end(id, 'held', { problem: refusal }, transaction)
      return { problem: refusal }
    }

    const zone = await timeZone()
    const answers =
      source.type === 'form' ? await readEntryValues(transaction, source.entry, zone) : {}
    if (!answers) return stop('no-entry')

    const email: SentEmail = {
      ...{ id, contactId, emailId, name: newest.name, kind, version: newest.number },
      source: source.type === 'plugin' ? `plugin:${source.id}` : source.type,
    }
    for (const check of checks) {
      const hold = await within(10_000, check(transaction, email))
      if (!hold) continue
      await end(id, 'held', { hold }, transaction)
      return
    }

    const { subject, replyTo = '' } = withSources(newest.content)
    const made = await findNewestHtml(transaction, newest.id)
    const line = needsLine({ ...made, kind }) ? await lineFor(language) : null
    const { html, plain, htmlId } = line ? withLine(made, line) : made
    const pieces = subject.map((part) => (part.type === 'text' ? part.text : part))
    const used = [...new Set([html, plain, pieces].flatMap(fieldsIn))]
    const mayKnow =
      source.type !== 'form' || (await isTheirAddress(transaction, contactId, address))
    const person: Person = {
      ...(mayKnow &&
        (await readPerson(transaction, contactId, used, { values: plugins.values, timeZone }))),
      ...Object.fromEntries(Object.entries(answers).filter(([id]) => used.includes(id))),
      ...Object.fromEntries(
        Object.entries(linksFor(publicUrl, code)).filter(([link]) => used.includes(link)),
      ),
    }
    await transaction
      .updateTable('sentEmails')
      .set({
        ...{ status: 'sending', startedAt: sql`now()`, tries: sql`tries + 1`, problem: null },
        ...{ name: newest.name, version: newest.number, htmlId, address, kind },
        line: line && JSON.stringify(line),
        ...{ subject: JSON.stringify(subject), filled: JSON.stringify(person) },
      })
      .where('id', '=', id)
      .execute()
    return {
      email,
      message: {
        ...{ to: address, subject: fillSubject(subject, person), attachments: [] },
        ...{ html: fillHtml(html, person), text: fill(plain, person) },
        ...(replyTo.trim() && { replyTo: replyTo.trim() }),
        ...(kind === 'marketing' && {
          headers: inboxButton(unsubscribeAddress(publicUrl, code)),
        }),
      },
    }
  }

  /** Lets an email wait for a next try, or gives up after a day. */
  async function later(id: string, problem: SendProblem) {
    const row = await db
      .selectFrom('sentEmails')
      .select(['tries', 'createdAt', 'status'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!row) return
    // One that could not be made ready did not count yet.
    const tries = row.status === 'waiting' ? row.tries + 1 : row.tries
    const next = new Date(Date.now() + pauses[Math.min(tries, pauses.length) - 1]! * 60_000)
    if (next.getTime() > row.createdAt.getTime() + longest) return end(id, 'failed', { problem })
    await end(id, 'waiting', { problem, tries, tryAt: next })
  }

  interface Ending {
    problem?: SendProblem
    hold?: EmailHold & { plugin?: string }
    tries?: number
    tryAt?: Date
  }

  /** Saves how it went, and writes it in the timeline in the place of what was there about this email. */
  async function end(
    id: string,
    status: Exclude<SentStatus, 'sending'>,
    { problem, hold, tries, tryAt }: Ending = {},
    from?: Kysely<Database>,
  ) {
    const save = async (transaction: Kysely<Database>) => {
      const went = status === 'sent' || status === 'unclear'
      const row = await transaction
        .updateTable('sentEmails')
        .set({ status, problem: problem ?? null })
        .set(status === 'waiting' ? { tries, tryAt } : { endedAt: sql`clock_timestamp()` })
        // Nobody got it, so there is nothing to show again.
        .set(went ? {} : { htmlId: null, subject: null, filled: '{}' })
        .where('id', '=', id)
        // An answer that comes very late still says more than that it is not clear.
        .where('status', 'in', ['waiting', 'sending', 'unclear'])
        .returning(['contactId', 'emailId', 'name', 'version', 'source'])
        .executeTakeFirst()
      if (!row) return
      const { contactId, emailId, name, version, source } = row
      await transaction
        .deleteFrom('contactEvents')
        .where('contactId', '=', contactId)
        .where('kind', 'like', 'email.%')
        .where(sql<boolean>`details #>> '{email,sent}' = ${id}`)
        .execute()
      const details: ContactChanges = {
        email: {
          ...{ name, sent: id },
          ...(emailId && { id: emailId }),
          ...(version !== null && { version }),
        },
        ...(problem && { problem }),
        ...(hold && { held: { text: hold.text, texts: hold.texts } }),
        // Who held it back says more than who wanted to send it.
        ...(hold?.plugin
          ? { plugin: hold.plugin }
          : source.type === 'plugin' && { plugin: source.name, why: source.why }),
        ...(source.type === 'form' && {
          form: { id: source.id, name: source.name, entry: source.entry },
        }),
      }
      const userId =
        source.type === 'user' && !hold?.plugin
          ? await stillThere(transaction, source.id)
          : undefined
      await addEvent(transaction, { contactId, kind: `email.${status}`, userId, details })
    }
    await (from ? save(from) : db.transaction().execute(save))
  }

  return {
    send,
    /** Adds a reason to hold back emails. An error in it means that the email waits. */
    holdBack: (check: Check) => void checks.push(check),
    /** Runs after an email went out. */
    whenSent: (tell: Told) => void listeners.push(tell),

    /** Sends everything that waits, for the command `email:send`. Gives whether all went well. */
    async run(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
      const stuck = await db.selectFrom('sentEmails').select('id').where(isStuck).execute()
      for (const { id } of stuck) await end(id, 'unclear', { problem: 'timeout' })
      let tried = 0
      let sent = 0
      const problems = new Map<SendProblem, number>()
      while (!signal.aborted) {
        const next = await db
          .selectFrom('sentEmails')
          .select('id')
          .where('status', '=', 'waiting')
          .where('tryAt', '<=', sql<Date>`now()`)
          .orderBy('tryAt')
          .limit(1)
          // Another server is busy with those.
          .forUpdate()
          .skipLocked()
          .executeTakeFirst()
        if (!next) break
        await pacer.turn(signal)
        if (signal.aborted) break
        tried++
        const { went, problem } = await attempt(next.id)
        if (went) sent++
        if (problem) problems.set(problem, (problems.get(problem) ?? 0) + 1)
      }
      if (stuck.length) log.log(`Not clear whether they were sent: ${stuck.length}.`)
      log.log(tried ? `Sent ${sent} of ${tried} emails.` : 'No emails were waiting.')
      for (const [problem, count] of problems) log.error(`Not sent, ${problem}: ${count}.`)
      if (signal.aborted) log.log('Stopped. The next time goes on from here.')
      // What is wrong with one address is no problem of the command.
      return !settingsProblems.some((problem) => problems.has(problem))
    },
  }
}

/** Gives inboxes such as Gmail their own button to unsubscribe. With one click it needs https. */
const inboxButton = (address: string): Record<string, string> => ({
  'List-Unsubscribe': `<${address}>`,
  ...(address.startsWith('https:') && { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }),
})

/** What someone has to change in the settings of Vocator or at the service. */
const settingsProblems: SendProblem[] = ['no-service', 'key', 'access', 'sender', 'login', 'broken']

const stillThere = async (db: Kysely<Database>, id: string) =>
  (await db.selectFrom('users').select('id').where('id', '=', id).executeTakeFirst())?.id
