import { Router, type Request } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import { emails } from '@vocator/emails';
import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { Email, hasNoPassword, type Auth } from './auth.ts';
import { mayEmail } from './email-limits.ts';
import { emailTaken, fail, isTaken } from './errors.ts';
import type { Mail } from './mail.ts';
import { covers } from './permissions.ts';
import { lockUser } from './second-step.ts';
import { findRole } from './users.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Only the open ones. The database deletes one when the address changes or the user is off. */
    emailChangeRequests: {
      id: Generated<string>;
      userId: string;
      email: string;
      requestedAt: Generated<Date>;
    };
  }
}

const Id = z.object({ id: z.uuid() });
const NewRequest = z.object({ email: Email });

interface Options {
  db: Kysely<Database>;
  auth: Auth;
  allow: PluginContext['allow'];
  mail: Mail;
  publicUrl: string;
}

/**
 * The routes for someone who may not change their own address, at `/auth/api/account/email-request`.
 * They ask for it, and someone who may change it decides.
 */
export function ownEmailRequestRouter({ db, auth, allow, mail, publicUrl }: Options) {
  const router = Router();

  router.get('/', allow('signed-in'), async ({ user }, response) => {
    const request = await db
      .selectFrom('emailChangeRequests')
      .select(['id', 'email', 'requestedAt'])
      .where('userId', '=', user.id)
      .executeTakeFirst();
    response.json({ request: request ?? null });
  });

  router.post('/', allow('signed-in'), auth.confirmChanges, async (request, response) => {
    const { email } = NewRequest.parse(request.body);
    const { id: userId } = request.user;
    const made = await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, userId);
      const user = await transaction
        .selectFrom('users')
        .select(['name', 'email', 'active'])
        .where('id', '=', userId)
        .executeTakeFirst();
      if (!user?.active) {
        throw fail(401, 'Log in first.', 'log-in');
      }
      if (email === user.email) {
        throw fail(400, 'This is already your address.', 'same-email');
      }
      const open = await transaction
        .selectFrom('emailChangeRequests')
        .select('id')
        .where('userId', '=', userId)
        .executeTakeFirst();
      if (open) {
        throw fail(409, 'You already have an open request.', 'request-open');
      }
      if (!(await mayEmail(transaction, userId, 'request'))) {
        throw fail(429, 'You made too many requests. Try again tomorrow.', 'too-many-requests');
      }
      // Whether someone else has the address is only for who decides. Otherwise anyone could find out
      // here who uses Vocator.
      const { id } = await transaction
        .insertInto('emailChangeRequests')
        .values({ userId, email })
        .returning('id')
        .executeTakeFirstOrThrow();
      const details = { email: [user.email, email] };
      await record(transaction, { kind: 'request.made', userId, details, address: request.ip });
      return { id, name: user.name, before: user.email, after: email };
    });
    // Not waiting for this. Without an email, the request is still on the page Users.
    tellAdministrators(made, request.headers['accept-language']).catch((error) =>
      console.error('Could not send an email about a request.', error),
    );
    response.status(201).json({ id: made.id });
  });

  router.delete('/', allow('signed-in'), async (request, response) => {
    const { id: userId } = request.user;
    await db.transaction().execute(async (transaction) => {
      await lockUser(transaction, userId);
      const withdrawn = await transaction
        .deleteFrom('emailChangeRequests')
        .where('userId', '=', userId)
        .returning('email')
        .executeTakeFirst();
      if (!withdrawn) {
        return;
      }
      const details = { email: withdrawn.email };
      await record(transaction, {
        kind: 'request.withdrawn',
        userId,
        details,
        address: request.ip,
      });
    });
    response.json({ withdrawn: true });
  });

  async function tellAdministrators(
    { id, ...change }: { id: string; name: string; before: string; after: string },
    language?: string,
  ) {
    if (!(await mail.canSend())) {
      return;
    }
    // Not to someone who did not accept their invitation, because that address can be wrong.
    const administrators = await db
      .selectFrom('users')
      .innerJoin('roles', 'roles.id', 'users.roleId')
      .select(['users.name', 'users.email'])
      .where('roles.admin', '=', true)
      .where('users.active', '=', true)
      .where((row) => row.not(hasNoPassword))
      .execute();
    const link = `${publicUrl}/auth/settings/users?request=${id}`;
    for (const { name, email } of administrators) {
      try {
        const message = await emails(language).emailRequest({ to: name, ...change, link });
        await mail.send({ to: email, ...message });
      } catch (error) {
        console.error('Could not send an email about a request.', error);
      }
    }
  }

  return router;
}

