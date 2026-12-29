import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { sure } from './sure.ts';

const period = 15 * 60 * 1000;

/** Three wrong passwords or codes can be an attack. One or two are a typo, which is nobody's business. */
const enough = 3;

interface Failures {
  /** When each one was, and whether it was typed by someone who was signed in already. */
  tries?: { at: number; signedIn: boolean }[];
  /** The entry in the activity log about these. */
  entryId?: string;
}

/**
 * Remembers a wrong password, next to the count that makes people wait. After the third within 15
 * minutes there is one entry in the activity log. More of them change its number, and after 15
 * minutes a new entry begins. Signing in deletes the row, and so starts from zero. A wrong code for the
 * second step counts as a wrong password. Says whether this one made a new entry.
 */
export async function countFailure(
  db: Kysely<Database>,
  { email, signedIn, address }: { email: string; signedIn: boolean; address?: string },
) {
  return db.transaction().execute(async (transaction) => {
    const { rows } = await sql<{ failures: Failures }>`
      select failures from login_attempts where email = ${email} for update`.execute(transaction);
    if (!rows[0]) {
      return false;
    }
    const now = Date.now();
    let isNew = false;
    let { tries = [], entryId } = rows[0].failures;
    if (entryId && sure(tries[0]).at < now - period) {
      tries = [];
      entryId = undefined;
    }
    if (!entryId) {
      tries = tries.filter(({ at }) => at >= now - period);
    }
    tries.push({ at: now, signedIn });

    const details = { attempts: tries.length, signedIn: tries.some((one) => one.signedIn) };
    if (entryId) {
      await transaction
        .updateTable('activity')
        .set({ details, address: address ?? null })
        .where('id', '=', entryId)
        .execute();
    } else if (tries.length >= enough) {
      const subject = await transaction
        .selectFrom('users')
        .select(['id', 'name'])
        .where('email', '=', email)
        .executeTakeFirst();
      if (subject) {
        isNew = true;
        entryId = await record(transaction, { kind: 'login.failed', subject, details, address });
      }
    }
    const failures: Failures = { tries, entryId };
    await sql`
      update login_attempts set failures = ${JSON.stringify(failures)}::jsonb
      where email = ${email}`.execute(transaction);
    return isNew;
  });
}
