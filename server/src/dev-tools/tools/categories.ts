import { sql } from 'kysely';

import { coreKinds } from '../../category-links.ts';
import { pick, random, since, unique, type Tool } from '../tool.ts';

const names = [
  ...['Open day', 'Evening courses', 'Summer school', 'New students', 'Newsletter'],
  ...['Alumni', 'Exhibition', 'Workshops', 'Year report', 'Gift cards'],
];

export default {
  title: 'Categories',
  description: 'With some of the items that are there.',
  order: 9,
  count: 5,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    const taken = new Set(
      (await db.selectFrom('categories').select('name').execute()).map(({ name }) => name),
    );
    const free = names.filter((name) => !taken.has(name));
    const yearAgo = new Date(Date.now() - 365 * 86_400_000);
    const made = await db
      .insertInto('categories')
      .values(
        Array.from({ length: count }, (_, n) => ({
          name: free[n] ?? `${pick(names)} ${unique()}`,
          description: n % 3 ? '' : 'Everything that belongs together, as an example.',
          createdBy: makers.length ? pick(makers).id : null,
          createdAt: since(yearAgo),
        })),
      )
      .returning('id')
      .execute();
    // Up to five of each kind, and the last category stays empty when there are more.
    for (const { id } of made.slice(0, Math.max(1, made.length - 1))) {
      for (const kind of coreKinds) {
        await sql`
          insert into category_items (category_id, kind, item_id)
          select ${id}, ${kind}, id::text from ${sql.table(kind)}
          order by random() limit ${random(6)}`.execute(db);
      }
    }
  },
} satisfies Tool;
