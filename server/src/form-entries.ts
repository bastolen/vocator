import type { Database, PluginContext, User } from '@vocator/plugin-kit/server'
import { Router, type Request } from 'express'
import { sql, type Generated, type Kysely, type SqlBool } from 'kysely'
import { z } from 'zod'
import { record, type Kind } from './activity.ts'
import { maySeeSensitive, type FieldTypes } from './contact-fields.ts'
import { contactWasActive, titleOf } from './contacts.ts'
import type { PluginWays } from './duplicates.ts'
import { Words } from './email-content.ts'
import { fail } from './errors.ts'
import type { FieldType, FieldValue, Option } from './field-types.ts'
import {
  detailsFrom,
  fieldsOf,
  type Answers,
  type Consent,
  type ReadAnswers,
} from './form-answers.ts'
import {
  answerType,
  hasOptions,
  questionsIn,
  standardFields,
  type FormContent,
} from './form-content.ts'
import type { PluginQuestions } from './form-questions.ts'
import { networkOf, type Visit } from './form-visits.ts'
import { readFormFields } from './forms.ts'
import { saveContact } from './save-contact.ts'
import { setContactable } from './unsubscribing.ts'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    formEntries: {
      id: Generated<string>
      formId: string
      contactId: string | null
      createdAt: Generated<Date>
      answers: Answers
      labels: ReadAnswers['labels']
      consents: ReadAnswers['consents']
      fields: Record<string, string>
      notKept: Generated<string[]>
      problem: string | null
      spam: string[] | null
      address: string | null
      network: string | null
      page: string | null
      utm: Record<string, string>
      visit: string
    }
  }
}

interface Work {
  db: Kysely<Database>
  fieldTypes: FieldTypes
  ways: PluginWays
  questions: PluginQuestions
  /** Looks for duplicates of who was changed. */
  checkFew: () => Promise<unknown>
}

export type EntryWork = ReturnType<typeof createEntryWork>

/** Keeps what people send with a form, and gives it to a contact. */
export function createEntryWork({ db, fieldTypes, ways, questions, checkFew }: Work) {
  /**
   * Saves an entry. Sending the same one twice, such as with two clicks, gives one entry. `false` is
   * for other answers from a form that was sent already.
   */
  async function save(
    form: { id: string; published: FormContent },
    visit: Visit,
    { answers, labels, consents }: ReadAnswers,
    { address, spam }: { address?: string; spam: string[] },
  ) {
    const entry = await db
      .insertInto('formEntries')
      .values({
        ...{ formId: form.id, visit: visit.id, answers, labels, consents },
        ...{ fields: fieldsOf(form.published), page: visit.page ?? null, utm: visit.utm },
        ...{ address: address ?? null, network: networkOf(address) },
        spam: spam.length ? spam : null,
      })
      .onConflict((conflict) => conflict.column('visit').doNothing())
      .returning('id')
      .executeTakeFirst()
    if (!entry) {
      const same = await db
        .selectFrom('formEntries')
        .select('id')
        .where('visit', '=', visit.id)
        .where(sql<SqlBool>`answers = ${JSON.stringify(answers)}::jsonb`)
        .executeTakeFirst()
      return Boolean(same)
    }
    // It is saved, so whatever goes wrong now is not a problem of the visitor.
    if (!spam.length) await give(entry.id).catch((error) => failed(entry.id, error))
    return true
  }

  async function failed(id: string, error: unknown) {
    console.error(`The entry ${id} could not be given to a contact.`, error)
    await db.updateTable('formEntries').set({ problem: 'failed' }).where('id', '=', id).execute()
  }

  /** Gives the answers of an entry to the contact that it is about, or to a new one. */
  async function give(id: string) {
    const isSaved = await db.transaction().execute(async (transaction) => {
      const entry = await transaction
        .selectFrom('formEntries')
        .innerJoin('forms', 'forms.id', 'formId')
        .select(['answers', 'consents', 'contactId', 'spam'])
        .select(['forms.id as formId', 'name', 'published'])
        .where('formEntries.id', '=', id)
        .forUpdate('formEntries')
        .executeTakeFirst()
      if (!entry?.published || entry.contactId || entry.spam) return false
      const { answers, consents, formId, name, published } = entry
      // A box that was ticked already says nothing about what someone wants.
      const consent = Object.values(consents).find(({ marketing, checked }) => marketing && !checked)
      const fields = await readFormFields(transaction)
      const { details, notKept } = detailsFrom(published, answers, fields, questions.baseOf)
      const done = (set: { contactId?: string; problem: string | null }) =>
        transaction
          .updateTable('formEntries')
          .set({ ...set, notKept })
          .where('id', '=', id)
          .execute()
      // Without one of these, nobody knows who it is.
      if (!details.email && !details.externalId) {
        await done({ problem: null })
        return false
      }
      const form = { id: formId, name, entry: id }
      for (;;) {
        const saved = await saveContact(transaction, details, { fieldTypes, ways, form })
        if (saved.status !== 'refused') {
          await contactWasActive(transaction, saved.id!)
          if (consent) {
            await setContactable(transaction, saved.id!, 'subscribed', {
              ...{ reason: consent.text, details: { form } },
            })
          }
          await done({ contactId: saved.id, problem: null })
          return true
        }
        // The type of a plugin can still refuse a value. The other answers go on without it.
        const { field, problem = 'failed' } = saved
        if (!field || !(field in details.fields)) {
          await done({ problem })
          return false
        }
        delete details.fields[field]
        notKept.push(...questionsIn(published.blocks).flatMap((one) => (one.field === field ? one.name : [])))
      }
    })
    if (isSaved) await checkFew()
  }

  return { save, give, failed }
}

