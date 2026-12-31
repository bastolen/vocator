import { sql } from 'kysely';

import { past, since, type Tool } from '../tool.ts';

export default {
  title: 'Anonymous contacts',
  description: 'No email or external ID.',
  order: 2,
  count: 1000,
  async add(db, count) {
    const visitors = Array.from({ length: count }, () => {
      const createdAt = past();
      return {
        id: sql<string>`uuidv7(${createdAt}::timestamptz - now())`,
        ...{ createdAt, activeAt: since(createdAt) },
      };
    });
    await db.insertInto('contacts').values(visitors).execute();
  },
} satisfies Tool;
