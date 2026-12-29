import { Router, type RequestHandler } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, Permissions, PluginContext, User } from '@vocator/plugin-kit/server';

import { changes, record } from './activity.ts';
import { normalRange } from './addresses.ts';
import { requestDays } from './api-calls.ts';
import { giveKey } from './app-keys.ts';
import { fail, isTaken } from './errors.ts';
import { connections, disconnect, isReturnAddress, oauthPlaces } from './oauth.ts';
import { covers, type PermissionGroup, type RoleRights } from './permissions.ts';
import type { PublicApi } from './public-api.ts';
import { sure } from './sure.ts';
import { dayIn, startOfDay } from './time-zone.ts';

const Id = z.object({ id: z.uuid() });
const App = z.object({
  name: z.string().trim().min(1).max(100),
  permissions: z.array(z.string().max(200)).max(1000),
  /** The roles that it can give to users. It only sees users without them. */
  roles: z.array(z.uuid()).max(1000).default([]),
  perMinute: z.int().min(1).max(1_000_000),
  /** The last day that it works. */
  lastDay: z.iso.date().nullable(),
  /** Only an administrator sends these. Empty is any address. */
  addresses: z.array(z.string().trim().max(100)).max(200).optional(),
  /** Where a user goes back to. Only for an app that acts for a user. */
  returnAddresses: z.array(z.string().trim().max(2000)).max(50).default([]),
});
/** Nobody can change these later. */
const NewApp = App.extend({
  access: z.enum(['key', 'user', 'system']).default('key'),
  hasSecret: z.boolean().default(true),
});
const NewKey = z.object({ oldKey: z.enum(['stop', 'day']) });
const Filter = z.object({
  show: z.enum(['errors']).optional(),
  /** The last request that is already on the screen. */
  before: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
});

const pageSize = 50;
/** After so many days without a request, people see that an app is not used. */
const unusedDays = 90;
/** For how long the old key goes on, for someone who has to put the new one somewhere first. */
const graceHours = 24;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  confirmChanges: RequestHandler;
  groups: PermissionGroup[];
  publicApi: PublicApi;
  publicUrl: string;
  timeZone: () => Promise<string>;
}

/**
 * The routes for the apps that can use the API, at `/auth/api/apps`. Nobody can give an app more than
 * they may do themselves, or get a key of an app that can do more.
 */
