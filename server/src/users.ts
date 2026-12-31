import { Router, type Request } from 'express';
import { sql, type Kysely, type Selectable } from 'kysely';
import { z } from 'zod';

import { emails } from '@vocator/emails';
import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { changes, record } from './activity.ts';
import { appsOf } from './apps.ts';
import { Email, hasNoPassword, Name, type Auth } from './auth.ts';
import { byPerson, recordBy, type By } from './by.ts';
import { emailTaken, fail, isLinked, isTaken } from './errors.ts';
import type { Mail } from './mail.ts';
import { adminOnly, covers, type PermissionGroup, type RoleRights } from './permissions.ts';
import { makeMarketingRole, marketingKey } from './roles.ts';
import { resetSteps } from './second-step.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid() });
// Without `send`, the link is only for the administrator to pass on.
const NewLink = z.object({ send: z.boolean().default(true) });
const NewUser = NewLink.extend({
  email: Email,
  name: Name.optional(),
  roleId: z.union([z.uuid(), z.literal(marketingKey)]),
  /** For the ready-made role, in the language of who makes it. */
  roleDescription: z.string().trim().max(200).default(''),
});
export const ChangedUser = z.object({
  name: Name,
  email: Email,
  roleId: z.uuid(),
  active: z.boolean(),
});

interface Options {
  db: Kysely<Database>;
  auth: Auth;
  allow: PluginContext['allow'];
  mail: Mail;
  groups: PermissionGroup[];
}

/**
 * The routes to manage users, at `/auth/api/users`. Whatever someone's own role allows, they cannot
 * change a user whose role can do more, or give such a role to anyone.
 */
