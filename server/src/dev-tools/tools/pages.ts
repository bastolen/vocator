import { addressFrom, PageContent } from '../../page-content.ts'
import { makePage } from '../../pages.ts'
import { newRevision, past, pick, since, unique, type Tool } from '../tool.ts'
import { makeBlocks, subjects } from '../words.ts'

export default {
  title: 'Landing pages',
  description: 'Some published, some drafts.',
  order: 7,
  count: 15,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute()
    const make = (title: string) =>
      PageContent.parse({
        ...{ format: 1, title, description: 'An example of a landing page.', language: 'en' },
        blocks: makeBlocks(title),
      })
    const pages = await Promise.all(
      Array.from({ length: count }, async (_, n) => {
        const name = pick(subjects)
        const live = n % 3 !== 2 ? make(name) : null
        const isNewer = n % 4 === 1
        const publishedRevision = live && newRevision()
        const maker = makers.length ? pick(makers).id : null
        const createdAt = past()
        const publishedAt = live && since(createdAt)
        return {
          ...{ name, address: `${addressFrom(name)}-${unique()}` },
          ...{ published: live, publishedRevision, publishedAt },
          made: live && (await makePage(db, live)),
          draft: live && !isNewer ? live : make(name),
          revision: publishedRevision && !isNewer ? publishedRevision : newRevision(),
          ...{ createdBy: maker, changedBy: maker, createdAt },
          changedAt: since(publishedAt ?? createdAt),
        }
      }),
    )
    await db.insertInto('pages').values(pages).execute()
  },
} satisfies Tool
