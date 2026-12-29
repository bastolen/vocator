import { sql, type Kysely, type SqlBool } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

/** Whether a broadcast that did not end uses one of these, which then has to stay. */
export async function isInBroadcast(
  db: Kysely<Database>,
  what: { email: string } | { segment: string },
) {
  const found = await db
    .selectFrom('broadcasts')
    .select('id')
    .where(
      'email' in what
        ? sql<SqlBool>`email_id = ${what.email} and status in ('planned', 'sending', 'paused')`
        : sql<SqlBool>`started_at is null and status in ('planned', 'paused')
            and (segments || without) @> ${JSON.stringify([{ id: what.segment }])}::jsonb`,
    )
    .limit(1)
    .executeTakeFirst();
  return Boolean(found);
}
