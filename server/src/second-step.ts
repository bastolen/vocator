import { randomInt } from 'node:crypto';

import { sql, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { fail } from './errors.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    secondSteps: {
      userId: string;
      secret: string | null;
      verified: Generated<boolean>;
      newSecret: string | null;
      byEmail: Generated<boolean>;
      backupCodes: Generated<string>;
      failedVerificationCount: Generated<number>;
      lockedUntil: Date | null;
    };
    passkeys: {
      id: Generated<string>;
      userId: string;
      name: string | null;
      publicKey: string;
      credentialId: string;
      counter: number;
      deviceType: string;
      backedUp: boolean;
      createdAt: Generated<Date>;
    };
  }
}

/** What someone can give besides their password. */
export type Step = 'app' | 'email' | 'backup' | 'passkey';

export interface Steps {
  admin: boolean;
  app: boolean;
  byEmail: boolean;
  passkeys: number;
}

/** The second steps that someone has. */
export async function findSteps(db: Kysely<Database>, userId: string): Promise<Steps> {
  const { rows } = await sql<Steps>`
    select
      roles.admin,
      coalesce(second_steps.verified, false) as app,
      coalesce(second_steps.by_email, false) as by_email,
      (select count(*)::int from passkeys where passkeys.user_id = users.id) as passkeys
    from users
    join roles on roles.id = users.role_id
    left join second_steps on second_steps.user_id = users.id
    where users.id = ${userId}`.execute(db);
  if (!rows[0]) {
    throw fail(404, 'This user does not exist.', 'no-user');
  }
  return rows[0];
}

/**
 * Whether the app or passkey is there that an administrator needs. A link for a new password goes to
 * the same inbox as a code, so with codes by email one stolen inbox would be enough.
 */
export const isStrong = ({ app, passkeys }: Steps) => app || passkeys > 0;

/**
 * Whether a code by email is enough to come in. Not next to an app, which would add nothing then.
 * Someone who had these codes before becoming an administrator uses one to set up something better.
 */
export const mayUseEmail = (steps: Steps) =>
  steps.byEmail && !steps.app && !(steps.admin && isStrong(steps));

/** Remembers a code from an app. Says no when it was used before, because each one works once. */
export async function claimCode(db: Kysely<Database>, userId: string, code: string) {
  // An app shows a code for 30 seconds, and it still works 30 seconds before and after that.
  await sql`delete from used_codes where at < now() - interval '2 minutes'`.execute(db);
  const { rows } = await sql`
    insert into used_codes (user_id, code) values (${userId}, ${code})
    on conflict do nothing returning code`.execute(db);
  return rows.length > 0;
}

export async function isUsedCode(db: Kysely<Database>, userId: string, code: string) {
  const { rows } = await sql`
    select from used_codes where user_id = ${userId} and code = ${code}`.execute(db);
  return rows.length > 0;
}

/** Ten codes for when someone lost their phone, without letters and digits that look the same. */
export function makeBackupCodes() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const part = () => Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join('');
  return Array.from({ length: 10 }, () => `${part()}-${part()}`);
}

/** Lets changes to the second steps of one person wait for each other. */
export const lockUser = (db: Kysely<Database>, userId: string) =>
  db.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();

/** From now on a password alone is enough again, and the backup codes stop working. */
export async function forgetSteps(db: Kysely<Database>, userId: string) {
  await db.deleteFrom('secondSteps').where('userId', '=', userId).execute();
  await db.updateTable('users').set({ twoFactorEnabled: false }).where('id', '=', userId).execute();
}

/**
 * Takes away every second step of someone who lost theirs, and signs them out everywhere. Without
 * `userId` it was done on the server.
 */
export async function resetSteps(
  db: Kysely<Database>,
  subject: { id: string; name: string },
  by: { userId?: string; address?: string } = {},
) {
  await db.transaction().execute(async (transaction) => {
    await lockUser(transaction, subject.id);
    await transaction.deleteFrom('passkeys').where('userId', '=', subject.id).execute();
    await transaction.deleteFrom('userSessions').where('userId', '=', subject.id).execute();
    await forgetSteps(transaction, subject.id);
    await record(transaction, { kind: 'step.reset', subject, ...by });
  });
}
