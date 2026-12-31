import { randomBytes } from 'node:crypto';

import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { isAPIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { Router, type Request, type Response } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import { emails, type SecurityEvent } from '@vocator/emails';
import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Entry } from './activity.ts';
import { countAttempt, forgetAttempts, secondsToWait } from './attempts.ts';
import { codeMinutes, type Auth } from './auth.ts';
import { mayEmail } from './email-limits.ts';
import { fail } from './errors.ts';
import { countFailure } from './failures.ts';
import type { Mail } from './mail.ts';
import {
  claimCode,
  findSteps,
  forgetSteps,
  isStrong,
  lockUser,
  makeBackupCodes,
  type Step,
} from './second-step.ts';
import type { Vault } from './secrets.ts';

const Id = z.object({ id: z.uuid() });
const Code = z.object({ code: z.string().max(20) });
const PasskeyName = z.object({ name: z.string().trim().min(1).max(100) });
const NewPasskey = PasskeyName.extend({ response: z.record(z.string(), z.unknown()) });

/** All that an administrator without a second step can do. */
const settingUp = [
  'GET /',
  'POST /app',
  'POST /app/confirm',
  'POST /passkeys/options',
  'POST /passkeys',
];

interface Options {
  db: Kysely<Database>;
  auth: Auth;
  allow: PluginContext['allow'];
  vault: Vault;
  mail: Mail;
}

