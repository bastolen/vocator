import { Content } from '../../email-content.ts';
import { newRevision, past, pick, since, type Tool } from '../tool.ts';
import { makeBlocks, subjects } from '../words.ts';

export default {
  title: 'Emails',
  description: 'Drafts with a few blocks.',
  order: 3,
  count: 25,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    const emails = Array.from({ length: count }, () => {
      const subject = pick(subjects);
      const createdAt = past();
      const maker = makers.length ? pick(makers).id : null;
      return {
        name: `${subject}, ${createdAt.getFullYear()}`,
        draft: Content.parse({
          ...{ format: 3, subject: [{ type: 'text', text: subject }], preview: [] },
          blocks: makeBlocks(subject),
        }),
        ...{ revision: newRevision(), createdBy: maker, changedBy: maker },
        ...{ createdAt, changedAt: since(createdAt) },
      };
    });
    await db.insertInto('emails').values(emails).execute();
  },
} satisfies Tool;
