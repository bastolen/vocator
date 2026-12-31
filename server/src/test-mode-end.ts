import { sql, type Kysely, type SqlBool } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import type { TestMode } from './test-mode.ts';

/** What would send to real people again when test mode ends. */

/** They are live, will be, or have someone in them. */
const canSend = sql<SqlBool>`paused_at is null and (
  live_version is not null or planned_version is not null or exists (
    select from campaign_runs where campaign_id = campaigns.id and ended_at is null
  )
)`;
/** One that started in test mode stays a test until its end, so it can go on. */
const isReal = sql<SqlBool>`status in ('planned', 'sending') and test_addresses is null`;

export interface Running {
  campaigns: number;
  broadcasts: number;
}

export async function countRunning(db: Kysely<Database>): Promise<Running> {
  const number = sql<number>`count(*)::int`.as('number');
  const [campaigns, broadcasts] = await Promise.all([
    db.selectFrom('campaigns').select(number).where(canSend).executeTakeFirstOrThrow(),
    db.selectFrom('broadcasts').select(number).where(isReal).executeTakeFirstOrThrow(),
  ]);
  return { campaigns: campaigns.number, broadcasts: broadcasts.number };
}

/** Pauses all of them. Someone starts each one again. */
export async function pauseRunning(
  transaction: Kysely<Database>,
  userId?: string,
): Promise<Running> {
  const campaigns = await transaction
    .updateTable('campaigns')
    .set({ pausedAt: sql`now()`, pausedBy: userId ?? null })
    .set({ pauseReason: JSON.stringify({ testMode: true }) })
    .where(canSend)
    .returning('id')
    .execute();
  const broadcasts = await transaction
    .updateTable('broadcasts')
    .set({ status: 'paused', problem: 'test-mode' })
    .where(isReal)
    .returning('id')
    .execute();
  return { campaigns: campaigns.length, broadcasts: broadcasts.length };
}

const marker = 'test-mode.was-on';

/**
 * Remembers whether test mode is on, to notice that someone turned it off in .env. Says whether that is
 * something new.
 */
export async function remember(transaction: Kysely<Database>, isOn: boolean) {
  const changed = isOn
    ? await transaction
        .insertInto('settings')
        .values({ name: marker, value: {} })
        .onConflict((conflict) => conflict.doNothing())
        .returning('name')
        .executeTakeFirst()
    : await transaction
        .deleteFrom('settings')
        .where('name', '=', marker)
        .returning('name')
        .executeTakeFirst();
  return Boolean(changed);
}

/**
 * Looks at the start whether test mode changed in .env. Nobody can be asked then, so when it is off,
 * everything that would send to real people pauses first.
 */
export async function noticeTestMode(db: Kysely<Database>, testMode: TestMode) {
  const { isOn, addresses } = await testMode.current();
  await db.transaction().execute(async (transaction) => {
    if (!(await remember(transaction, isOn))) {
      return;
    }
    if (isOn) {
      const details = { allowed: addresses.join(', ') };
      return record(transaction, { kind: 'test-mode.on', details });
    }
    const paused = await pauseRunning(transaction);
    await record(transaction, { kind: 'test-mode.off', details: { ...paused } });
  });
}