export function appsRouter(options: Options) {
  const { db, allow, confirmChanges, groups, publicApi, publicUrl, timeZone } = options;
  const router = Router();

  const selectApps = (zone: string) =>
    db
      .selectFrom('apps')
      .leftJoin('users', 'users.id', 'madeBy')
      .select(['apps.id', 'apps.name', 'apps.permissions', 'perMinute', 'addresses', 'expiresAt'])
      .select(['apps.createdAt', 'apps.lastUsedAt', 'access', 'hasSecret', 'returnAddresses'])
      .select(sql<string>`coalesce(users.name, maker_name)`.as('maker'))
      .select(sql<boolean>`made_by is null`.as('makerGone'))
      .select(sql<boolean>`coalesce(expires_at <= now(), false)`.as('expired'))
      .select(
        sql<boolean>`coalesce(apps.last_used_at, apps.created_at)
          < now() - ${unusedDays} * interval '1 day'`.as('unused'),
      )
      .select((row) =>
        row
          .selectFrom('appKeys')
          .select('short')
          .whereRef('appId', '=', 'apps.id')
          .where('stopsAt', 'is', null)
          .as('shortKey'),
      )
      .select((row) =>
        row
          .selectFrom('appKeys')
          .select((old) => old.fn.max('stopsAt').as('stopsAt'))
          .whereRef('appId', '=', 'apps.id')
          .where('stopsAt', '>', new Date())
          .as('oldKeyStopsAt'),
      )
      .select((row) =>
        row
          .selectFrom('oauthConsents')
          .select((all) => all.fn.countAll<number>().as('users'))
          .whereRef('clientId', '=', 'apps.id')
          .as('users'),
      )
      .select(chosenRoles)
      .$call((query) => ({
        async read(user: User, id?: string) {
          const apps = await query
            .$if(id !== undefined, (one) => one.where('apps.id', '=', sure(id)))
            .orderBy('apps.name')
            .execute();
          return apps.map(({ permissions, addresses, expiresAt, roles, ...app }) => ({
            ...app,
            permissions: Object.keys(permissions),
            lastDay: lastDayOf(expiresAt, zone),
            roles: roles.map(({ id, name }) => ({ id, name })),
            mayManage: user.may('apps.edit') && mayHave(user, permissions, roles),
            ...(user.admin && { addresses }),
          }));
        },
      }));

  router.get('/', allow('apps.view'), async ({ user }, response) => {
    const zone = await timeZone();
    response.json({
      roles: await rolesFor(user),
      apps: await selectApps(zone).read(user),
      groups: groupsFor(user),
      today: dayIn(zone, new Date()),
      address: `${publicUrl}/api/v1`,
    });
  });

  router.get('/:id', allow('apps.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const zone = await timeZone();
    const [app] = await selectApps(zone).read(request.user, id);
    if (!app) {
      throw noApp();
    }
    const roles = await rolesFor(request.user);
    response.json({
      ...{ app, roles, groups: groupsFor(request.user), today: dayIn(zone, new Date()) },
      oauth: oauthPlaces(publicUrl),
    });
  });

  router.post('/', allow('apps.edit'), confirmChanges, async (request, response) => {
    const { user } = request;
    const { addresses, access, hasSecret, ...sent } = NewApp.parse(request.body);
    const zone = await timeZone();
    const ranges = readAddresses(addresses, user) ?? [];
    const isPublic = access === 'user' && !hasSecret;
    const made = await db.transaction().execute(async (transaction) => {
      const { roles, ...app } = await readApp(transaction, sent, user, zone, { access });
      const { id } = await transaction
        .insertInto('apps')
        .values({
          ...{ ...app, addresses: ranges, madeBy: user.id, makerName: user.name },
          ...{ access, hasSecret: !isPublic },
          warnedDays: daysWarned(app.expiresAt),
          language: request.headers['accept-language']?.slice(0, 100) ?? null,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
        .catch(explain);
      await giveRoles(transaction, id, roles);
      const key = isPublic ? null : await giveKey(transaction, id);
      await record(transaction, {
        ...{ kind: 'app.made', userId: user.id, address: request.ip },
        subject: { id, name: app.name },
        details: {
          ...{ perMinute: app.perMinute, ...(sent.lastDay && { lastDay: sent.lastDay }) },
          ...{ ...app.permissions, access },
          ...(app.returnAddresses.length && { returnAddresses: app.returnAddresses.join(', ') }),
          ...(roles.length && { roles: namesOf(roles) }),
        },
      });
      return { id, key };
    });
    response.status(201).json(made);
  });

  router.put('/:id', allow('apps.edit'), confirmChanges, async (request, response) => {
    const { user } = request;
    const { id } = Id.parse(request.params);
    const { addresses, ...sent } = App.parse(request.body);
    const zone = await timeZone();
    const ranges = readAddresses(addresses, user);
    await db.transaction().execute(async (transaction) => {
      const before = await findApp(transaction, id, user);
      const { roles, ...app } = await readApp(transaction, sent, user, zone, before);
      const isLater = before.expiresAt?.getTime() !== app.expiresAt?.getTime();
      await transaction
        .updateTable('apps')
        .set({
          ...{ ...app, ...(ranges && { addresses: ranges }) },
          ...(isLater && { warnedDays: daysWarned(app.expiresAt) }),
        })
        .where('id', '=', id)
        .execute()
        .catch(explain);
      await giveRoles(transaction, id, roles);
      type Flat = Omit<typeof app, 'access'>;
      const flat = (
        { name, perMinute, expiresAt, permissions, ...rest }: Flat,
        given: AppRole[],
      ) => ({
        ...{ name, perMinute, lastDay: lastDayOf(expiresAt, zone), ...permissions },
        ...{ roles: namesOf(given), returnAddresses: rest.returnAddresses.join(', ') },
      });
      const details = {
        ...changes(flat(before, before.roles), flat(app, roles)),
        // Only that it changed, because not everyone who reads the activity log may see addresses here.
        ...(ranges &&
          ranges.join() !== before.addresses.join() && { addresses: ranges.length > 0 }),
      };
      if (!Object.keys(details).length) {
        return;
      }
      await record(transaction, {
        ...{ kind: 'app.changed', userId: user.id, address: request.ip, details },
        subject: { id, name: before.name },
      });
    });
    response.json({ id });
  });

  router.post('/:id/key', allow('apps.edit'), confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params);
    const { oldKey } = NewKey.parse(request.body);
    const key = await db.transaction().execute(async (transaction) => {
      const { name, hasSecret } = await findApp(transaction, id, request.user);
      if (!hasSecret) {
        throw fail(400, 'This app has no secret.', 'app-no-secret');
      }
      const key = await giveKey(transaction, id, oldKey === 'day' ? graceHours : 0);
      await record(transaction, {
        ...{ kind: 'app.key', userId: request.user.id, address: request.ip },
        ...{ subject: { id, name }, details: { oldKeyStays: oldKey === 'day' } },
      });
      return key;
    });
    response.json({ id, key });
  });

  // Also for someone who may do less than the app: it takes rights away, and gives none.
  router.delete('/:id', allow('apps.delete'), confirmChanges, async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const app = await transaction
        .deleteFrom('apps')
        .where('id', '=', id)
        .returning('name')
        .executeTakeFirst();
      if (!app) {
        return;
      }
      await record(transaction, {
        ...{ kind: 'app.deleted', userId: request.user.id, address: request.ip },
        subject: { id, name: app.name },
      });
    });
    response.json({ id });
  });

  // Who uses the app. The names are for whoever may see users.
  router.get('/:id/users', allow('apps.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    if (!request.user.may('users.view')) {
      return void response.json({ users: null });
    }
    response.json({ users: await connections(db).where('apps.id', '=', id).execute() });
  });

  router.delete('/:id/users/:user', allow('apps.edit'), async (request, response) => {
    if (!request.user.admin) {
      throw fail(403, 'Only administrators can do this.', 'not-allowed');
    }
    const { id, user } = Id.extend({ user: z.uuid() }).parse(request.params);
    await disconnect(db, id, user, request);
    response.json({ id });
  });

  // What the app asked for. Never what was in it, because that is not kept.
  router.get('/:id/requests', allow('apps.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { show, before } = Filter.parse(request.query);
    const rows = await db
      .selectFrom('appRequests')
      .select(['id', 'at', 'request', 'status', 'code', 'milliseconds'])
      .$if(request.user.admin, (query) => query.select('address'))
      .where('appId', '=', id)
      // The command `cleanup:run` deletes older ones, and it can be a while ago that it ran.
      .where('at', '>=', sql<Date>`now() - ${requestDays} * interval '1 day'`)
      .$if(show === 'errors', (query) => query.where(sql<boolean>`status >= 400`))
      .$if(before !== undefined, (query) => query.where('id', '<', sure(before)))
      .orderBy('id', 'desc')
      // One more than fits, to know whether there are older ones.
      .limit(pageSize + 1)
      .execute();
    const known = new Map(publicApi.requests.map((one) => [one.key, one]));
    response.json({
      requests: rows.slice(0, pageSize).map(({ request, ...row }) => {
        const found = request ? known.get(request) : undefined;
        return {
          ...row,
          // One of a plugin that is gone only has its key.
          ...{ request: found ? `${found.method} ${found.path}` : request },
        };
      }),
      more: rows.length > pageSize,
      days: requestDays,
    });
  });

  const apiPermissions = new Set(
    groups.flatMap(({ permissions }) => permissions.filter(({ api }) => api).map(({ key }) => key)),
  );

  /** What an app can have, and which of it this person can give. */
  const groupsFor = (user: User) =>
    groups
      .map(({ permissions, ...group }) => ({
        ...group,
        permissions: permissions
          .filter(({ api }) => api)
          // An app is never limited to items of its own, and gets nothing that nobody chose.
          .map(({ needs, api, ...permission }) => ({
            ...{ ...permission, owned: false },
            mayGive: mayHave(user, { [permission.key]: 'all' }),
          })),
      }))
      .filter(({ permissions }) => permissions.length);

  /** The roles that an app can have, and which of them this person can give. */
  async function rolesFor(user: User) {
    if (!user.may('users.view')) {
      return [];
    }
    const roles = await db
      .selectFrom('roles')
      .select(['id', 'name', 'description', 'admin', 'permissions'])
      .where('admin', '=', false)
      .orderBy('name')
      .execute();
    return roles.map(({ admin, permissions, ...role }) => ({
      ...role,
      mayGive: covers(user, { id: role.id, admin, permissions }),
    }));
  }

  /** Checks what someone filled in for an app, and turns it into what the database keeps. */
  async function readApp(
    transaction: Kysely<Database>,
    {
      lastDay,
      permissions: keys,
      roles: ids,
      returnAddresses,
      ...app
    }: Omit<z.infer<typeof App>, 'addresses'>,
    user: User,
    zone: string,
    before: {
      access: 'key' | 'user' | 'system';
      permissions?: Permissions;
      expiresAt?: Date | null;
    },
  ) {
    const places = before.access === 'user' ? [...new Set(returnAddresses)] : [];
    if (before.access === 'user' && !places.length) {
      throw fail(400, 'Fill in where people go back to.', 'app-return-missing');
    }
    if (!places.every(isReturnAddress)) {
      throw fail(400, 'An address to go back to is not right.', 'app-return');
    }
    const permissions: Permissions = Object.fromEntries(
      keys.toSorted().map((key) => [key, 'all' as const]),
    );
    // One of a plugin that is off for now can stay.
    const isKnown = (key: string) => apiPermissions.has(key) || before.permissions?.[key];
    if (!keys.every(isKnown)) {
      throw fail(400, 'An app cannot have this permission.', 'check-input');
    }
    // Without these permissions, a role would only start to work after a later change.
    const managesUsers = permissions['users.edit'] || permissions['users.delete'];
    const roles = managesUsers && ids.length ? await findRoles(transaction, ids) : [];
    if (!mayHave(user, permissions, roles)) {
      throw tooHigh();
    }
    const isSame = lastDay === lastDayOf(before.expiresAt ?? null, zone);
    if (lastDay && !isSame && lastDay < dayIn(zone, new Date())) {
      throw fail(400, 'This day is in the past.', 'day-past');
    }
    const next = lastDay && Temporal.PlainDate.from(lastDay).add({ days: 1 }).toString();
    const expiresAt = next ? startOfDay(zone, next) : null;
    return { ...app, permissions, roles, returnAddresses: places, expiresAt };
  }

  return router;
}