/** An answer as people read it. */
export interface ShownAnswer {
  name: string
  /** Nothing when the question is not in the form any more. */
  title: string | null
  type: FieldType
  /** Nothing when this person may not see it. */
  value: FieldValue | null
  label?: string | string[]
  consent?: Consent
  /** Whether the value is the code of a country, which has a name in every language. */
  country?: boolean
  /** Whether the contact field could not take it. */
  notKept: boolean
}

type Entry = Pick<
  Database['formEntries'],
  'answers' | 'labels' | 'consents' | 'fields'
> & { notKept: string[]; published: FormContent | null }

/** The contact fields whose answers this person may see, or nothing when that is all of them. */
export async function openFields(db: Kysely<Database>, user: Pick<User, 'may'>) {
  if (maySeeSensitive(user)) return
  // A deleted field can still come back, so its answers stay hidden if it was sensitive.
  const custom = await db
    .selectFrom('contactFields')
    .select('name')
    .where('sensitive', '=', false)
    .execute()
  return [...standardFields, ...custom].map(({ name }) => name)
}

/** The answers in the order of the form, and then those of questions that are gone. */
export function showAnswers(entry: Entry, open: string[] | undefined): ShownAnswer[] {
  const { answers, labels, consents, fields, notKept, published } = entry
  const questions = questionsIn(published?.blocks ?? [])
  const known = new Map(questions.map((question) => [question.name, question]))
  const names = [...known.keys(), ...Object.keys(answers).filter((name) => !known.has(name))]
  return names.flatMap((name) => {
    const value = answers[name]
    if (value === undefined) return []
    const question = known.get(name)
    const isHidden = open && fields[name] !== undefined && !open.includes(fields[name])
    return {
      ...{ name, title: question?.title ?? null, notKept: notKept.includes(name) },
      type: (question && answerType(question)) ?? typeOf(value),
      value: isHidden ? null : value,
      ...(!isHidden && {
        ...(labels[name] !== undefined && { label: labels[name] }),
        ...(consents[name] && { consent: consents[name] }),
        ...(question?.type === 'country' && { country: true }),
      }),
    }
  })
}

/** What an answer looks like, for a question that is gone or that is from a plugin. */
const typeOf = (value: FieldValue): FieldType =>
  typeof value === 'number'
    ? 'number'
    : typeof value === 'boolean'
      ? 'yes-no'
      : Array.isArray(value)
        ? 'choices'
        : 'long-text'

