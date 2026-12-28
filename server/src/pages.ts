import type { Database, PluginContext } from '@vocator/plugin-kit/server'
import { Router, type Request, type RequestHandler } from 'express'
import { sql, type Generated, type Kysely } from 'kysely'
import { z } from 'zod'
import { record, type Kind } from './activity.ts'
import { Words, type Problem } from './email-content.ts'
import { fillHtml, type Pieces } from './email-render.ts'
import { fail, isTaken } from './errors.ts'
import { pageHeaders, previewHeaders } from './headers.ts'
import {
  addressFrom,
  addressProblem,
  pageLanguages,
  findPageProblems,
  mostAddress,
  newPage,
  PageContent,
} from './page-content.ts'
import { renderPage, type MadePage } from './page-render.ts'
import { findGone, keepPagePictures, picturesOf } from './pictures.ts'
import { defaultTheme, themeOf } from './themes.ts'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    pages: {
      id: Generated<string>
      name: string
      /** What comes behind the domain, without the first slash. */
      address: string
      draft: PageContent
      revision: string
      /** What visitors get. */
      published: PageContent | null
      publishedRevision: string | null
      publishedAt: Date | null
      /** The HTML of what visitors get. */
      made: MadePage | null
      createdBy: string | null
      createdAt: Generated<Date>
      changedBy: string | null
      changedAt: Generated<Date>
    }
    pageAddresses: { address: string; pageId: string }
    pagePictures: { pageId: string; pictureId: string }
  }
}

const Id = z.object({ id: z.uuid() })
const Name = Words(200).pipe(z.string().trim().min(1))
const Named = z.object({ name: Name })
const Address = z
  .string()
  .max(mostAddress)
  .transform((address) => address.trim().replace(/^\/+|\/+$/g, ''))
const NewPage = z.object({
  name: Name,
  address: Address.optional(),
  language: z.enum(pageLanguages).default('en'),
})
const Revision = z.string().regex(/^[0-9a-f]{32}$/)
const ofRevision = z.object({ revision: Revision })
/** The same as for the draft of an email. */
const Draft = z.object({
  content: PageContent,
  from: z.array(Revision).min(1).max(100),
  to: Revision,
})
const Shown = z.object({ version: z.literal('live').optional() })

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  publicUrl: string
}