/** The routes for how someone signs in themselves, at `/auth/api/security`. */
export function securityRouter({ db, auth, allow, vault, mail }: Options) {
  const router = Router();
  router.use(allow('signed-in'));
  router.use((request, response, next) => {
    if (response.locals.settingUp && !settingUp.includes(`${request.method} ${request.path}`)) {
      throw fail(403, 'Set up a second step first.', 'not-allowed');
    }
    next();
  });

  router.get('/', async (request, response) => {
    const { id } = request.user;
    const { admin, app, byEmail, passkeys: count } = await findSteps(db, id);
    const passkeys = await db
      .selectFrom('passkeys')
      .select(['id', 'name', 'createdAt'])
      .where('userId', '=', id)
      .orderBy('createdAt')
      .execute();
    const sessions = await db
      .selectFrom('userSessions')
      .select(['id', 'createdAt', 'ipAddress', 'userAgent', 'secondStep'])
      .where('userId', '=', id)
      .where('expiresAt', '>', new Date())
      .orderBy('createdAt', 'desc')
      .execute();
    response.json({
      app,
      byEmail,
      passkeys,
      backupCodes: app || byEmail || count ? await countBackupCodes(id) : null,
      mayUseEmail: !admin && !app && (await mail.canSend()),
      sessions: sessions
        .map((session) => ({ ...session, current: session.id === response.locals.sessionId }))
        .sort((one, other) => Number(other.current) - Number(one.current)),
    });
  });

  // Ending a session only makes an account safer, so this does not wait for a password.
  router.delete('/sessions', (request, response) => endSessions(request, response));
  router.delete('/sessions/:id', (request, response) =>
    endSessions(request, response, Id.parse(request.params).id),
  );

  async function endSessions(request: Request, response: Response, only?: string) {
    await db.transaction().execute(async (transaction) => {
      let ended = transaction
        .deleteFrom('userSessions')
        .where('userId', '=', request.user.id)
        .where('id', '!=', response.locals.sessionId)
        .returning('id');
      if (only) {
        ended = ended.where('id', '=', only);
      }
      const sessions = (await ended.execute()).length;
      if (sessions) {
        await record(transaction, by(request, 'login.ended', { sessions }));
      }
    });
    response.json({ ended: true });
  }

  router.use(auth.confirmChanges);

  // An app gets a new secret, which only counts once it gave a right code for it.
  router.post('/app', async (request, response) => {
    const secret = base32.encode(randomBytes(20), { padding: false });
    const newSecret = await vault.encrypt(`base32:${secret}`);
    await db
      .insertInto('secondSteps')
      .values({ userId: request.user.id, newSecret })
      .onConflict((conflict) => conflict.column('userId').doUpdateSet({ newSecret }))
      .execute();
    response.json({ secret, uri: codesOf(secret).url('Vocator', request.user.email) });
  });

  router.post('/app/confirm', async (request, response) => {
    const { code } = Code.parse(request.body);
    const { id } = request.user;
    const row = await db
      .selectFrom('secondSteps')
      .select('newSecret')
      .where('userId', '=', id)
      .executeTakeFirst();
    const newSecret = row?.newSecret;
    if (!newSecret) {
      throw startAgain();
    }
    await tryCode(request, async () => {
      const secret = (await vault.decrypt(newSecret)).replace(/^base32:/, '');
      return (await codesOf(secret).verify(code)) && claimCode(db, id, code);
    });
    const backupCodes = await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, id);
      const { numUpdatedRows } = await transaction
        .updateTable('secondSteps')
        .set({
          secret: newSecret,
          newSecret: null,
          verified: true,
          // The app takes the place of codes by email.
          byEmail: false,
        })
        .where('userId', '=', id)
        // Another tab can have asked for a new secret in the meantime.
        .where('newSecret', '=', newSecret)
        .executeTakeFirst();
      if (!numUpdatedRows) {
        throw startAgain();
      }
      await record(transaction, by(request, 'step.on', { step: 'app' }));
      return switchOn(transaction, response, id, 'app');
    });
    void tell(request, { kind: 'appOn' });
    response.json({ backupCodes });
  });

  router.post('/email', async (request, response) => {
    const { id, name, email } = request.user;
    await requireEmailAllowed(id);
    if (!(await mayEmail(db, id, 'code'))) {
      throw fail(429, 'Too many codes were sent. Wait 15 minutes.', 'too-many-emails');
    }
    const code = await auth.makeEmailCode(id);
    const message = await emails(request.headers['accept-language']).code({
      name,
      code,
      minutes: codeMinutes,
    });
    await mail.send({ to: email, always: true, ...message }).catch((error) => {
      console.error('Could not send a code.', error);
      throw fail(400, 'The email could not be sent.', 'not-sent');
    });
    response.json({ email });
  });

  router.post('/email/confirm', async (request, response) => {
    const { code } = Code.parse(request.body);
    const { id } = request.user;
    await requireEmailAllowed(id);
    await tryCode(request, () => auth.useEmailCode(id, code));
    const backupCodes = await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, id);
      await transaction
        .insertInto('secondSteps')
        .values({ userId: id, byEmail: true })
        .onConflict((conflict) => conflict.column('userId').doUpdateSet({ byEmail: true }))
        .execute();
      await record(transaction, by(request, 'step.on', { step: 'email' }));
      return switchOn(transaction, response, id, 'email');
    });
    void tell(request, { kind: 'emailOn' });
    response.json({ backupCodes });
  });

  async function requireEmailAllowed(userId: string) {
    const { admin, app } = await findSteps(db, userId);
    if (admin || app || !(await mail.canSend())) {
      throw fail(403, 'This account cannot use codes by email.', 'no-email-codes');
    }
  }

  router.delete('/app', async (request, response) => {
    await remove(request, async (transaction, id) => {
      const { numUpdatedRows } = await transaction
        .updateTable('secondSteps')
        .set({ secret: null, newSecret: null, verified: false })
        .where('userId', '=', id)
        .where('verified', '=', true)
        .executeTakeFirst();
      if (!numUpdatedRows) {
        throw noStep();
      }
      return by(request, 'step.off', { step: 'app' });
    });
    void tell(request, { kind: 'appOff' });
    response.json({ removed: true });
  });

  router.delete('/email', async (request, response) => {
    await remove(request, async (transaction, id) => {
      const { numUpdatedRows } = await transaction
        .updateTable('secondSteps')
        .set({ byEmail: false })
        .where('userId', '=', id)
        .where('byEmail', '=', true)
        .executeTakeFirst();
      if (!numUpdatedRows) {
        throw noStep();
      }
      return by(request, 'step.off', { step: 'email' });
    });
    void tell(request, { kind: 'emailOff' });
    response.json({ removed: true });
  });

  router.post('/passkeys/options', async (request, response) => {
    const { headers, response: options } = await auth.api.generatePasskeyRegistrationOptions({
      headers: fromNodeHeaders(request.headers),
      query: { name: request.user.email },
      returnHeaders: true,
    });
    response.append('Set-Cookie', headers.getSetCookie()).json(options);
  });

  router.post('/passkeys', async (request, response) => {
    const { name, response: answer } = NewPasskey.parse(request.body);
    const { id } = request.user;
    const passkey = await auth.api
      .verifyPasskeyRegistration({
        headers: fromNodeHeaders(request.headers),
        body: { name, response: answer },
      })
      .catch((error) => {
        if (!isAPIError(error)) {
          throw error;
        }
        throw fail(400, 'This passkey could not be added.', 'passkey-refused');
      });
    const backupCodes = await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, id);
      await record(transaction, by(request, 'passkey.added', { passkey: name }));
      return switchOn(transaction, response, id, 'passkey');
    });
    void tell(request, { kind: 'passkeyAdded', name });
    response.status(201).json({ id: passkey.id, backupCodes });
  });

  router.put('/passkeys/:id', async (request, response) => {
    const { id } = Id.parse(request.params);
    const { name } = PasskeyName.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const before = await transaction
        .selectFrom('passkeys')
        .select('name')
        .where('id', '=', id)
        .where('userId', '=', request.user.id)
        .forUpdate()
        .executeTakeFirst();
      if (!before) {
        throw noPasskey();
      }
      if (before.name === name) {
        return;
      }
      await transaction.updateTable('passkeys').set({ name }).where('id', '=', id).execute();
      await record(transaction, by(request, 'passkey.renamed', { passkey: [before.name, name] }));
    });
    response.json({ id });
  });

  router.delete('/passkeys/:id', async (request, response) => {
    const { id } = Id.parse(request.params);
    let name = '';
    await remove(request, async (transaction, userId) => {
      const removed = await transaction
        .deleteFrom('passkeys')
        .where('id', '=', id)
        .where('userId', '=', userId)
        .returning('name')
        .executeTakeFirst();
      if (!removed) {
        throw noPasskey();
      }
      name = removed.name ?? '';
      return by(request, 'passkey.removed', { passkey: name });
    });
    void tell(request, { kind: 'passkeyRemoved', name });
    response.json({ removed: true });
  });

  router.post('/backup-codes', async (request, response) => {
    const { id } = request.user;
    const codes = await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, id);
      const steps = await findSteps(transaction, id);
      if (!isStrong(steps) && !steps.byEmail) {
        throw noStep();
      }
      await record(transaction, by(request, 'step.codes'));
      return saveBackupCodes(transaction, id);
    });
    void tell(request, { kind: 'codesNew' });
    response.json({ backupCodes: codes });
  });

  /** Checks a code of someone who is signed in, with the same limits as a password. */
  async function tryCode({ user, ip }: Request, check: () => Promise<boolean>) {
    await countAttempt(db, user.email);
    if (await check()) {
      return forgetAttempts(db, user.email);
    }
    await countFailure(db, { email: user.email, signedIn: true, address: ip });
    const wait = await secondsToWait(db, user.email);
    throw fail(400, 'This code is not right.', 'INVALID_CODE', wait);
  }

  /**
   * After adding something: a password alone is no longer enough. Sessions from before that end, except
   * this one. The first time, someone gets backup codes.
   */
  async function switchOn(
    transaction: Kysely<Database>,
    response: Response,
    userId: string,
    step: Step,
  ) {
    const { sessionId } = response.locals;
    await transaction
      .updateTable('userSessions')
      .set({ secondStep: step })
      .where('id', '=', sessionId)
      .where((row) => row.or([row('secondStep', 'is', null), row('secondStep', '=', 'email')]))
      .execute();
    await transaction
      .deleteFrom('userSessions')
      .where('userId', '=', userId)
      .where('secondStep', 'is', null)
      .execute();
    const { twoFactorEnabled } = await transaction
      .selectFrom('users')
      .select('twoFactorEnabled')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    if (twoFactorEnabled) {
      return;
    }
    await transaction
      .updateTable('users')
      .set({ twoFactorEnabled: true })
      .where('id', '=', userId)
      .execute();
    return saveBackupCodes(transaction, userId);
  }

  /** Takes something away, but never the last app or passkey of an administrator. */
  async function remove(
    request: Request,
    work: (transaction: Kysely<Database>, userId: string) => Promise<Entry>,
  ) {
    const { id } = request.user;
    await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, id);
      const entry = await work(transaction, id);
      const steps = await findSteps(transaction, id);
      if (steps.admin && !isStrong(steps)) {
        throw fail(409, 'Administrators need an app or a passkey.', 'last-step');
      }
      await record(transaction, entry);
      if (!isStrong(steps) && !steps.byEmail) {
        await forgetSteps(transaction, id);
      }
    });
  }

  async function saveBackupCodes(transaction: Kysely<Database>, userId: string) {
    const codes = makeBackupCodes();
    const backupCodes = await vault.encrypt(JSON.stringify(codes));
    await transaction
      .insertInto('secondSteps')
      .values({ userId, backupCodes })
      .onConflict((conflict) => conflict.column('userId').doUpdateSet({ backupCodes }))
      .execute();
    return codes;
  }

  /** How many are left. None when their secret is gone from SECRET, because then nobody can read them. */
  async function countBackupCodes(userId: string) {
    const row = await db
      .selectFrom('secondSteps')
      .select('backupCodes')
      .where('userId', '=', userId)
      .executeTakeFirst();
    if (!row?.backupCodes) {
      return 0;
    }
    const codes = await vault.decrypt(row.backupCodes).catch(() => '[]');
    return (JSON.parse(codes) as string[]).length;
  }

  const by = (
    { user, ip }: Request,
    kind: Entry['kind'],
    details?: Record<string, unknown>,
  ): Entry => ({ kind, userId: user.id, address: ip, details });

  const tell = ({ user, headers, ip }: Request, event: SecurityEvent) =>
    auth.notify({ to: user, language: headers['accept-language'], address: ip }, event);

  return router;
}

const codesOf = (secret: string) => createOTP(base32.decode(secret));

const startAgain = () => fail(409, 'Start again.', 'start-again');
const noStep = () => fail(409, 'There is no such second step.', 'no-step');
const noPasskey = () => fail(404, 'This passkey does not exist.', 'no-passkey');
