import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';

/**
 * Counts a try to guess a password or code of an account, before it is checked. After five wrong
 * ones there is a wait before the next: 2 seconds, then 4, up to a minute. It never becomes longer,
 * because then anyone could keep someone else out. Unknown addresses count too, so the answer does
 * not give away who has an account.
 */
export async function countAttempt(db: Kysely<Database>, email: string) {
  await sql`delete from login_attempts where next_at < now() - interval '1 day'`.execute(db);
  // One statement, so many tries at the same moment cannot slip through together.
  const { rows } = await sql`
    insert into login_attempts as earlier (email) values (${email})
    on conflict (email) do update set
      attempts = earlier.attempts + 1,
      next_at = clock_timestamp() + case
        when earlier.attempts < 5 then interval '0'
        else least(power(2, least(earlier.attempts, 20) - 4), 60) * interval '1 second'
      end
    where earlier.next_at <= clock_timestamp()
    returning attempts`.execute(db);
  if (!rows.length) {
    const wait = await secondsToWait(db, email);
    throw fail(429, 'Too many tries. Wait a minute and try again.', 'too-many', wait);
  }
}

/** After how many seconds someone can try again, or nothing when that is right away. */
export async function secondsToWait(db: Kysely<Database>, email: string) {
  const { rows } = await sql<{ wait: number }>`
    select ceil(extract(epoch from next_at - clock_timestamp()))::int as wait
    from login_attempts where email = ${email}`.execute(db);
  return rows[0] && rows[0].wait > 0 ? rows[0].wait : undefined;
}

/**
 * Lets the next try go ahead, but keeps counting. For someone who chose a new password with a link,
 * and still has to give a code: whoever can read their email would otherwise get new tries that way.
 */
export async function skipWait(db: Kysely<Database>, email: string) {
  await sql`update login_attempts set next_at = now() where email = ${email}`.execute(db);
}

/** Starts counting from zero, because someone signed in or gave the right password. */
export async function forgetAttempts(db: Kysely<Database>, email: string) {
  await sql`delete from login_attempts where email = ${email}`.execute(db);
}
