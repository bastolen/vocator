import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes, randomInt } from 'node:crypto';

import { passkey } from '@better-auth/passkey';
import { betterAuth, getCurrentAdapter, type BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { twoFactor } from 'better-auth/plugins';
import type { Request as Visit, RequestHandler, Response } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import { emails } from '@vocator/emails';
import type { Database, User } from '@vocator/plugin-kit/server';

import { changes, record, toRow, type Entry } from './activity.ts';
import { countAttempt, forgetAttempts, secondsToWait, skipWait } from './attempts.ts';
import {
  answerWithSteps,
  checkCodeStep,
  codePaths,
  findWaiting,
  stepOf,
  wrongCode,
} from './code-step.ts';
import { mayEmail } from './email-limits.ts';
import { emailTaken, fail, isTaken } from './errors.ts';
import { countFailure } from './failures.ts';
import type { Mail } from './mail.ts';
import { oauthParts } from './oauth.ts';
import { hashPassword, createVerifyPassword } from './passwords.ts';
import { createUser, notAllowed } from './permissions.ts';
import { claimCode, findSteps, isStrong, type Step } from './second-step.ts';
import { createVault, readSecrets } from './secrets.ts';
import { createNotify } from './security-emails.ts';
import { sure } from './sure.ts';
import { addressHeader } from './visitor.ts';

const hour = 60 * 60;
const day = 24 * hour;
/** How long someone has for the second step after their password, and how long an emailed code works. */
export const codeMinutes = 10;

export const Name = z.string().trim().min(1).max(200);
export const Email = z.string().trim().toLowerCase().pipe(z.email());
/** The same lengths as in `NewPasswordField` of the UI kit. */
export const Password = z.string().min(12).max(128);
const Account = z.object({ name: Name, email: Email });
const FirstUser = Account.extend({ password: Password });
/** Without an address it stays the same. */
const ChangedAccount = Account.partial({ email: true });
const Link = z.object({ token: z.string().max(200) });
const UsedLink = Link.extend({ password: z.string(), name: Name.optional() });

export type Auth = ReturnType<typeof createAuth>;

interface Options {
  db: Kysely<Database>;
  /** The address people open Vocator at. */
  publicUrl: string;
  /** SECRET, see `readSecrets`. Signs the cookies, and hides the secrets of apps in the database. */
  secret: string;
  /** Without it nobody gets an email. */
  mail?: Mail;
  /** What the names of the cookies start with. */
  cookiePrefix?: string;
}

interface Visitor {
  user: User | null;
  /** An administrator who first has to set up a second step. `user` is empty then. */
  settingUp?: User;
  mode?: string | null;
  showDot?: boolean;
  sessionId?: string;
}

/** Everything about logging in. Better Auth does the passwords, sessions and cookies. */
export function createAuth({ db, publicUrl, secret, mail, cookiePrefix = 'vocator' }: Options) {
  const secrets = readSecrets(secret);
  const vault = createVault(secret);
  const notify = createNotify({ publicUrl, mail });
  const passwordUrl = (token: string) => `${publicUrl}/auth/choose-password#${token}`;

  /** The entry for the activity log that belongs to the password being saved, and the reader's language. */
  const newPassword = new AsyncLocalStorage<{ entry: Entry; language?: string }>();

  /** Better Auth saves a password in a transaction of its own, so the entry goes along with it. */
  async function recordPassword(_change: unknown, context: AuthContext | null) {
    const entry = newPassword.getStore()?.entry;
    if (!entry || !context) {
      return;
    }
    const adapter = await getCurrentAdapter(context.context.adapter);
    await adapter.create({ model: 'activity', data: await toRow(db, entry) });
  }

  /** Tells someone that their password changed. A first password is made and not updated. */
  async function tellAboutPassword() {
    const { entry, language } = newPassword.getStore() ?? {};
    const userId = entry?.userId ?? entry?.subject?.id;
    if (!userId) {
      return;
    }
    const to = await db
      .selectFrom('users')
      .select(['name', 'email'])
      .where('id', '=', userId)
      .executeTakeFirst();
    if (to) {
      void notify({ to, language, address: sure(entry).address }, { kind: 'passwordChanged' });
    }
  }

  const auth = betterAuth({
    baseURL: publicUrl,
    basePath: '/auth/api/auth',
    // The first one signs the cookies, so with a new one everyone signs in again.
    secrets,
    database: { db, type: 'postgres', transaction: true },
    user: {
      modelName: 'users',
      // `input: false` keeps people from choosing their own role.
      additionalFields: { roleId: { type: 'string', required: true, input: false } },
    },
    // Ends after a week without a visit, and see `findUser` for the longest it can last.
    session: {
      modelName: 'userSessions',
      expiresIn: 7 * day,
      // Adding a passkey needs a recent password instead, see `confirmChanges`.
      freshAge: 0,
      additionalFields: { secondStep: { type: 'string', required: false, input: false } },
    },
    account: { modelName: 'userLogins' },
    verification: { modelName: 'userLinks', storeIdentifier: 'hashed' },
    plugins: [
      activityTable,
      twoFactor({
        twoFactorTable: 'secondSteps',
        twoFactorCookieMaxAge: codeMinutes * 60,
        backupCodeOptions: { storeBackupCodes: 'encrypted' },
        otpOptions: {
          storeOTP: 'hashed',
          period: codeMinutes,
          sendOTP:
            mail &&
            (async ({ user, otp }, context) => {
              const make = emails(context?.headers?.get('accept-language'));
              await mail.send({
                ...{ to: user.email, always: true },
                ...(await make.code({ name: user.name, code: otp, minutes: codeMinutes })),
              });
            }),
        },
      }),
      answerWithSteps(db),
      ...oauthParts(db, publicUrl),
      passkey({
        rpID: new URL(publicUrl).hostname,
        rpName: 'Vocator',
        origin: new URL(publicUrl).origin,
        // With a fingerprint, face or PIN, a passkey is both steps at once: something that someone
        // has, and something that they are or know.
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        schema: {
          passkey: { modelName: 'passkeys', fields: { credentialID: 'credentialId' } },
        },
      }),
    ],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      resetPasswordTokenExpiresIn: hour,
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: createVerifyPassword(db) },
      async onPasswordReset({ user }) {
        await deleteLinks(user.id);
        const known = await db
          .selectFrom('users')
          .select('twoFactorEnabled')
          .where('id', '=', user.id)
          .executeTakeFirst();
        await (known?.twoFactorEnabled ? skipWait : forgetAttempts)(db, user.email);
      },
      sendResetPassword:
        mail &&
        (async ({ user, token }, request) => {
          // Not waiting for this, because that would give away which users exist. So the answer is also
          // the same after the last email of this hour.
          sendPasswordLink().catch((error) =>
            console.error('Could not send a password email.', error),
          );

          async function sendPasswordLink() {
            if (!(await sure(mail).canSend())) {
              return;
            }
            if (!(await mayEmail(db, user.id, 'password'))) {
              return;
            }
            await record(db, {
              kind: 'password.asked',
              subject: user,
              address: addressOf(request),
            });
            const make = emails(request?.headers.get('accept-language'));
            const link = passwordUrl(token);
            const email = await make.newPassword({ name: user.name, link, hours: 1 });
            await sure(mail).send({ to: user.email, always: true, ...email });
          }
        }),
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        const email = await findGuessedAccount(context);
        if (email) {
          await countAttempt(db, email).catch(toApiError);
        }
        const tried = await checkCodeStep(db, context);
        if (!tried) {
          return;
        }
        await countAttempt(db, tried.email).catch(toApiError);
        if (!tried.isUsed) {
          return;
        }
        await countWrongCode(tried, context);
        throw new APIError('UNAUTHORIZED', { message: 'Invalid code', code: 'INVALID_CODE' });
      }),
      after: createAuthMiddleware(async (context) => {
        const { returned, newSession } = context.context;
        const address = addressOf(context);
        const step = stepOf(context.path);
        if (step) {
          return afterStep(step, context, returned);
        }
        const email = await findGuessedAccount(context);
        if (!email) {
          return;
        }
        const signedIn = context.path !== '/sign-in/email';
        if (!isAPIError(returned)) {
          if (!signedIn && newSession) {
            // The right password is only half of it. Whoever has it may still be guessing the code.
            if (newSession.user.twoFactorEnabled) {
              return;
            }
            await record(db, { kind: 'login.in', userId: newSession.user.id, address });
          }
          return forgetAttempts(db, email);
        }
        // Not waiting for this, because it takes longer for an account that exists.
        if (wrongPassword.includes(returned.body?.code ?? '')) {
          countFailure(db, { email, signedIn, address }).catch((error) =>
            console.error('Could not count a wrong password.', error),
          );
        }
        // Says after a wrong password how long the next try has to wait.
        const wait = returned.status !== 'TOO_MANY_REQUESTS' && (await secondsToWait(db, email));
        if (wait) {
          throw new APIError(returned.status, { ...returned.body, wait });
        }
      }),
    },
    databaseHooks: {
      account: {
        create: { before: recordPassword },
        update: { before: recordPassword, after: tellAboutPassword },
      },
      session: {
        delete: {
          async after({ userId }, context) {
            if (context?.path !== '/sign-out') {
              return;
            }
            await record(db, { kind: 'login.out', userId, address: addressOf(context) });
          },
        },
        create: {
          async before(session, context) {
            const { userId } = session;
            const user = await db
              .selectFrom('users')
              .select('active')
              .where('id', '=', userId)
              .executeTakeFirst();
            if (!user?.active) {
              throw new APIError('FORBIDDEN', {
                message: 'Your account is switched off. Ask an administrator.',
                code: 'switched-off',
              });
            }
            const step = stepOf(context?.path);
            // `checkCodeStep` looked too, but the same code can come in twice at the same moment.
            if (step === 'app' && !(await claimCode(db, userId, String(context?.body.code)))) {
              throw new APIError('UNAUTHORIZED', { message: 'Invalid code', code: 'INVALID_CODE' });
            }
            // Changing a password makes a new session for someone who is signed in already.
            const before = context?.path === '/change-password' && context.context.session;
            const secondStep = step ?? (before ? before.session.secondStep : null);
            // Better Auth itself only keeps the first half of an IPv6 address.
            const ipAddress = addressOf(context ?? undefined) ?? '';
            return { data: { ...session, secondStep, ipAddress } };
          },
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'rateLimits',
      customRules: {
        '/sign-in/email': { window: 5 * 60, max: 20 },
        '/two-factor/*': { window: 5 * 60, max: 20 },
      },
    },
    advanced: {
      cookiePrefix,
      database: { generateId: 'uuid' },
      ipAddress: { ipAddressHeaders: [addressHeader] },
    },
    logger: { level: 'error' },
    telemetry: { enabled: false },
  });
  const handle = toNodeHandler(auth);

  /** After a code or a passkey: someone is signed in, or it was wrong. */
  async function afterStep(step: Step, context: AuthContext, returned: unknown) {
    const { newSession } = context.context;
    const address = addressOf(context);
    if (!isAPIError(returned) && newSession) {
      const { id: userId, name, email } = newSession.user;
      if (step === 'passkey') {
        // What a hook returns becomes the answer, so nothing is returned here.
        await record(db, { kind: 'login.passkey', userId, address });
        return;
      }
      await record(db, { kind: 'login.in', userId, address, details: { step } });
      await forgetAttempts(db, email);
      if (step !== 'backup') {
        return;
      }
      const language = context.headers?.get('accept-language');
      void notify({ to: { name, email }, language, address }, { kind: 'codeUsed' });
      return;
    }
    if (!isAPIError(returned) || !codePaths[context.path ?? '']) {
      return;
    }
    if (!wrongCode.includes(returned.body?.code ?? '')) {
      return;
    }
    const user = await findWaiting(db, context);
    if (!user) {
      return;
    }
    await countWrongCode(user, context);
    const wait = await secondsToWait(db, user.email);
    if (wait) {
      throw new APIError(returned.status, { ...returned.body, wait });
    }
  }

  async function countWrongCode(user: { name: string; email: string }, context: AuthContext) {
    const address = addressOf(context);
    const isNew = await countFailure(db, { email: user.email, signedIn: false, address });
    // Whoever gets this far knows the password.
    if (isNew) {
      const language = context.headers?.get('accept-language');
      void notify({ to: user, language, address }, { kind: 'wrongCodes' });
    }
  }

  async function deleteLinks(userId: string) {
    await db.deleteFrom('userLinks').where('value', '=', userId).execute();
  }

  /** Lets Better Auth answer a request. */
  const handler: RequestHandler = (request, response) => handle(request, response);

  /** For someone who changes their own password. */
  const changePassword: RequestHandler = (request, response, next) =>
    newPassword.run(
      {
        entry: { kind: 'password.changed', userId: request.user.id, address: request.ip },
        language: request.headers['accept-language'],
      },
      () => handler(request, response, next),
    );

  /** The parts of Better Auth for OAuth. Each gives the address where the browser goes next. */
  const oauth = {
    /** Only after `requireLogin`, because Better Auth does not know about everything that it checks. */
    authorize: (query: Record<string, string>, request: Visit) =>
      nextPlace(
        auth.api.oauth2Authorize({
          ...{ method: 'GET', query: query as never, body: {} },
          headers: asData(request),
        }),
      ),
    answer: (query: string, accept: boolean, request: Visit) =>
      nextPlace(
        auth.api.oauth2Consent({
          body: { accept, oauth_query: query },
          headers: asData(request),
        }),
      ),
    /** For apps, without a user. */
    send: (
      what: 'token' | 'revoke',
      sent: Record<string, string | undefined>,
      headers: Record<string, string>,
    ) =>
      auth.handler(
        new Request(`${publicUrl}/auth/api/auth/oauth2/${what}`, {
          method: 'POST',
          headers,
          body: new URLSearchParams(
            Object.entries(sent).filter((pair): pair is [string, string] => Boolean(pair[1])),
          ),
        }),
      ),
  };

  const asData = ({ headers: { cookie = '' } }: Visit) =>
    new Headers({ cookie, accept: 'application/json' });

  async function nextPlace(answer: Promise<unknown>) {
    const { url } = z.object({ url: z.string() }).parse(await answer.catch(explain));
    return url;
  }

  /** Puts the logged-in user on `request.user`, and refuses everyone else. */
  const requireLogin: RequestHandler = async (request, response, next) => {
    const { user, sessionId } = await findUser(request, response);
    if (!user) {
      throw fail(401, 'Log in first.', 'log-in');
    }
    request.user = user;
    response.locals.sessionId = sessionId;
    next();
  };

  /** As `requireLogin`, but also for an administrator who still has to set up a second step. */
  const requirePerson: RequestHandler = async (request, response, next) => {
    const { user, settingUp, sessionId } = await findUser(request, response);
    if (!user && !settingUp) {
      throw fail(401, 'Log in first.', 'log-in');
    }
    request.user = sure(user ?? settingUp);
    Object.assign(response.locals, { sessionId, settingUp: Boolean(settingUp) });
    next();
  };

  /** Refuses changes when someone gave their password more than 15 minutes ago. */
  const confirmChanges: RequestHandler = async (request, response, next) => {
    if (request.method !== 'GET') {
      await requireRecentPassword(response);
    }
    next();
  };

  async function requireRecentPassword(response: Response) {
    const confirmed = await db
      .selectFrom('userSessions')
      .select('id')
      .where('id', '=', response.locals.sessionId)
      .where('confirmedAt', '>', new Date(Date.now() - 15 * 60 * 1000))
      .executeTakeFirst();
    if (!confirmed) {
      throw fail(403, 'Confirm your password first.', 'confirm-password');
    }
  }

  /** Answers a request with a password in it, so the next changes are allowed. */
  const confirmPassword: RequestHandler = async (request, response) => {
    const { password } = z.object({ password: z.string().max(128) }).parse(request.body);
    await auth.api
      .verifyPassword({ body: { password }, headers: fromNodeHeaders(request.headers) })
      .catch(explain);
    await db
      .updateTable('userSessions')
      .set({ confirmedAt: new Date() })
      .where('id', '=', response.locals.sessionId)
      .execute();
    response.json({ confirmed: true });
  };

  /**
   * Who is logged in. Someone whose session misses the second step is not. An administrator without
   * one is `settingUp`, and can only do that. A visit makes the login last longer, so the answer can get
   * a new cookie.
   */
  async function findUser(request: Visit, response: Response): Promise<Visitor> {
    const { response: session, headers } = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
      returnHeaders: true,
    });
    const cookies = headers.getSetCookie();
    if (cookies.length) {
      response.append('Set-Cookie', cookies);
    }
    // Everyone logs in again after 30 days, so a stolen cookie does not work forever.
    if (session && session.session.createdAt.getTime() < Date.now() - 30 * day * 1000) {
      await db.deleteFrom('userSessions').where('id', '=', session.session.id).execute();
      return { user: null };
    }
    const row =
      session &&
      (await db
        .selectFrom('users')
        .innerJoin('roles', 'roles.id', 'users.roleId')
        .select(['users.id', 'users.name', 'users.email', 'users.roleId'])
        .select(['users.lastSeenAt', 'users.mode', 'users.showDot', 'users.twoFactorEnabled'])
        .select(['roles.name as role', 'roles.admin', 'roles.permissions'])
        .where('users.id', '=', session.user.id)
        .where('users.active', '=', true)
        .executeTakeFirst());
    if (!row) {
      return { user: null };
    }
    const { lastSeenAt, mode, showDot, twoFactorEnabled, ...user } = row;
    const step = sure(session).session.secondStep;
    const about = { mode, showDot, sessionId: sure(session).session.id };
    if (row.admin ? !step || step === 'email' : twoFactorEnabled && !step) {
      const missing = row.admin && (step || !twoFactorEnabled);
      if (!missing || isStrong(await findSteps(db, row.id))) {
        return { user: null };
      }
      return { user: null, settingUp: createUser(user), ...about };
    }
    if (!lastSeenAt || lastSeenAt.getTime() < Date.now() - 60 * 1000) {
      await db
        .updateTable('users')
        .set({ lastSeenAt: new Date() })
        .where('id', '=', user.id)
        .execute();
    }
    return { user: createUser(user), ...about };
  }

  /**
   * Makes a link to choose a password with, for 48 hours. Earlier links keep working until one is
   * used, so copying a link does not break the one in the email.
   */
  async function createPasswordLink(userId: string) {
    const token = randomBytes(24).toString('base64url');
    const { internalAdapter } = await auth.$context;
    await internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`,
      value: userId,
      expiresAt: new Date(Date.now() + 48 * hour * 1000),
    });
    return passwordUrl(token);
  }

  /** Changes someone's password from the command line, and logs them out everywhere. */
  async function setPassword(subject: { id: string; name: string }, password: string) {
    const token = new URL(await createPasswordLink(subject.id)).hash.slice(1);
    await newPassword.run({ entry: { kind: 'password.changed', subject } }, () =>
      auth.api.resetPassword({ body: { token, newPassword: password } }),
    );
  }

  /** A code to prove that someone gets email, before the codes to sign in go there. */
  async function makeEmailCode(userId: string) {
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const { internalAdapter } = await auth.$context;
    await internalAdapter.createVerificationValue({
      identifier: `email-code:${userId}`,
      value: await vault.encrypt(code),
      expiresAt: new Date(Date.now() + codeMinutes * 60 * 1000),
    });
    return code;
  }

  /** Whether a code is the last one that was sent. It works once. */
  async function useEmailCode(userId: string, code: string) {
    const { internalAdapter } = await auth.$context;
    const identifier = `email-code:${userId}`;
    const sent = await internalAdapter.findVerificationValue(identifier);
    if (!sent || (await vault.decrypt(sent.value)) !== code) {
      return false;
    }
    return Boolean(await internalAdapter.consumeVerificationValue(identifier));
  }

  /** Whose link this is, so the screen can greet them. */
  async function findLink(token: string) {
    const { internalAdapter } = await auth.$context;
    const link = await internalAdapter.findVerificationValue(`reset-password:${token}`);
    const user =
      link &&
      link.expiresAt > new Date() &&
      (await db
        .selectFrom('users')
        .leftJoin('users as inviter', 'inviter.id', 'users.invitedBy')
        .select(['users.id', 'users.name', 'users.email', 'inviter.name as invitedBy'])
        .select(hasNoPassword.as('invited'))
        .where('users.id', '=', link.value)
        .where('users.active', '=', true)
        .executeTakeFirst());
    if (!user) {
      throw fail(400, 'This link no longer works.', 'INVALID_TOKEN');
    }
    return user;
  }

  const showLink: RequestHandler = async (request, response) => {
    const { id, ...person } = await findLink(Link.parse(request.body).token);
    response.json(person);
  };

  /** Saves the password someone chose with their link, and logs them in with it. */
  const usePasswordLink: RequestHandler = async (request, response) => {
    const { token, password, name } = UsedLink.parse(request.body);
    const { id, name: before, email, invited } = await findLink(token);
    const about = { userId: id, address: request.ip };
    await newPassword
      .run(
        {
          entry: { kind: invited ? 'user.joined' : 'password.reset', ...about },
          language: request.headers['accept-language'],
        },
        () => auth.api.resetPassword({ body: { token, newPassword: password } }),
      )
      .catch(explain);
    if (invited && name && name !== before) {
      await db.transaction().execute(async (transaction) => {
        await transaction.updateTable('users').set({ name }).where('id', '=', id).execute();
        const details = changes({ name: before }, { name });
        await record(transaction, { kind: 'user.changed', ...about, details });
      });
    }
    const { headers, response: answer } = await auth.api
      .signInEmail({
        body: { email, password },
        headers: fromNodeHeaders(request.headers),
        returnHeaders: true,
      })
      .catch(explain);
    // Someone with a second step is not logged in yet, and gets the question for it first.
    const secondStep = 'secondStep' in answer ? answer.secondStep : undefined;
    response.append('Set-Cookie', headers.getSetCookie()).json({ id, secondStep });
  };

  /** Whether Vocator has users. Without any, the first visitor can make themselves one. */
  const hasUsers = async (from: Kysely<Database> = db) =>
    Boolean(await from.selectFrom('users').select('id').limit(1).executeTakeFirst());

  /** Makes the first user, who is an administrator, and signs them in. It works only once. */
  const setUp: RequestHandler = async (request, response) => {
    const alreadySetUp = () =>
      fail(409, 'This Vocator has just been set up. If that was you, sign in.', 'already-set-up');
    if (await hasUsers()) {
      throw alreadySetUp();
    }
    const { name, email, password } = FirstUser.parse(request.body);
    const hash = await hashPassword(password);
    await db.transaction().execute(async (transaction) => {
      // When two people send the form at the same moment, the second one waits here for the first.
      await sql`lock table users in share row exclusive mode`.execute(transaction);
      if (await hasUsers(transaction)) {
        throw alreadySetUp();
      }
      const { id } = await transaction
        .insertInto('users')
        .columns(['name', 'email', 'roleId'])
        .expression((query) =>
          query
            .selectFrom('roles')
            .select([sql.val(name).as('name'), sql.val(email).as('email'), 'id'])
            .where('admin', '=', true),
        )
        .returning('id')
        .executeTakeFirstOrThrow();
      await transaction
        .insertInto('userLogins')
        .values({ userId: id, accountId: id, providerId: 'credential', password: hash })
        .execute();
      await record(transaction, { kind: 'user.first', userId: id, address: request.ip });
    });
    const { headers } = await auth.api
      .signInEmail({
        body: { email, password },
        headers: fromNodeHeaders(request.headers),
        returnHeaders: true,
      })
      .catch(explain);
    response.status(201).append('Set-Cookie', headers.getSetCookie()).json({ email });
  };

  /**
   * Lets people change their own name, and their email address when they may edit users. Others ask for
   * a new address, see `email-requests.ts`.
   */
  const changeAccount: RequestHandler = async (request, response) => {
    const { name, email = request.user.email } = ChangedAccount.parse(request.body);
    if (email !== request.user.email && !request.user.may('users.edit')) {
      throw notAllowed();
    }
    // The address is what someone logs in with, so a borrowed computer is not enough to change it.
    if (email !== request.user.email) {
      await requireRecentPassword(response);
      await deleteLinks(request.user.id);
    }
    const { id, name: oldName, email: oldEmail } = request.user;
    await db.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('users')
        // Only a new address, because someone can approve a request for one at this moment.
        .set(email === oldEmail ? { name } : { name, email })
        .where('id', '=', id)
        .execute()
        .catch((error) => {
          throw isTaken(error) ? emailTaken() : error;
        });
      const details = changes({ name: oldName, email: oldEmail }, { name, email });
      if (!Object.keys(details).length) {
        return;
      }
      await record(transaction, { kind: 'user.changed', userId: id, details, address: request.ip });
    });
    if (email !== oldEmail) {
      tellAboutEmail(request.headers['accept-language'], name, name, oldEmail, email);
    }
    response.json({ name, email });
  };

  /**
   * Goes to both addresses, so also to someone whose address was taken away. It says who did it, and
   * not from which IP address, because that can be someone else's.
   */
  function tellAboutEmail(
    language: string | undefined,
    by: string,
    name: string,
    before: string,
    after: string,
  ) {
    for (const email of [before, after]) {
      void notify({ to: { name, email }, language }, { kind: 'emailChanged', by, before, after });
    }
  }

  /** Remembers light or dark for every device of this person. */
  const changeMode: RequestHandler = async (request, response) => {
    const { mode } = z.object({ mode: z.enum(['device', 'light', 'dark']) }).parse(request.body);
    await db.updateTable('users').set({ mode }).where('id', '=', request.user.id).execute();
    response.json({ mode });
  };

  /** Remembers whether this person wants to see Dot. */
  const changeShowDot: RequestHandler = async (request, response) => {
    const { showDot } = z.object({ showDot: z.boolean() }).parse(request.body);
    await db.updateTable('users').set({ showDot }).where('id', '=', request.user.id).execute();
    response.json({ showDot });
  };

  return {
    handler,
    oauth,
    changePassword,
    requireLogin,
    requirePerson,
    confirmChanges,
    confirmPassword,
    findUser,
    createPasswordLink,
    makeEmailCode,
    useEmailCode,
    setPassword,
    deleteLinks,
    hasUsers,
    setUp,
    showLink,
    usePasswordLink,
    changeAccount,
    changeMode,
    changeShowDot,
    tellAboutEmail,
    notify,
    api: auth.api,
  };
}

/** Someone who was invited has no password until they use their link. */
export const hasNoPassword = sql<boolean>`
  not exists (select from user_logins where user_logins.user_id = users.id)`;

type AuthContext = Parameters<typeof getSessionFromCtx>[0];

/** Tells Better Auth about the table, so an entry can go in its own transactions. */
const activityTable = {
  id: 'activity',
  schema: {
    activity: {
      disableMigration: true,
      fields: {
        kind: { type: 'string' },
        userId: { type: 'string', required: false },
        userName: { type: 'string', required: false },
        subjectId: { type: 'string', required: false },
        subjectName: { type: 'string', required: false },
        details: { type: 'json' },
        address: { type: 'string', required: false },
      },
    },
  },
} satisfies BetterAuthPlugin;

/** What Better Auth says when the password was wrong, or right for an account that is off. */
const wrongPassword = ['INVALID_EMAIL_OR_PASSWORD', 'INVALID_PASSWORD', 'switched-off'];

/** The visitor's address, as `addresses.ts` found it. */
const addressOf = (from?: { headers?: Headers }) => from?.headers?.get(addressHeader) ?? undefined;

/** Turns an error of Better Auth into one of Vocator. */
function explain(error: unknown): never {
  if (!isAPIError(error)) {
    throw error;
  }
  throw fail(
    error.statusCode,
    error.message,
    error.body?.code,
    error.body?.wait as number | undefined,
  );
}

/** The email address of the account whose password a request tries, if it tries one. */
async function findGuessedAccount(context: AuthContext) {
  if (context.path === '/sign-in/email') {
    return z.email().safeParse(context.body?.email).data?.toLowerCase();
  }
  if (context.path === '/change-password' || context.path === '/verify-password') {
    return (await getSessionFromCtx(context))?.user.email;
  }
}

function toApiError(error: Error & { status?: number; code?: string; wait?: number }): never {
  throw error.status === 429
    ? new APIError('TOO_MANY_REQUESTS', {
        message: error.message,
        code: error.code,
        wait: error.wait,
      })
    : error;
}