/** The names of the apps that someone made, for when they are deleted. The apps stay. */
export const appsOf = (db: Kysely<Database>, userId: string) =>
  db
    .selectFrom('apps')
    .select(['id', 'name'])
    .where('madeBy', '=', userId)
    .orderBy('name')
    .execute();

/** Whether someone may do everything that an app with these permissions and roles can do. */
const mayHave = (user: User, permissions: Permissions, roles: RoleRights[] = []) =>
  covers(user, { id: '', admin: false, permissions }) && roles.every((role) => covers(user, role));

type AppRole = RoleRights & { name: string };
const namesOf = (roles: AppRole[]) =>
  roles
    .map(({ name }) => name)
    .toSorted()
    .join(', ');

const chosenRoles = sql<AppRole[]>`(
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', roles.id, 'name', roles.name, 'admin', roles.admin, 'permissions', roles.permissions
  ) order by roles.name), '[]')
  from app_roles join roles on roles.id = role_id where app_id = apps.id)`.as('roles');

/** These cannot change until the transaction is done. */
async function findRoles(transaction: Kysely<Database>, ids: string[]): Promise<AppRole[]> {
  const roles = await transaction
    .selectFrom('roles')
    .select(['id', 'name', 'admin', 'permissions'])
    .where('id', 'in', ids)
    .where('admin', '=', false)
    .forShare()
    .execute();
  if (roles.length < new Set(ids).size) {
    throw fail(400, 'An app cannot have this role.', 'check-input');
  }
  return roles;
}