/** The routes to work on landing pages, at `/auth/api/pages`. */
export function pagesRouter({ db, allow, publicUrl }: Options) {
  const router = Router()

  router.get('/', allow('pages.view'), async (_request, response) => {
    const pages = await db
      .selectFrom('pages')
      .leftJoin('users', 'users.id', 'pages.changedBy')
      .select(['pages.id', 'pages.name', 'address', 'changedAt', 'users.name as changedBy'])
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select(sql<boolean>`published is not null`.as('published'))
      .orderBy((row) => row.fn('lower', ['pages.name']))
      .orderBy('pages.id')
      .execute()
    response.json({ pages, publicUrl })
  })

  router.post('/', allow('pages.edit'), async (request, response) => {
    const { name, address, language } = NewPage.parse(request.body)
    const id = await change(async (transaction) => {
      const draft = { ...newPage(name, language), ...(await defaultTheme(transaction)) }
      const at = address ? await take(transaction, address) : await findFree(transaction, name)
      const id = await add(transaction, request, name, at, draft)
      await write(transaction, request, 'page.made', { id, name }, { address: at })
      return id
    })
    response.status(201).json({ id })
  })

  router.get('/:id', allow('pages.view'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const page = await db
      .selectFrom('pages')
      .leftJoin('users', 'users.id', 'pages.changedBy')
      .select(['pages.id', 'pages.name', 'address', 'draft', 'revision'])
      .select(['published', 'publishedRevision', 'publishedAt'])
      .select(['changedAt', 'changedBy as changedById', 'users.name as changedBy'])
      .where('pages.id', '=', id)
      .executeTakeFirst()
    if (!page) throw noPage()
    response.json({ ...page, publicUrl, problems: await problemsOf(db, page.draft) })
  })

  /** The page as visitors get it, or as it will be, for in a frame. */
  router.get('/:id/preview', allow('pages.view'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { version } = Shown.parse(request.query)
    const page = await db
      .selectFrom('pages')
      .select(['address', 'draft', 'made'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!page || (version && !page.made)) throw noPage()
    const { html } = version ? page.made! : await makePage(db, page.draft)
    // Without this, a link would open inside the frame.
    const shown = fillPage(html, publicUrl, page.address).replace(
      '<head>',
      '<head>\n<base target="_blank">',
    )
    response.set(previewHeaders).type('html').send(shown)
  })

  // The draft saves by itself, so this is not in the activity log.
  router.put('/:id', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { content, from, to } = Draft.parse(request.body)
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select('revision')
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!page) throw noPage()
      if (!from.includes(page.revision)) throw draftChanged()
      await transaction
        .updateTable('pages')
        .set({ draft: content, revision: to })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute()
    })
    response.json({ problems: await problemsOf(db, content) })
  })

  router.put('/:id/name', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { name } = Named.parse(request.body)
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('pages')
        .select('name')
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!old) throw noPage()
      if (old.name === name) return
      await transaction
        .updateTable('pages')
        .set({ name, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute()
      await write(transaction, request, 'page.renamed', { id, name }, { name: [old.name, name] })
    })
    response.json({ id })
  })

  /** Works right away, also for a published page. The old address goes on to the new one. */
  router.put('/:id/address', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { address: wanted } = z.object({ address: Address }).parse(request.body)
    await change(async (transaction) => {
      const old = await transaction
        .selectFrom('pages')
        .select(['name', 'address', 'published'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!old) throw noPage()
      if (old.address === wanted) return
      const address = await take(transaction, wanted)
      await transaction
        .updateTable('pages')
        .set({ address, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute()
      // Nobody can know the address of a page that was never there.
      if (old.published) {
        await transaction
          .insertInto('pageAddresses')
          .values({ address: old.address, pageId: id })
          .execute()
      }
      const details = { address: [old.address, address] }
      await write(transaction, request, 'page.moved', { id, name: old.name }, details)
    })
    response.json({ id })
  })

  /** The copy starts as a draft, with what is in the draft of this one. */
  router.post('/:id/copy', allow('pages.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params)
    const { name } = Named.parse(request.body)
    const id = await change(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'draft'])
        .where('id', '=', from)
        .executeTakeFirst()
      if (!page) throw noPage()
      const address = await findFree(transaction, name)
      const id = await add(transaction, request, name, address, page.draft)
      await write(transaction, request, 'page.copied', { id, name }, { from: page.name, address })
      return id
    })
    response.status(201).json({ id })
  })

  /** Of two people who publish at the same time, the second hears that nothing is new. */
  router.post('/:id/publish', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { revision } = ofRevision.parse(request.body)
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'address', 'draft', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!page) throw noPage()
      if (page.revision !== revision) throw draftChanged()
      if (page.publishedRevision === revision) {
        throw fail(409, 'Nothing changed since you published it.', 'nothing-new')
      }
      if ((await problemsOf(transaction, page.draft)).length) {
        throw fail(400, 'This landing page is not finished.', 'page-not-finished')
      }
      // First, so nobody deletes a picture before the HTML is there.
      await keepPagePictures(transaction, id, page.draft)
      await transaction
        .updateTable('pages')
        .set({ published: page.draft, publishedRevision: revision, publishedAt: new Date() })
        .set({ made: await makePage(transaction, page.draft) })
        .where('id', '=', id)
        .execute()
      const { name, address } = page
      await write(transaction, request, 'page.published', { id, name }, { address })
    })
    response.json({ id })
  })

  /** Takes it offline. The draft stays as it is. */
  router.post('/:id/unpublish', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .updateTable('pages')
        .set({ published: null, publishedRevision: null, publishedAt: null, made: null })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .where('published', 'is not', null)
        .returning(['name', 'address'])
        .executeTakeFirst()
      if (!page) throw fail(409, 'This landing page is not published.', 'page-not-published')
      await keepPagePictures(transaction, id)
      const { name, address } = page
      await write(transaction, request, 'page.unpublished', { id, name }, { address })
    })
    response.json({ id })
  })

  /** Throws the draft away, and starts again from what visitors get. */
  router.post('/:id/discard', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { revision } = ofRevision.parse(request.body)
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'published', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!page?.published) throw noPage()
      if (page.revision !== revision) throw draftChanged()
      if (page.publishedRevision === revision) return
      // A new one for both, so an editor that is still open cannot save over it without knowing.
      const next = newRevision()
      await transaction
        .updateTable('pages')
        .set({ draft: page.published, revision: next, publishedRevision: next })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute()
      await write(transaction, request, 'page.discarded', { id, name: page.name })
    })
    response.json({ id })
  })

  router.delete('/:id', allow('pages.delete'), async (request, response) => {
    const { id } = Id.parse(request.params)
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .deleteFrom('pages')
        .where('id', '=', id)
        .returning(['name', 'address'])
        .executeTakeFirst()
      if (!page) return
      const { name, address } = page
      await write(transaction, request, 'page.deleted', { id, name }, { address })
    })
    response.json({ id })
  })

  /** Two people can want the same address at the same moment. */
  async function change<T>(work: (transaction: Kysely<Database>) => Promise<T>) {
    try {
      return await db.transaction().execute(work)
    } catch (error) {
      throw isTaken(error) ? addressTaken() : error
    }
  }

  return router
}