export function usersRouter({ db, auth, allow, mail, groups }: Options) {
  const router = Router();

  router.get('/', allow('users.view'), async ({ user: me }, response) => {
    const users = await db
      .selectFrom('users')
      .innerJoin('roles', 'roles.id', 'users.roleId')
      .select([
        'users.id',
        'users.name',
        'email',
        'roleId',
        'roles.name as role',
        'admin',
        'permissions',
        'active',
      ])
      .select(['invitedAt', 'lastSeenAt', hasNoPassword.as('invited')])
      .select('twoFactorEnabled as secondStep')
      // Who was here last comes first, and who is switched off comes last.
      .orderBy('users.active', 'desc')
      .orderBy('users.lastSeenAt', (order) => order.desc().nullsLast())
      .orderBy('users.name')
      .execute();
    response.json(
      users.map(({ permissions, secondStep, ...user }) => ({
        ...user,
        // Not for everyone, because it says which accounts have only a password.
        ...(me.admin && { secondStep }),
        mayManage: covers(me, { id: user.roleId, admin: user.admin, permissions }),
      })),
    );
  });

  // The roles that someone may give to others.
  router.get('/roles', allow('users.view'), async ({ user }, response) => {
    const roles = await db
      .selectFrom('roles')
      .select(['id', 'name', 'description', 'admin', 'permissions'])
      .orderBy('admin', 'desc')
      .orderBy('name')
      .execute();
    response.json(
      roles
        .filter((role) => covers(user, role))
        .map(({ id, name, description, admin }) => ({ id, name, description, admin })),
    );
  });

  router.post('/', allow('users.edit'), auth.confirmChanges, async (request, response) => {
    const { send, roleDescription: description, ...sent } = NewUser.parse(request.body);
    const isReady = sent.roleId === marketingKey;
    // Making a role is only for administrators, also this one.
    if (isReady && !request.user.admin) {
      throw roleTooHigh();
    }
    const byEmail = send && (await mail.canSend());
    const user = await db.transaction().execute(async (transaction) => {
      const by = { userId: request.user.id, address: request.ip };
      const roleId = isReady
        ? await makeMarketingRole(transaction, { ...by, description }, groups)
        : sent.roleId;
      const mayManage = coveredBy(request.user);
      return inviteUser(transaction, { ...sent, roleId }, byPerson(request), mayManage, byEmail);
    });
    response.status(201).json(await createLink(user, request, byEmail));
  });

  router.put('/:id', allow('users.edit'), auth.confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params);
    const user = ChangedUser.parse(request.body);
    // So there is always an administrator left.
    if (id === request.user.id && (user.roleId !== request.user.roleId || !user.active)) {
      throw fail(400, 'You cannot change your own role or switch yourself off.', 'own-account');
    }
    const before = await db
      .transaction()
      .execute((transaction) =>
        changeUser(transaction, id, user, byPerson(request), coveredBy(request.user)),
      );
    if (user.email !== before.email) {
      const language = request.headers['accept-language'];
      auth.tellAboutEmail(language, request.user.name, user.name, before.email, user.email);
    }
    response.json({ id });
  });

  // For the question before someone deletes a user, because their apps go on.
  router.get('/:id/apps', allow('users.delete'), async (request, response) => {
    response.json(await appsOf(db, Id.parse(request.params).id));
  });

  router.delete('/:id', allow('users.delete'), auth.confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params);
    if (id === request.user.id) {
      throw fail(400, 'You cannot delete yourself.', 'own-account');
    }
    // Unlike a change, this also goes for someone who may do more: nobody gets their rights by it.
    const mayDelete: MayManage = ({ admin }) => request.user.admin || !admin;
    await db
      .transaction()
      .execute((transaction) => deleteUser(transaction, id, byPerson(request), mayDelete));
    response.json({ id });
  });

  // For someone who lost their phone and backup codes.
  router.delete('/:id/second-step', adminOnly, auth.confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params);
    // The Security page does this for yourself, and keeps an administrator from having none.
    if (id === request.user.id) {
      throw fail(400, 'You cannot reset your own.', 'own-account');
    }
    const user = await db
      .selectFrom('users')
      .select(['id', 'name', 'email'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!user) {
      throw fail(404, 'This user does not exist.', 'no-user');
    }
    await resetSteps(db, user, { userId: request.user.id, address: request.ip });
    const language = request.headers['accept-language'];
    void auth.notify({ to: user, language }, { kind: 'reset', by: request.user.name });
    response.json({ id });
  });

  // For someone whose invitation expired, or who forgot their password.
  router.post('/:id/link', allow('users.edit'), auth.confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params);
    const { send } = NewLink.parse(request.body);
    const byEmail = send && (await mail.canSend());
    const user = await db.transaction().execute(async (transaction) => {
      const user = await transaction
        .selectFrom('users')
        .select(['id', 'name', 'email', 'roleId', hasNoPassword.as('invited')])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!user) {
        throw noUser();
      }
      await findRole(transaction, user.roleId, coveredBy(request.user));
      if (user.invited && send) {
        await transaction
          .updateTable('users')
          .set({ invitedAt: new Date() })
          .where('id', '=', id)
          .execute();
      }
      await record(transaction, {
        kind: user.invited && byEmail ? 'user.invited' : 'password.link',
        userId: request.user.id,
        subject: user,
        details: { email: user.email, byEmail },
        address: request.ip,
      });
      return user;
    });
    response.json(await createLink(user, request, byEmail));
  });

  /** The link is emailed when possible. The administrator gets it too, to pass on. */
  async function createLink(
    {
      id,
      name,
      email,
      invited = true,
    }: Pick<Selectable<Database['users']>, 'id' | 'name' | 'email'> & { invited?: boolean },
    request: Request,
    byEmail: boolean,
  ) {
    const link = await auth.createPasswordLink(id);
    let emailed = false;
    try {
      if (byEmail) {
        const make = emails(request.headers['accept-language']);
        const message = invited
          ? await make.invitation({ name, link, from: request.user.name })
          : await make.newPassword({ name, link, hours: 48 });
        await mail.send({ to: email, always: true, ...message });
        emailed = true;
      }
    } catch (error) {
      console.error('Could not send an invitation.', error);
      // The entry about sending it is there already. What remains is a link to pass on.
      await record(db, {
        kind: 'password.link',
        userId: request.user.id,
        subject: { id, name },
        details: { email, byEmail: false },
        address: request.ip,
      });
    }
    return { id, link, emailed };
  }

  return router;
}

const signOut = (db: Kysely<Database>, userId: string) =>
  db.deleteFrom('userSessions').where('userId', '=', userId).execute();

const roleTooHigh = () => fail(403, 'This role can do more than yours.', 'role-too-high');
export const noUser = () => fail(404, 'This user does not exist.', 'no-user');

/** Whether someone, or an app, may give this role and change the people who have it. */
export type MayManage = (role: RoleRights) => boolean;

const coveredBy =
  (user: User): MayManage =>
  (role) =>
    covers(user, role);

/**
 * A role as the activity log keeps it. The name of the administrator role is translated. Refuses a
 * role that `may` says no to. It cannot change until the transaction is done.
 */
export async function findRole(transaction: Kysely<Database>, id: string, may: MayManage) {
  const role = await transaction
    .selectFrom('roles')
    .select(['id', 'name', 'admin', 'permissions'])
    .where('id', '=', id)
    .forShare()
    .executeTakeFirst();
  if (!role) {
    throw stillLinked();
  }
  if (!may(role)) {
    throw roleTooHigh();
  }
  return { name: role.name, admin: role.admin };
}

/** Adds someone who still has to choose a password. The link for that is not made here. */
export async function inviteUser(
  transaction: Kysely<Database>,
  { email, roleId, name = nameFrom(email) }: { email: string; roleId: string; name?: string },
  by: By,
  may: MayManage,
  byEmail: boolean,
) {
  const role = await findRole(transaction, roleId, may);
  const user = await transaction
    .insertInto('users')
    .values({ email, roleId, name, invitedBy: by.userId, invitedAt: new Date() })
    .returning(['id', 'name', 'email'])
    .executeTakeFirstOrThrow()
    .catch(explain);
  await recordBy(transaction, by, 'user.invited', user, { email, role, byEmail });
  return user;
}