async function giveRoles(transaction: Kysely<Database>, appId: string, roles: AppRole[]) {
  await transaction.deleteFrom('appRoles').where('appId', '=', appId).execute();
  if (!roles.length) {
    return;
  }
  const rows = roles.map(({ id: roleId }) => ({ appId, roleId }));
  await transaction.insertInto('appRoles').values(rows).execute();
}

async function findApp(transaction: Kysely<Database>, id: string, user: User) {
  const app = await transaction
    .selectFrom('apps')
    .select(['name', 'permissions', 'perMinute', 'addresses', 'expiresAt'])
    .select(['access', 'hasSecret', 'returnAddresses'])
    .select(chosenRoles)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!app) {
    throw noApp();
  }
  if (!mayHave(user, app.permissions, app.roles)) {
    throw tooHigh();
  }
  return app;
}

function readAddresses(addresses: string[] | undefined, user: User) {
  if (!addresses) {
    return undefined;
  }
  if (!user.admin) {
    throw fail(403, 'Only administrators can do this.', 'not-allowed');
  }
  return [...new Set(addresses.map(normalRange))];
}

/** An app stops when a day begins, so its last day is the one before. */
const lastDayOf = (expiresAt: Date | null, zone: string) =>
  expiresAt && dayIn(zone, new Date(expiresAt.getTime() - 1));

/** The days before the end that an email goes out. */
export const warnings = [14, 1];

/** Someone who chooses a day that is close by needs no email about it. */
function daysWarned(expiresAt: Date | null) {
  if (!expiresAt) {
    return null;
  }
  const days = (expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  return warnings.findLast((warning) => days <= warning) ?? null;
}

const noApp = () => fail(404, 'This app does not exist.', 'no-app');
const tooHigh = () => fail(403, 'This app can do more than you.', 'app-too-high');

function explain(error: unknown): never {
  if (isTaken(error)) {
    throw fail(409, 'There is already an app with this name.', 'app-name-taken');
  }
  throw error;
}
