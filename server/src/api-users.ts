import type { Kysely } from 'kysely';
import { z } from 'zod';

import { emails } from '@vocator/emails';
import type { ApiApp, ApiRequest, Database } from '@vocator/plugin-kit/server';

import { refuse } from './api-errors.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { Email, hasNoPassword, Name } from './auth.ts';
import { byApp } from './by.ts';
import { covers } from './permissions.ts';
import { sure } from './sure.ts';
import { changeUser, deleteUser, inviteUser, noUser, type MayManage } from './users.ts';

const Time = z.iso.datetime();
const Id = z.object({ id: z.uuid().describe('The ID of the user.') });

const User = z.object({
  id: z.uuid().describe('Also for the `owner` of a contact.'),
  name: z.string(),
  email: z.string(),
  role: z.object({ id: z.uuid(), name: z.string() }),
  admin: z.boolean().describe('Administrators may do everything. An app cannot change them.'),
  active: z.boolean().describe('Someone who is switched off cannot sign in.'),
  invited: z.boolean().describe('They did not choose a password yet.'),
  invitedAt: Time.nullable(),
  lastSeenAt: Time.nullable(),
});
const Role = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  admin: z.boolean().describe('The role that may do everything.'),
  mayGive: z.boolean().describe('Whether this app can give it, and change the users who have it.'),
});

const NewUser = z.strictObject({
  email: Email,
  roleId: z.uuid().describe('A role with `mayGive`.'),
  name: Name.optional().describe('Without it, Vocator makes one from the email address.'),
  language: z.enum(['en', 'nl']).default('en').describe('The language of the invitation.'),
});
const Changes = z.strictObject({
  name: Name.optional(),
  email: Email.optional().describe('Vocator tells both the old and the new address.'),
  roleId: z.uuid().optional().describe('A role with `mayGive`.'),
  active: z.boolean().optional().describe('With `false`, they are signed out and cannot sign in.'),
});

const example = {
  user: {
    id: '0199f1a0-1b2c-7d3e-8f40-5a6b7c8d9e0f',
    ...{ name: 'Noor Bakker', email: 'noor@example.com' },
    role: { id: '0199f1a0-0a1b-7c2d-9e3f-405162738495', name: 'Editor' },
    ...{ admin: false, active: true, invited: false },
    invitedAt: '2027-01-04T10:00:00.000Z',
    lastSeenAt: '2027-01-14T09:30:00.000Z',
  },
  role: {
    id: '0199f1a0-0a1b-7c2d-9e3f-405162738495',
    ...{ name: 'Editor', description: 'Writes the emails.', admin: false, mayGive: true },
  },
};

