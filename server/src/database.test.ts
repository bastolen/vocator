import { sql } from 'kysely';
import { afterAll, expect, test } from 'vitest';

import { createTestDatabase } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

test('a query outside a transaction never waits for one that is open', async () => {
  // More than there are connections for transactions, so some of them have to wait for their turn.
  const all = Array.from({ length: 30 }, (_, index) =>
    db.transaction().execute(async (transaction) => {
      await sql`select 1`.execute(transaction);
      const { rows } = await sql<{ index: number }>`select ${index}::int as index`.execute(db);
      return rows[0]?.index;
    }),
  );
  expect(await Promise.all(all)).toEqual(all.map((_, index) => index));
});
