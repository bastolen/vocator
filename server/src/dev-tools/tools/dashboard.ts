import { sql } from 'kysely';

import { sure } from '../../sure.ts';
import { pick, random, unique, type Tool } from '../tool.ts';

const day = 86_400_000;
const names = ['Newsletter', 'Active in the Netherlands', 'Took a course before', 'Teachers'];
const people = [
  'Sanne',
  'Joris',
  'Maud',
  'Youssef',
  'Eva',
  'Thijs',
  'Aylin',
  'Bram',
  'Chidi',
  'Femke',
];

/** Busy in the week and quiet in the weekend, as most lists are. */
function recent() {
  for (;;) {
    const at = new Date(Date.now() - Math.random() * 30 * day);
    const isWeekend = [0, 6].includes(at.getDay());
    if (Math.random() < (isWeekend ? 0.2 : 0.5 + 0.5 * Math.sin(at.getTime() / (3 * day)))) {
      return at;
    }
  }
}

export default {
  title: 'A month for the dashboard',
  description: 'New contacts, segments, imports and a command that failed.',
  count: 250,
  async add(db, count) {
    const user = await db
      .selectFrom('users')
      .select(['id', 'name'])
      .orderBy('id')
      .executeTakeFirst();
    const userId = user?.id ?? null;
    const userName = user?.name ?? 'Noor Bakker';
    await db.transaction().execute(async (transaction) => {
      await transaction
        .insertInto('contacts')
        .values(
          Array.from({ length: count }, () => {
            const firstName = pick(people);
            return {
              firstName,
              email: `${firstName}.${unique()}@example.com`.toLowerCase(),
              createdAt: recent(),
            };
          }),
        )
        .execute();

      const made = await transaction
        .insertInto('segments')
        .values(names.map((name) => ({ name: `${name} ${unique().slice(-4)}` })) as never)
        .returning('id')
        .execute();
      for (const { id } of made) {
        let now = 500 + random(5000);
        const step = random(5) - 1;
        const counts = Array.from({ length: 40 }, (_, at) => {
          const change = step * random(12) + random(7) - 3;
          now = Math.max(1, now + change);
          return {
            ...{
              segmentId: id,
              at: new Date(Date.now() - (39 - at) * day - 3_600_000),
              people: now,
            },
            ...{ joined: Math.max(0, change), left: Math.max(0, -change) },
          };
        });
        await transaction
          .insertInto('segmentCounts')
          .values(counts as never)
          .execute();
        await transaction
          .updateTable('segments')
          .set({ people: now, updatedAt: sql<Date>`clock_timestamp()` } as never)
          .where('id', '=', id)
          .execute();
      }

      const result = (added: number, updated: number, skipped: number) =>
        JSON.stringify({ added, updated, same: 0, skipped, duplicates: 0 });
      const imports = [
        { name: 'teachers.csv', days: 26, status: 'done', result: result(18, 0, 4) },
        { name: 'newsletter-2026.csv', days: 13, status: 'done', result: result(12_400, 310, 0) },
        { name: 'fair-visitors.csv', days: 0.1, status: 'stopped', problem: 'import-failed' },
      ];
      for (const { days, ...one } of imports) {
        const at = new Date(Date.now() - days * day);
        const times = { createdAt: at, startedAt: at, workedAt: at, finishedAt: at };
        await transaction
          .insertInto('contactImports')
          .values({ ...one, ...times, userId, userName, lines: 100, total: 100 } as never)
          .execute();
      }
      const colleagues = await transaction
        .selectFrom('users')
        .select(['id', 'name'])
        .limit(5)
        .execute();
      const kinds = ['login.in', 'segment.changed', 'segment.made', 'email.published'];
      await transaction
        .insertInto('activity')
        .values(
          colleagues.map(({ id, name }, index) => ({
            ...{ userId: id, userName: name, kind: sure(kinds[index % kinds.length]) },
            ...{ subjectName: index % kinds.length ? pick(names) : name, details: '{}' },
            at: new Date(Date.now() - (index + 1) * 3_100_000),
          })) as never,
        )
        .execute();

      const at = new Date(Date.now() - day / 3);
      await transaction
        .insertInto('commandRuns')
        .values({ command: 'segment:update', startedAt: at, endedAt: at, failed: true })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
  },
} satisfies Tool;
