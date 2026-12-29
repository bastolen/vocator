import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { mayEmail } from './email-limits.ts';
import { findSteps, isUsedCode, mayUseEmail, type Step } from './second-step.ts';

type Context = Parameters<typeof getSessionFromCtx>[0];

/** Where someone who gave the right password sends the code. They are not signed in yet. */
export const codePaths: Record<string, Step> = {
  '/two-factor/verify-totp': 'app',
  '/two-factor/verify-otp': 'email',
  '/two-factor/verify-backup-code': 'backup',
};
const sendPath = '/two-factor/send-otp';

/** What Better Auth says when a code was wrong. */
export const wrongCode = ['INVALID_CODE', 'INVALID_BACKUP_CODE'];

/** Every way to sign in that needs nothing after it. */
export const stepOf = (path?: string): Step | undefined =>
  path === '/passkey/verify-authentication' ? 'passkey' : codePaths[path ?? ''];

/** Who gave the right password and still has to give a code. */
export async function findWaiting(db: Kysely<Database>, { context, ...request }: Context) {
  const { name } = context.createAuthCookie('two_factor');
  const id = await request.getSignedCookie(name, context.secret);
  const waiting = id && (await context.internalAdapter.findVerificationValue(id));
  if (!waiting || waiting.expiresAt < new Date()) {
    return;
  }
  return db
    .selectFrom('users')
    .select(['id', 'name', 'email'])
    .where('id', '=', waiting.value)
    .executeTakeFirst();
}

/**
 * Checks what Better Auth leaves open, before it looks at a code. Says whose code it is when a
 * request tries one.
 */
export async function checkCodeStep(db: Kysely<Database>, context: Context) {
  const { path, body } = context;
  if (!codePaths[path] && path !== sendPath) {
    return;
  }
  // Better Auth would also accept `trustDevice`, which skips the code the next time, and would let
  // someone who is signed in finish setting up an app without `security.ts`.
  if (Object.keys(body ?? {}).some((key) => key !== 'code') || (await getSessionFromCtx(context))) {
    throw new APIError('BAD_REQUEST', { message: 'Only a code can be sent here.' });
  }
  const user = await findWaiting(db, context);
  if (!user) {
    return;
  }
  if (path === sendPath || path === '/two-factor/verify-otp') {
    if (!mayUseEmail(await findSteps(db, user.id))) {
      throw new APIError('FORBIDDEN', {
        message: 'This account does not use codes by email.',
        code: 'no-email-codes',
      });
    }
  }
  if (path === sendPath) {
    if (await mayEmail(db, user.id, 'code')) {
      return;
    }
    throw new APIError('TOO_MANY_REQUESTS', {
      message: 'Too many codes were sent. Wait 15 minutes.',
      code: 'too-many-emails',
    });
  }
  return {
    ...user,
    isUsed:
      path === '/two-factor/verify-totp' && (await isUsedCode(db, user.id, String(body?.code))),
  };
}

/**
 * Better Auth offers codes by email to everyone with a second step, and does not know that a passkey
 * is one. This goes after its plugin and answers what this person can really use.
 */
export const answerWithSteps = (db: Kysely<Database>) =>
  ({
    id: 'answer-with-steps',
    hooks: {
      after: [
        {
          matcher: ({ path }) => path === '/sign-in/email',
          handler: createAuthMiddleware(async (context) => {
            const { returned } = context.context;
            if (isAPIError(returned) || !(returned as object | undefined)) {
              return;
            }
            if (!('twoFactorRedirect' in (returned as object))) {
              return;
            }
            const user = await db
              .selectFrom('users')
              .select('id')
              .where('email', '=', String(context.body.email).toLowerCase())
              .executeTakeFirstOrThrow();
            const steps = await findSteps(db, user.id);
            return context.json({
              secondStep: {
                app: steps.app,
                email: mayUseEmail(steps),
                passkey: steps.passkeys > 0,
              },
            });
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