/** Changes what is given. Gives how the user was, for the email about another address. */
export async function changeUser(
  transaction: Kysely<Database>,
  id: string,
  change: Partial<z.infer<typeof ChangedUser>>,
  by: By,
  may: MayManage,
) {
  const before = await transaction
    .selectFrom('users')
    .select(['name', 'email', 'roleId', 'active'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!before) {
    throw noUser();
  }
  const { name, email, roleId, active } = { ...before, ...change };
  const oldRole = await findRole(transaction, before.roleId, may);
  const role = roleId === before.roleId ? oldRole : await findRole(transaction, roleId, may);
  await transaction
    .updateTable('users')
    .set({ name, email, roleId, active })
    .where('id', '=', id)
    .execute()
    .catch(explain);

  const subject = id === by.userId ? undefined : { id, name: before.name };
  const details = changes({ name: before.name, email: before.email }, { name, email });
  if (Object.keys(details).length) {
    await recordBy(transaction, by, 'user.changed', subject, details);
  }
  if (roleId !== before.roleId) {
    // Administrators need a better second step, and an old session could be someone else's.
    if (role.admin) {
      await signOut(transaction, id);
    }
    await recordBy(transaction, by, 'user.role', subject, { role: [oldRole, role] });
  }
  if (active !== before.active) {
    await recordBy(transaction, by, active ? 'user.on' : 'user.off', subject);
  }
  // Links that went to an earlier address, or to someone who may no longer come in.
  if (!active || email !== before.email) {
    await transaction.deleteFrom('userLinks').where('value', '=', id).execute();
  }
  if (!active) {
    await signOut(transaction, id);
  }
  return before;
}

/** Deletes a user. Their contacts stay, without an owner. Gives whether there was one. */
export async function deleteUser(
  transaction: Kysely<Database>,
  id: string,
  by: By,
  may: MayManage,
) {
  const user = await transaction
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.name', 'users.email', 'roles.id as roleId', 'roles.admin', 'roles.permissions'])
    .where('users.id', '=', id)
    .forUpdate('users')
    .executeTakeFirst();
  if (!user) {
    return false;
  }
  if (!may({ id: user.roleId, admin: user.admin, permissions: user.permissions })) {
    throw roleTooHigh();
  }
  const details = { owner: [user.name, null], reason: 'owner-deleted', app: by.app };
  await sql`
    insert into contact_events (contact_id, kind, user_id, user_name, details)
    select id, 'contact.changed', ${by.userId ?? null}::uuid,
      (select name from users where id = ${by.userId ?? null}::uuid), ${JSON.stringify(details)}::jsonb
    from contacts where owner_id = ${id}`.execute(transaction);
  await sql`update contacts set changed_at = now() where owner_id = ${id}`.execute(transaction);
  await transaction.deleteFrom('users').where('id', '=', id).execute().catch(explain);
  await recordBy(transaction, by, 'user.deleted', { id, name: user.name }, { email: user.email });
  return true;
}

const stillLinked = () =>
  fail(409, 'This role does not exist, or something still belongs to this user.', 'still-linked');

function explain(error: unknown): never {
  if (isTaken(error)) {
    throw emailTaken();
  }
  if (isLinked(error)) {
    throw stillLinked();
  }
  throw error;
}

/** A first guess: `ruben.de-boer@…` becomes "Ruben De Boer". People correct it when they come in. */
const nameFrom = (email: string) =>
  sure(email.split('@')[0])
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word) => sure(word[0]).toUpperCase() + word.slice(1))
    .join(' ') || email;

/** Makes someone an administrator, for the command line. Creates the user when needed. */
export async function makeAdmin(db: Kysely<Database>, email: string, name: string) {
  return db.transaction().execute(async (transaction) => {
    const { id: roleId } = await transaction
      .selectFrom('roles')
      .select('id')
      .where('admin', '=', true)
      .executeTakeFirstOrThrow();
    // As when an administrator gives someone this role.
    await transaction
      .deleteFrom('userSessions')
      .where('userId', 'in', (row) =>
        row
          .selectFrom('users')
          .select('id')
          .where('email', '=', email)
          .where('roleId', '!=', roleId),
      )
      .execute();
    const user = await transaction
      .insertInto('users')
      .values({ email, name, roleId })
      .onConflict((conflict) => conflict.column('email').doUpdateSet({ roleId, active: true }))
      .returning(['id', 'name', 'email'])
      .executeTakeFirstOrThrow();
    await record(transaction, { kind: 'user.admin', subject: user, details: { email } });
    return user.id;
  });
}