/** Sends the landing page at an address, to everyone. The HTML is there already. */
export function publicPages(db: Kysely<Database>, publicUrl: string): RequestHandler {
  return async (request, response, next) => {
    if (!['GET', 'HEAD'].includes(request.method)) return next()
    const address = request.path.replace(/^\/|\/+$/g, '').toLowerCase()
    if (addressProblem(address)) return next()
    const page = await db
      .selectFrom('pages')
      .select('made')
      .where('address', '=', address)
      .executeTakeFirst()
    if (page) {
      if (!page.made) return next()
      const { html, styles } = page.made
      return response
        .set(pageHeaders(styles))
        .type('html')
        .send(fillPage(html, publicUrl, address))
    }
    const moved = await db
      .selectFrom('pageAddresses')
      .innerJoin('pages', 'pages.id', 'pageId')
      .select('pages.address')
      .where('pageAddresses.address', '=', address)
      .where('published', 'is not', null)
      .executeTakeFirst()
    if (!moved) return next()
    const { search } = new URL(request.originalUrl, publicUrl)
    // Another page can take the old address, so a browser may not remember this.
    response.set('Cache-Control', 'no-cache').redirect(301, `/${moved.address}${search}`)
  }
}

/** Fills in what someone only knows at a visit. The address of Vocator can change. */
function fillPage(html: Pieces, publicUrl: string, address: string) {
  const site = publicUrl.replace(/\/+$/, '')
  return fillHtml(html, { 'page:site': site, 'page:url': `${site}/${address}` })
}

/** With the picture for social media, which is not in a block. */
const withShared = ({ blocks, picture }: PageContent) => ({
  blocks: picture ? [...blocks, { id: 'picture', type: 'image' as const, picture }] : blocks,
})

export async function makePage(db: Kysely<Database>, content: PageContent) {
  const { theme, css } = await themeOf(db, content)
  return renderPage(content, { ...theme, css }, await picturesOf(db, withShared(content)))
}

const problemsOf = async (db: Kysely<Database>, content: PageContent): Promise<Problem[]> => [
  ...findPageProblems(content),
  ...(await findGone(db, withShared(content))),
]

/** Checks an address that someone chose. It can have been the old one of another page. */
async function take(db: Kysely<Database>, address: string) {
  const problem = addressProblem(address)
  if (problem === 'address-reserved') {
    throw fail(400, 'Vocator uses this address itself.', problem)
  }
  if (problem) {
    throw fail(400, 'An address has small letters, numbers, hyphens and slashes.', problem)
  }
  const other = await db
    .selectFrom('pages')
    .select('id')
    .where('address', '=', address)
    .executeTakeFirst()
  if (other) throw addressTaken()
  await db.deleteFrom('pageAddresses').where('address', '=', address).execute()
  return address
}

/** An address that fits the name, with a number behind it when another page has or had it. */
async function findFree(db: Kysely<Database>, name: string) {
  const first = addressFrom(name)
  const { rows } = await sql<{ address: string }>`
    select address from pages where starts_with(address, ${first})
    union all select address from page_addresses where starts_with(address, ${first})
  `.execute(db)
  const taken = new Set(rows.map(({ address }) => address))
  if (!taken.has(first)) return first
  let number = 2
  while (taken.has(`${first}-${number}`)) number++
  return `${first}-${number}`
}

async function add(
  db: Kysely<Database>,
  { user }: Request,
  name: string,
  address: string,
  draft: PageContent,
) {
  const { id } = await db
    .insertInto('pages')
    .values({ name, address, draft, revision: newRevision(), createdBy: user.id, changedBy: user.id })
    .returning('id')
    .executeTakeFirstOrThrow()
  return id
}

const newRevision = () => crypto.randomUUID().replaceAll('-', '')

const write = (
  db: Kysely<Database>,
  request: Request,
  kind: Kind,
  subject: { id: string; name: string },
  details = {},
) => record(db, { kind, userId: request.user.id, subject, details, address: request.ip })

const noPage = () => fail(404, 'This landing page does not exist.', 'no-page')
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed')
const addressTaken = () => fail(409, 'Another landing page has this address.', 'address-taken')