/**
 * The routes to decide about requests, at `/auth/api/users/email-requests`. Whoever may change the
 * address of someone themselves can also approve or decline their request.
 */
export function emailRequestsRouter({ db, auth, allow }: Omit<Options, 'mail' | 'publicUrl'>) {
  const router = Router();

  router.get('/', allow('users.edit'), async ({ user: me }, response) => {
    const requests = await db
      .selectFrom('emailChangeRequests as request')
      .innerJoin('users', 'users.id', 'request.userId')
      .innerJoin('roles', 'roles.id', 'users.roleId')
      .select(['request.id', 'request.requestedAt', 'users.name'])
      .select(['users.email as before', 'request.email as after'])
      .select(['users.roleId', 'roles.admin', 'roles.permissions'])
      .select(
        sql<boolean>`exists (select from users as other where other.email = request.email)`.as(
          'taken',
        ),
      )
      .orderBy('request.requestedAt')
      .execute();
    response.json(
      requests
        .filter(({ roleId, admin, permissions }) => covers(me, { id: roleId, admin, permissions }))
        .map(({ roleId, admin, permissions, ...request }) => request),
    );
  });

  router.post(
    '/:id/approve',
    allow('users.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const { id } = Id.parse(request.params);
      const { userId, name, before, after } = await db
        .transaction()
        .execute(async (transaction) => {
          const found = await findRequest(transaction, id, request.user);
          // This also deletes the request, see the migration.
          await transaction
            .updateTable('users')
            .set({ email: found.after })
            .where('id', '=', found.userId)
            .execute()
            .catch((error) => {
              throw isTaken(error) ? emailTaken() : error;
            });
          await record(transaction, { kind: 'request.approved', ...about(request, found) });
          return found;
        });
      // Links that went to the earlier address.
      await auth.deleteLinks(userId);
      const { headers, user } = request;
      auth.tellAboutEmail(headers['accept-language'], user.name, name, before, after);
      response.json({ id });
    },
  );

  router.post(
    '/:id/decline',
    allow('users.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const { id } = Id.parse(request.params);
      const { name, before, after } = await db.transaction().execute(async (transaction) => {
        const found = await findRequest(transaction, id, request.user);
        await transaction.deleteFrom('emailChangeRequests').where('id', '=', id).execute();
        await record(transaction, { kind: 'request.declined', ...about(request, found) });
        return found;
      });
      void auth.notify(
        { to: { name, email: before }, language: request.headers['accept-language'] },
        { kind: 'emailDeclined', by: request.user.name, before, after },
      );
      response.json({ id });
    },
  );

  return router;
}

type Found = Awaited<ReturnType<typeof findRequest>>;

/** What the activity log says about a decision. */
const about = (request: Request, { userId, name, before, after }: Found) => ({
  userId: request.user.id,
  subject: userId === request.user.id ? undefined : { id: userId, name },
  details: { email: [before, after] },
  address: request.ip,
});

/**
 * An open request that `me` may decide about, with the role that the person has now. Two decisions at
 * the same moment wait for each other here, so the second one finds nothing.
 */
async function findRequest(transaction: Kysely<Database>, id: string, me: User) {
  const find = () =>
    transaction
      .selectFrom('emailChangeRequests as request')
      .innerJoin('users', 'users.id', 'request.userId')
      .select(['request.userId', 'users.name', 'users.roleId'])
      .select(['users.email as before', 'request.email as after'])
      .where('request.id', '=', id)
      .executeTakeFirst();
  const first = await find();
  if (first) {
    await lockUser(transaction, first.userId);
  }
  const found = first && (await find());
  if (!found) {
    throw fail(404, 'This request is not open any more.', 'no-request');
  }
  await findRole(transaction, found.roleId, (role) => covers(me, role));
  return found;
}
