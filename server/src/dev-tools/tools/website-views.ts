import { sql } from 'kysely';

import { type Tool, unique } from '../tool.ts';

const websites = ['ateliernoord.example', 'shop.ateliernoord.example'];

export default {
  title: 'Website views',
  description: 'Pages of two websites, with 90 days of views.',
  order: 7,
  count: 20,
  async add(db, count) {
    const pages = await db
      .insertInto('websitePages')
      .values(
        Array.from({ length: count }, (_, n) => {
          const code = unique();
          return {
            website: websites[n % websites.length] ?? 'ateliernoord.example',
            ...{ address: `/courses/${code}`, title: `Course ${code}` },
          };
        }),
      )
      .returning('id')
      .execute();
    // One query for all days, because so many rows do not fit in the values of one.
    await sql`
      insert into website_page_views (page_id, day, views)
      select page.id, current_date - ago, 1 + floor(random() * page.most)::int
      from (
        select id, 5 + random() * 200 as most
        from unnest(${pages.map(({ id }) => id)}::uuid[]) id
      ) page, generate_series(0, 89) ago`.execute(db);
  },
} satisfies Tool;
