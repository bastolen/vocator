import { sql } from 'kysely';

import { addScore, levelAt, readScores } from '../../scores.ts';
import { pick, random, type Tool } from '../tool.ts';

/** Next to the one that is there from the start. */
const examples = [
  { name: 'donor', title: 'Donor', description: 'How likely someone is to give' },
  { name: 'volunteer', title: 'Volunteer', description: 'How much someone helps' },
];
const reasons = [
  ...['Came to the open day', 'Asked about the new courses', 'Gave at the winter market'],
  'Helped with the summer fair',
];
const lessReasons = ['Did not come to the last three courses', 'Stopped the monthly gift'];

const day = 86_400_000;

export default {
  title: 'Scores',
  description: 'For contacts without points, over the last year.',
  order: 2.5,
  count: 200,
  add: (db, count) =>
    db.transaction().execute(async (transaction) => {
      const there = await readScores(transaction);
      for (const score of examples) {
        if (
          there.some(({ name, title }) => name === score.name || title.toLowerCase() === score.name)
        ) {
          continue;
        }
        await addScore(transaction, score, { user: { may: () => true, reach: () => sql`true` } });
      }
      const scores = await readScores(transaction);
      const users = await transaction.selectFrom('users').select(['id', 'name']).execute();
      const contacts = await transaction
        .selectFrom('contacts')
        .select(['id', 'createdAt'])
        .where('known', '=', true)
        .where('leftOutOfScoresAt', 'is', null)
        .where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom('contactScores')
                .select('contactId')
                .whereRef('contactId', '=', 'contacts.id'),
            ),
          ),
        )
        .orderBy(sql`random()`)
        .limit(count)
        .execute();

      const totals = [];
      const days = new Map<
        string,
        { contactId: string; scoreId: string; day: string; points: number }
      >();
      const events = [];
      // Colleagues take turns.
      let turn = 0;
      for (const { id: contactId, createdAt } of contacts) {
        for (const { id: scoreId, title, levels } of scores) {
          if (Math.random() < 0.3) {
            continue;
          }
          const length = Math.min(400 * day, Date.now() - createdAt.getTime());
          const moments = Array.from(
            { length: 2 + random(12) },
            () => new Date(Date.now() - Math.random() * length),
          ).toSorted((one, other) => one.getTime() - other.getTime());
          let points = 0;
          for (const at of moments) {
            const add = pick([1, 1, 2, 5, 5, 8, 10, 15, 25, -3, -10]);
            const [from, to] = [levelAt(levels, points), levelAt(levels, points + add)];
            points += add;
            const on = at.toISOString().slice(0, 10);
            days.set(`${contactId} ${scoreId} ${on}`, { contactId, scoreId, day: on, points });
            const by = users[turn++ % users.length];
            const why = pick(add > 0 ? reasons : lessReasons);
            const score = { id: scoreId, title };
            const line = { contactId, at, userId: by?.id ?? null, userName: by?.name ?? null };
            events.push({
              ...{ ...line, kind: 'score.changed' },
              details: { score, points: [{ title, add }], why },
            });
            if (from.id !== to.id) {
              events.push({
                ...{ ...line, at: new Date(at.getTime() + 1), kind: 'score.level' },
                details: { score, level: [from.title, to.title], why },
              });
            }
          }
          totals.push({ contactId, scoreId, points });
        }
      }
      if (totals.length) {
        const rows = (values: object[]) => sql`${JSON.stringify(values)}::jsonb`;
        await transaction
          .insertInto('contactScores')
          .columns(['contactId', 'scoreId', 'points'])
          .expression(
            sql`select * from jsonb_to_recordset(${rows(totals)})
              as total ("contactId" uuid, "scoreId" uuid, points int)`,
          )
          .execute();
        await transaction
          .insertInto('contactScoreDays')
          .columns(['contactId', 'scoreId', 'day', 'points'])
          .expression(
            sql`select * from jsonb_to_recordset(${rows([...days.values()])})
              as day ("contactId" uuid, "scoreId" uuid, day date, points int)`,
          )
          .execute();
        for (let from = 0; from < events.length; from += 2000) {
          await transaction
            .insertInto('contactEvents')
            .values(events.slice(from, from + 2000))
            .execute();
        }
      }
      return contacts.length;
    }),
} satisfies Tool;
