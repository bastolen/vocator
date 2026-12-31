import { sql } from 'kysely';

import { addressFrom, PageContent } from '../../page-content.ts';
import { makePage } from '../../pages.ts';
import { newRevision, past, pick, since, unique, type Tool } from '../tool.ts';
import { makeBlocks, subjects } from '../words.ts';

export default {
  title: 'Landing pages',
  description: 'Some published, some drafts.',
  order: 7,
  count: 15,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    /** One in three has a form, when there are any. */
    const make = (title: string, form?: string) =>
      PageContent.parse({
        ...{ format: 1, title, description: 'An example of a landing page.', language: 'en' },
        blocks: [...makeBlocks(title), ...(form ? [{ id: 'form', type: 'form', form }] : [])],
      });
    const forms = await db
      .selectFrom('forms')
      .select('id')
      .where('published', 'is not', null)
      .where('deletedAt', 'is', null)
      .limit(5)
      .execute();
    const pages = await Promise.all(
      Array.from({ length: count }, async (_, n) => {
        const name = pick(subjects);
        const form = n % 3 === 0 && forms.length ? pick(forms).id : undefined;
        const live = n % 3 !== 2 ? make(name, form) : null;
        const isNewer = n % 4 === 1;
        const publishedRevision = live && newRevision();
        const maker = makers.length ? pick(makers).id : null;
        const createdAt = past();
        const publishedAt = live && since(createdAt);
        return {
          ...{ name, address: `${addressFrom(name)}-${unique()}` },
          ...{ published: live, publishedRevision, publishedAt },
          made: live && (await makePage(db, live)),
          draft: live && !isNewer ? live : make(name, form),
          revision: publishedRevision && !isNewer ? publishedRevision : newRevision(),
          ...{ createdBy: maker, changedBy: maker, createdAt },
          changedAt: since(publishedAt ?? createdAt),
        };
      }),
    );
    const made = await db
      .insertInto('pages')
      .values(pages)
      .returning(['id', 'published'])
      .execute();
    const views = made.flatMap(({ id, published }) => {
      const most = 5 + Math.floor(Math.random() * 200);
      return published
        ? Array.from({ length: 60 }, (_, ago) => ({
            ...{ pageId: id, views: 1 + Math.floor(Math.random() * most) },
            day: sql<string>`current_date - ${ago}::int`,
          }))
        : [];
    });
    if (views.length) {
      await db.insertInto('pageViews').values(views).execute();
    }
  },
} satisfies Tool;