/** What other systems can do with users. Roles can only be read, and administrators stay as they are. */
export const userRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'users.list': apiRequest({
    ...{ method: 'GET', path: '/users', permission: 'users.view' },
    title: 'List users',
    description:
      'Gives everyone who can sign in to Vocator, with the oldest first. Also who is invited or switched off.',
    query: Page,
    answer: pageOf(User),
    example: { answer: { data: [example.user], next: null } },
    async run({ db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const rows = await readUsers(db)
        .$if(from !== undefined, (query) => query.where('users.id', '>', sure(from)))
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(rows, '/users', {}, ({ id }) => [id], toUser);
    },
  }),

  'users.read': apiRequest({
    ...{ method: 'GET', path: '/users/{id}', permission: 'users.view' },
    title: 'Get a user',
    description: 'Gives one user.',
    params: Id,
    answer: User,
    example: { answer: example.user },
    async run({ db, params: { id } }) {
      return oneUser(db, id);
    },
  }),

  'users.invite': apiRequest({
    ...{ method: 'POST', path: '/users', permission: 'users.edit' },
    title: 'Invite a user',
    description:
      'Adds someone, and sends them an email with a link to choose a password. The link works for 48 hours. Only they get it, so it is not in the answer.',
    body: NewUser,
    answer: User,
    example: {
      body: { email: 'noor@example.com', roleId: example.role.id, name: 'Noor Bakker' },
      answer: { ...example.user, invited: true, lastSeenAt: null },
    },
    async run({ app, db, address, body: { language, ...sent }, afterwards }) {
      const { auth, mail } = tools;
      if (!auth || !mail || !(await mail.canSend())) {
        throw refuse('cannot-email');
      }
      const may = await managedBy(db, app);
      await findRole(db, sent.roleId);
      const { id, name, email } = await inviteUser(db, sent, byApp(app, address), may, true).catch(
        explain,
      );
      afterwards(async () => {
        const link = await auth.createPasswordLink(id);
        const message = await emails(language).invitation({ name, link, from: app.name });
        await mail.send({ to: email, always: true, ...message });
      });
      return oneUser(db, id);
    },
  }),

  'users.change': apiRequest({
    ...{ method: 'PATCH', path: '/users/{id}', permission: 'users.edit' },
    title: 'Change a user',
    description:
      'Changes what you send, and leaves the rest. The app needs to be able to give the role that the user has, and the new one.',
    params: Id,
    body: Changes,
    answer: User,
    example: { body: { active: false }, answer: { ...example.user, active: false } },
    async run({ app, db, address, params: { id }, body, afterwards }) {
      checkOther(app, id);
      const may = await managedBy(db, app);
      if (body.roleId) {
        await findRole(db, body.roleId);
      }
      const before = await changeUser(db, id, body, byApp(app, address), may).catch(explain);
      const user = await oneUser(db, id);
      if (user.email !== before.email) {
        afterwards(async () =>
          tools.auth?.tellAboutEmail(undefined, app.name, user.name, before.email, user.email),
        );
      }
      return user;
    },
  }),

  'users.delete': apiRequest({
    ...{ method: 'DELETE', path: '/users/{id}', permission: 'users.delete' },
    title: 'Delete a user',
    description:
      'Deletes a user. Their contacts stay, without an owner. The app needs to be able to give the role that the user has.',
    params: Id,
    async run({ app, db, address, params: { id } }) {
      checkOther(app, id);
      const may = await managedBy(db, app);
      if (!(await deleteUser(db, id, byApp(app, address), may).catch(explain))) {
        throw noUser();
      }
    },
  }),

  'roles.list': apiRequest({
    ...{ method: 'GET', path: '/roles', permission: 'users.view' },
    title: 'List roles',
    description:
      'Gives the roles that users can have, with the oldest first. What a role may do is only in Vocator, for administrators.',
    query: Page,
    answer: pageOf(Role),
    example: { answer: { data: [example.role], next: null } },
    async run({ app, db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const may = await managedBy(db, app);
      const rows = await db
        .selectFrom('roles')
        .select(['id', 'name', 'description', 'admin', 'permissions'])
        .$if(from !== undefined, (query) => query.where('id', '>', sure(from)))
        .orderBy('id')
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(
        rows,
        '/roles',
        {},
        ({ id }) => [id],
        ({ permissions, ...role }) => ({
          ...{ ...role, mayGive: may({ ...role, permissions }) },
        }),
      );
    },
  }),
});

/** Only the roles that someone chose for this app, and never the one of administrators. */
async function managedBy(db: Kysely<Database>, { id, user }: ApiApp): Promise<MayManage> {
  const chosen = await db.selectFrom('appRoles').select('roleId').where('appId', '=', id).execute();
  const ids = new Set(chosen.map(({ roleId }) => roleId));
  // Someone cannot use an app to give a role that can do more than theirs.
  const own =
    user &&
    (await db
      .selectFrom('users')
      .innerJoin('roles', 'roles.id', 'roleId')
      .select(['roleId', 'admin', 'permissions'])
      .where('users.id', '=', user.id)
      .executeTakeFirstOrThrow());
  return (role) => !role.admin && ids.has(role.id) && (!own || covers(own, role));
}

/** As in Vocator itself, nobody changes their own account here. That needs their password. */
function checkOther({ user }: ApiApp, id: string) {
  if (user?.id === id) {
    throw refuse('own-account');
  }
}

async function findRole(db: Kysely<Database>, id: string) {
  const role = await db.selectFrom('roles').select('id').where('id', '=', id).executeTakeFirst();
  if (!role) {
    throw refuse('no-role', { errors: [{ field: 'roleId', message: 'Unknown' }] });
  }
}

/** For a person, this is about their own role. An app has none. */
function explain(error: Error & { code?: string }): never {
  throw error.code === 'role-too-high' ? refuse('role-not-chosen') : error;
}

async function oneUser(db: Kysely<Database>, id: string) {
  const row = await readUsers(db).where('users.id', '=', id).executeTakeFirst();
  if (!row) {
    throw noUser();
  }
  return toUser(row);
}

const readUsers = (db: Kysely<Database>) =>
  db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name', 'email', 'active', 'invitedAt', 'lastSeenAt'])
    .select(['roleId', 'roles.name as role', 'admin', hasNoPassword.as('invited')])
    .orderBy('users.id');
type Row = Awaited<ReturnType<ReturnType<typeof readUsers>['execute']>>[number];

function toUser(row: Row): z.infer<typeof User> {
  const { id, name, email, roleId, role, admin, active, invited } = row;
  return {
    ...{ id, name, email, role: { id: roleId, name: role }, admin, active, invited },
    invitedAt: row.invitedAt?.toISOString() ?? null,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  };
}
