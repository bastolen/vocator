import type { Database } from '@vocator/plugin-kit/server'
import express, { Router, type Request, type Response } from 'express'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { fieldsOf, readAnswers, readSent, type Sent } from './form-answers.ts'
import { formLeaves, questionsIn, type FormContent } from './form-content.ts'
import { openFields, type EntryWork } from './form-entries.ts'
import { drawDone, drawForm, drawGone, formHeaders, type Picture } from './form-page.ts'
import type { PluginQuestions } from './form-questions.ts'
import { findSpam, secondsSince, type SpamChecks, type Visits } from './form-visits.ts'
import { mediaPath } from './pictures.ts'

interface Options {
  db: Kysely<Database>
  visits: Visits
  questions: PluginQuestions
  spamChecks: SpamChecks
  work: EntryWork
}

/**
 * Forms for visitors, at `/e/forms`. Websites show them in a frame. Everyone can open them, without a
 * cookie, so they never show anything that Vocator knows about someone.
 */
export function publicFormsRouter({ db, visits, questions, spamChecks, work }: Options) {
  const router = Router()

  async function find(request: Request<{ id: string }>) {
    const { data: id } = z.uuid().safeParse(request.params.id)
    if (!id) return
    const form = await db
      .selectFrom('forms')
      .select(['id', 'name', 'published'])
      .where('id', '=', id)
      .executeTakeFirst()
    return form?.published ? { ...form, published: form.published } : undefined
  }
  type Form = NonNullable<Awaited<ReturnType<typeof find>>>

  async function picturesOf({ blocks }: FormContent) {
    const ids = formLeaves(blocks).flatMap((block) =>
      block.type === 'image' && block.picture ? [block.picture] : [],
    )
    if (!ids.length) return new Map<string, Picture>()
    const pictures = await db
      .selectFrom('pictures')
      .select(['id', 'type', 'width', 'height'])
      .where('id', 'in', ids)
      .execute()
    return new Map(
      pictures.map(({ width, height, ...picture }) => [
        picture.id,
        { path: mediaPath(picture), width, height },
      ]),
    )
  }

  /** `more` is what someone sent. Without it, they get an empty form. */
  async function show(
    form: Form,
    request: Request,
    visit: { token: string; puzzle: string },
    sent: Sent,
    more?: { errors?: Map<string, string>; failed?: boolean },
  ) {
    const { id, published: content } = form
    return drawForm({
      ...{ content, action: `/e/forms/${id}`, ...visit, plugins: questions, sent },
      ...{ pictures: await picturesOf(content), isSent: more !== undefined },
      ...{ errors: more?.errors ?? new Map(), failed: more?.failed },
      language: languageOf(request),
    })
  }

  router.get('/forms/:id', async (request, response) => {
    const form = await find(request)
    response.set(formHeaders(form?.published.after))
    if (!form) return void response.status(404).send(drawGone(languageOf(request)))
    const visit = visits.open(form.id, request.get('Referer'))
    response.send(await show(form, request, visit, startWith(form.published, request.query)))
  })

  router.post(
    '/forms/:id',
    express.urlencoded({ extended: false, limit: '1mb', parameterLimit: 2000 }),
    async (request, response) => {
      const form = await find(request)
      response.set(formHeaders(form?.published.after))
      const answer = answerFor(request, response)
      if (!form) return answer(404, drawGone(languageOf(request)))
      const { published } = form
      const sent = readSent(request.body)
      const [token = ''] = sent._token ?? []
      const visit = visits.read(form.id, token)
      /** Someone who waited too long gets a new start, with everything that they filled in. */
      const again = async (status: number) =>
        answer(
          status,
          await show(form, request, visits.open(form.id), sent, { failed: true }),
        )
      if (!visit) return again(400)

      const { ip: address } = request
      const [trap] = sent['contact-url'] ?? []
      const [proof] = sent._proof ?? []
      const { reasons, refuse } = await findSpam(db, { visit, trap, proof, address })
      if (refuse) return again(429)
      const read = readAnswers(published, sent, questions)
      if (read.errors.size) {
        const { errors } = read
        const page = await show(form, request, { token, puzzle: visit.id }, sent, { errors })
        return answer(422, page)
      }
      const spam: string[] = reasons
      if (!spam.length) {
        // Sensitive fields are never for plugins, and a deleted one can have been sensitive.
        const open = await openFields(db, { may: () => false })
        const fields = fieldsOf(published)
        const answers = Object.fromEntries(
          Object.entries(read.answers).filter(
            ([name]) => fields[name] === undefined || open!.includes(fields[name]),
          ),
        )
        const found = await spamChecks.find({
          ...{ form: { id: form.id, name: form.name }, answers, address },
          ...{ page: visit.page, seconds: secondsSince(visit) },
        })
        spam.push(...found)
      }
      if (!(await work.save(form, visit, read, { address, spam }))) return again(409)
      // Suspected spam gets the same answer, so nobody can find out what the checks look at.
      const { after } = published
      if (after.type === 'message') return answer(200, drawDone(published, languageOf(request)))
      const page = after.link.trim()
      if (request.get('Vocator-Form')) return void response.json({ page })
      response.redirect(303, page)
    },
  )

  return router
}

/** The script puts the new page in the place of the old one. Without it, the browser shows it. */
const answerFor = (request: Request, response: Response) => (status: number, html: string) => {
  if (request.get('Vocator-Form')) response.json({ html })
  else response.status(status).send(html)
}

const languageOf = (request: Request) => (request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en')

/**
 * What a website already filled in, in the address of the form: `?course=pottery`. It cannot tick a box
 * for someone, because that would not be their own consent.
 */
function startWith({ blocks }: FormContent, query: Request['query']): Sent {
  const given = readSent(query)
  const sent: Sent = {}
  for (const { name, type } of questionsIn(blocks)) {
    if (type !== 'consent' && type !== 'checkbox' && given[name]) sent[name] = given[name]
  }
  return sent
}
