import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

/** How many emails of a kind one account gets in how many minutes. */
const limits = {
  password: { most: 5, minutes: 60 },
  code: { most: 5, minutes: 15 },
  // To every administrator, about one request for another address.
  request: { most: 3, minutes: 24 * 60 },
  // Counts for who sends it, because a test can go to any address.
  test: { most: 20, minutes: 60 },
};

/** Counts an email that is about to be sent, and says whether it may be. */
export async function mayEmail(db: Kysely<Database>, userId: string, kind: keyof typeof limits) {
  const { most, minutes } = limits[kind];
  const old = sql`earlier.since < now() - ${minutes} * interval '1 minute'`;
  // One statement, so many requests at the same moment cannot slip through together.
  const { rows } = await sql`
    insert into email_limits as earlier (user_id, kind) values (${userId}, ${kind})
    on conflict (user_id, kind) do update set
      sent = case when ${old} then 1 else earlier.sent + 1 end,
      since = case when ${old} then now() else earlier.since end
    where earlier.sent < ${most} or ${old}
    returning sent`.execute(db);
  return rows.length > 0;
}
