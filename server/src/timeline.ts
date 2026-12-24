import type { Database, PluginContext, User } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import { sql, type Kysely } from 'kysely'
import { z } from 'zod'
import { addEvent, type ContactChanges } from './contact-events.ts'
import { readFields, type ContactField } from './contact-fields.ts'
import { mayDo, noContact } from './contacts.ts'
import { Words } from './email-content.ts'
import { fail } from './errors.ts'

/** How long a note can be. The screen has the same number. */
const mostText = 10_000

const Note = z.object({ text: Words(mostText).pipe(z.string().trim().min(1)) })
const Filter = z.object({
  only: z.enum(['notes', 'changes', 'plugins']).optional(),
  /** A longer list is always the whole list, so nothing is in it twice after a change. */
  limit: z.coerce.number().int().min(1).max(10_000).default(25),
})
const Contact = z.object({ id: z.uuid() })
const OneNote = Contact.extend({ note: z.uuid() })

/** The kinds of events for each choice in the filter, as a pattern of PostgreSQL. */
const kinds = { notes: 'note', changes: 'contact.%', plugins: '%:%' }

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
}

/** The routes of what happened with a contact, at `/auth/api/contacts/<id>`. */
export function timelineRouter({ db, allow }: Options) {
  const router = Router()

  router.get('/:id/events', allow('contacts.view'), async (request, response) => {
    const { user } = request
    const { id } = Contact.parse(request.params)
    const { only, limit } = Filter.parse(request.query)
    const contact = await db
      .selectFrom('contacts')
      .select(mayDo(user, 'contacts.edit').as('mayEdit'))
      .where('id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst()
    if (!contact) throw noContact()
    const events = await db
      .selectFrom('contactEvents')
      .leftJoin('users', 'users.id', 'contactEvents.userId')
      .select(['contactEvents.id', 'at', 'kind', 'details', 'note', 'changedAt', 'userId'])
      .select((row) => row.fn.coalesce('users.name', 'userName').as('userName'))
      .where('contactId', '=', id)
      .$if(only !== undefined, (query) => query.where('kind', 'like', kinds[only!]))
      .orderBy('at', 'desc')
      .orderBy('contactEvents.id', 'desc')
      // One more than fits, to know whether there are older ones.
      .limit(limit + 1)
      .execute()
    const fields = await readFields(db)
    response.json({
      events: events.slice(0, limit).map(({ details, userId, ...event }) => ({
        ...event,
        details: event.kind === 'contact.changed' ? withoutHidden(details, fields) : details,
        mayEdit: event.kind === 'note' && contact.mayEdit && userId === user.id,
        mayDelete: event.kind === 'note' && contact.mayEdit && (userId === user.id || user.admin),
      })),
      more: events.length > limit,
    })
  })

  router.post('/:id/notes', allow('contacts.edit'), async ({ user, params, body }, response) => {
    const { id: contactId } = Contact.parse(params)
    const { text: note } = Note.parse(body)
    const id = await db.transaction().execute(async (transaction) => {
      const contact = await editable(transaction, user, contactId).forShare().executeTakeFirst()
      if (!contact) throw noContact()
      return addEvent(transaction, { contactId, kind: 'note', userId: user.id, note })
    })
    response.status(201).json({ id })
  })

  /** Only by who wrote it, so nobody puts words in the mouth of a colleague. */
  router.patch(
    '/:id/notes/:note',
    allow('contacts.edit'),
    async ({ user, params, body }, response) => {
      const { id: contactId, note: id } = OneNote.parse(params)
      const { text: note } = Note.parse(body)
      const changed = await db
        .updateTable('contactEvents')
        .set({ note, changedAt: sql`now()` })
        .where('id', '=', id)
        .where('contactId', 'in', editable(db, user, contactId))
        .where('kind', '=', 'note')
        .where('userId', '=', user.id)
        .returning('id')
        .executeTakeFirst()
      if (!changed) throw noNote()
      response.json({ id })
    },
  )

  router.delete('/:id/notes/:note', allow('contacts.edit'), async ({ user, params }, response) => {
    const { id: contactId, note: id } = OneNote.parse(params)
    const deleted = await db
      .deleteFrom('contactEvents')
      .where('id', '=', id)
      .where('contactId', 'in', editable(db, user, contactId))
      .where('kind', '=', 'note')
      .$if(!user.admin, (query) => query.where('userId', '=', user.id))
      .returning('id')
      .executeTakeFirst()
    if (!deleted) throw noNote()
    response.json({ id })
  })

  return router
}

/** The contact, if this person may change it. */
const editable = (db: Kysely<Database>, user: User, id: string) =>
  db
    .selectFrom('contacts')
    .select('contacts.id')
    .where('contacts.id', '=', id)
    .where(user.reach('contacts.edit', 'contacts.ownerId'))

/** Nobody sees the values of a field that is sensitive or deleted, only that it changed. */
function withoutHidden({ fields = {}, ...changes }: ContactChanges, known: ContactField[]) {
  const shown = new Set(known.filter(({ sensitive }) => !sensitive).map(({ name }) => name))
  return {
    ...changes,
    fields: Object.fromEntries(
      Object.entries(fields).map(([name, change]) => [name, shown.has(name) ? change : null]),
    ),
  }
}

const noNote = () =>
  fail(404, 'This note does not exist, or someone else wrote it.', 'no-note')
