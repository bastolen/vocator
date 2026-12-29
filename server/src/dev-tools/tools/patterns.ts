import { PatternContent } from '../../email-content.ts';
import { newRevision, past, pick, since, type Tool } from '../tool.ts';
import { makeBlocks, subjects } from '../words.ts';

export default {
  title: 'Patterns',
  description: 'Some live, some drafts.',
  order: 4,
  count: 25,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    const patterns = Array.from({ length: count }, (_, n) => {
      const name = pick(subjects);
      const content = PatternContent.parse({ format: 3, blocks: makeBlocks(name) });
      const revision = newRevision();
      const live = n % 4 !== 3;
      const maker = makers.length ? pick(makers).id : null;
      const createdAt = past();
      return {
        ...{
          name,
          category: pick(['', 'Courses', 'News']),
          synced: false,
          draft: content,
          revision,
        },
        ...{ published: live ? content : null, publishedRevision: live ? revision : null },
        ...{ createdBy: maker, changedBy: maker, createdAt, changedAt: since(createdAt) },
      };
    });
    await db.insertInto('patterns').values(patterns).execute();
  },
} satisfies Tool;