const Form = z.object({ id: z.uuid() })
const OneEntry = Form.extend({ entry: z.uuid() })
const Name = z.string().max(60)
const pageSize = 50
const Search = z.object({
  query: Words(200).default(''),
  spam: z.boolean().default(false),
  /** The days, in the time zone of Vocator. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /**
   * By the name of the question. It is the value of an option, or `yes` or `no`. Of several
   * checkboxes, one of them is enough.
   */
  answers: z.record(Name, z.string().max(200)).default({}),
  down: z.boolean().default(true),
  page: z.int().min(1).max(1_000_000).default(1),
})

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  work: EntryWork
  timeZone: () => Promise<string>
}

/** The routes of what people sent, at `/auth/api/forms/<id>/entries`. */
export function entriesRouter({ db, allow, work, timeZone }: Options) {
  const router = Router()

  const columns = [
    ...(['formEntries.id', 'formEntries.createdAt', 'answers', 'labels', 'consents'] as const),
    ...(['formEntries.fields', 'notKept', 'problem', 'spam', 'address', 'page', 'utm'] as const),
  ] as const

  /** The contacts that this person may open, by their ID. */
  async function contactsOf(user: User, ids: (string | null)[]) {
    const wanted = ids.filter((id) => id !== null)
    if (!wanted.length || !user.may('contacts.view')) return new Map<string, string>()
    const contacts = await db
      .selectFrom('contacts')
      .select(['id', 'firstName', 'lastName', 'email', 'externalId'])
      .where('id', 'in', wanted)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .execute()
    return new Map(contacts.map((contact) => [contact.id, titleOf(contact)]))
  }

  // A POST, because what someone looks for can be a name, and that belongs in no address or log.
  router.post('/:id/entries/search', allow('entries.view'), async ({ user, params, body }, response) => {
    const { id } = Form.parse(params)
    const { query, spam, from, to, answers, down, page } = Search.parse(body)
    const form = await db
      .selectFrom('forms')
      .select(['name', 'published'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!form) throw noForm()
    const open = await openFields(db, user)
    /** Searching in an answer that someone may not see would tell what is in it. */
    const mayRead = (name: ReturnType<typeof sql>) =>
      open
        ? sql<SqlBool>`(not fields ? ${name} or fields ->> ${name} = any(${open}::text[]))`
        : sql<SqlBool>`true`
    const words = `%${query.trim().replace(/[\\%_]/g, '\\$&')}%`
    const zone = await timeZone()
    let found = db
      .selectFrom('formEntries')
      .where('formId', '=', id)
      .where('spam', spam ? 'is not' : 'is', null)
      .$if(Boolean(query.trim()), (all) =>
        all.where(sql<SqlBool>`exists (
          select from (
            select * from jsonb_each_text(answers) union all select * from jsonb_each_text(labels)
          ) as said (name, words)
          where words ilike ${words} and ${mayRead(sql`said.name`)}
        )`),
      )
      .$if(from !== undefined, (all) =>
        all.where(sql<SqlBool>`created_at >= ${from}::date::timestamp at time zone ${zone}`),
      )
      .$if(to !== undefined, (all) =>
        all.where(sql<SqlBool>`created_at < (${to}::date + 1)::timestamp at time zone ${zone}`),
      )
    const questions = questionsIn(form.published?.blocks ?? [])
    for (const [name, value] of Object.entries(answers)) {
      const question = questions.find((question) => question.name === name)
      const isBox = question && answerType(question) === 'yes-no'
      const one = JSON.stringify(isBox ? value === 'yes' : value)
      found = found.where(
        sql<SqlBool>`answers -> ${name}::text @> ${one}::jsonb and ${mayRead(sql`${name}::text`)}`,
      )
    }
    const order = down ? 'desc' : 'asc'
    const entries = await found
      .select(columns)
      .select('contactId')
      .orderBy('createdAt', order)
      .orderBy('id', order)
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute()
    const { total } = await found
      .select((row) => row.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow()
    const counts = await db
      .selectFrom('formEntries')
      .select((row) => row.fn.countAll<string>().filterWhere('spam', 'is', null).as('entries'))
      .select((row) => row.fn.countAll<string>().filterWhere('spam', 'is not', null).as('spam'))
      .where('formId', '=', id)
      .executeTakeFirstOrThrow()
    const contacts = await contactsOf(user, entries.map(({ contactId }) => contactId))
    response.json({
      form: { id, name: form.name },
      questions: await questionsOf(id, form.published),
      entries: entries.map((entry) => ({
        ...{ id: entry.id, createdAt: entry.createdAt, spam: entry.spam, address: entry.address },
        answers: showAnswers({ ...entry, published: form.published }, open),
        ...contactOf(entry.contactId, contacts),
      })),
      ...{ total: Number(total), pageSize },
      counts: { entries: Number(counts.entries), spam: Number(counts.spam) },
    })
  })

  /** For the columns and the filter. Questions that are gone come last, by their name. */
  async function questionsOf(id: string, published: FormContent | null) {
    const questions: { name: string; title: string | null; type: FieldType | null; options?: Option[] }[] =
      questionsIn(published?.blocks ?? []).map((question) => ({
        ...{ name: question.name, title: question.title, type: answerType(question) ?? null },
        ...(hasOptions(question) && { options: question.options }),
      }))
    const { rows } = await sql<{ name: string }>`
      select distinct jsonb_object_keys(answers) as name from form_entries
      where form_id = ${id} order by name`.execute(db)
    const known = new Set(questions.map(({ name }) => name))
    for (const { name } of rows) {
      if (!known.has(name)) questions.push({ name, title: null, type: null })
    }
    return questions
  }

  router.get('/:id/entries/:entry', allow('entries.view'), async ({ user, params }, response) => {
    const { id, entry: entryId } = OneEntry.parse(params)
    const entry = await db
      .selectFrom('formEntries')
      .innerJoin('forms', 'forms.id', 'formId')
      .select(columns)
      .select(['contactId', 'forms.name as formName', 'published'])
      .where('formEntries.id', '=', entryId)
      .where('formId', '=', id)
      .executeTakeFirst()
    if (!entry) throw noEntry()
    const { createdAt, spam, address, page, utm, problem, contactId, formName } = entry
    response.json({
      ...{ id: entryId, createdAt, spam, address, page, utm, problem },
      form: { id, name: formName },
      answers: showAnswers(entry, await openFields(db, user)),
      ...contactOf(contactId, await contactsOf(user, [contactId])),
    })
  })

  /** Then it is an entry like all others, so it goes to a contact now. */
  router.post('/:id/entries/:entry/not-spam', allow('entries.edit'), async (request, response) => {
    const { id, entry } = OneEntry.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      const changed = await transaction
        .updateTable('formEntries')
        .set({ spam: null })
        .where('id', '=', entry)
        .where('formId', '=', id)
        .where('spam', 'is not', null)
        .returning('id')
        .executeTakeFirst()
      if (!changed) throw noEntry()
      await write(transaction, request, 'entry.not-spam', id)
    })
    await work.give(entry).catch((error) => work.failed(entry, error))
    response.json({ id: entry })
  })

  router.delete('/:id/entries/:entry', allow('entries.delete'), async (request, response) => {
    const { id, entry } = OneEntry.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      const deleted = await transaction
        .deleteFrom('formEntries')
        .where('id', '=', entry)
        .where('formId', '=', id)
        .returning('id')
        .executeTakeFirst()
      if (deleted) await write(transaction, request, 'entry.deleted', id)
    })
    response.json({ id: entry })
  })

  return router
}

/** Only who may see the contact gets the name and the ID. Others know that there is one. */
const contactOf = (id: string | null, contacts: Map<string, string>) => ({
  hasContact: id !== null,
  contact: id !== null && contacts.has(id) ? { id, name: contacts.get(id)! } : null,
})

/** With the name of the form, and without whose entry it was, because this log stays. */
async function write(db: Kysely<Database>, request: Request, kind: Kind, id: string) {
  const { name } = await db
    .selectFrom('forms')
    .select('name')
    .where('id', '=', id)
    .executeTakeFirstOrThrow()
  await record(db, { kind, userId: request.user.id, subject: { id, name }, address: request.ip })
}

const noForm = () => fail(404, 'This form does not exist.', 'no-form')
const noEntry = () => fail(404, 'This entry does not exist.', 'no-entry')
