import { Router } from 'express';
import { sql, type Generated, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { byPerson, recordBy, type By } from './by.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** What people deleted and can still restore. */
    binItems: {
      kind: string;
      itemId: string;
      name: string;
      deletedAt: Generated<Date>;
      userId: string | null;
      userName: string | null;
      /** The app that deleted it through the API. */
      app: string | null;
      ownerId: string | null;
    };
  }
}

/** For how many days someone can restore what was deleted. */
export const daysToRestore = 30;

/** Something else has the address of this one, so it comes back with another address. */
export interface BinWarning {
  address: string;
}

export interface BinAbout {
  detail?: string;
  /** Where someone who may see it in the bin can open it. */
  path?: string;
}

/** A kind of thing that goes in the bin. Those of plugins have a title too, because the screens do not know them. */
export interface BinKind {
  /** Such as `email`, or `hello:list` for a plugin. */
  id: string;
  title?: string;
  titles?: Record<string, string>;
  /** Whoever may delete this kind, sees it in the bin and may restore it, as far as the permission goes. */
  permission: string;
  /** With this one, someone only sees what they made themselves. */
  ownPermission?: string;
  /** Another command deletes these for good, so `bin:clean-up` leaves them alone. */
  hasOwnCommand?: boolean;
  /** It writes in the activity log itself. */
  records?: boolean;
  /** What someone has to know before they restore it. */
  warn?(db: Kysely<Database>, id: string): Promise<BinWarning | undefined>;
  /** What the bin shows besides the name, such as the alt text of a picture and where to look at it. */
  about?(db: Kysely<Database>, id: string): Promise<BinAbout | undefined>;
  /** Gives its name when that is another one now, because someone took the old one. */
  restore(db: Kysely<Database>, id: string, by: By): Promise<string | void>;
  /** Deletes it with everything that belongs to it. */
  erase(db: Kysely<Database>, id: string, by: By): Promise<unknown>;
  /** Work after the transaction of restoring it. */
  afterRestore?(): Promise<void>;
  /** The same after deleting for good. */
  afterErase?(db: Kysely<Database>): Promise<void>;
}

/** The name itself, or with the first number that nobody has, such as "Newsletter 2". It has at most so many characters. */
export function freeName(name: string, others: string[], most = 200) {
  const taken = new Set(others.map((other) => other.toLowerCase()));
  let free = name;
  for (let number = 2; taken.has(free.toLowerCase()); number++) {
    free = `${name.slice(0, most - String(number).length - 1)} ${number}`;
  }
  return free;
}

interface NewItem {
  kind: string;
  id: string;
  name: string;
  /** Who made it, for a permission that can be about someone's own things only. */
  ownerId?: string | null;
}

/** Say that something is in the bin now, in the transaction that sets its `deleted_at`. */
export const putInBin = async (
  db: Kysely<Database>,
  { kind, id, name, ownerId = null }: NewItem,
  { userId, app }: Pick<By, 'userId' | 'app'>,
) => {
  await sql`
    insert into bin_items (kind, item_id, name, owner_id, user_id, user_name, app)
    select ${kind}, ${id}, ${name}, ${ownerId}::uuid, ${userId ?? null}::uuid,
      (select users.name from users where id = ${userId ?? null}::uuid), ${app?.name ?? null}
    on conflict (kind, item_id) do nothing`.execute(db);
};

/** For what left the bin in another way than through the page of the bin. */
export const leaveBin = (db: Kysely<Database>, kind: string, ids: string[]) =>
  db.deleteFrom('binItems').where('kind', '=', kind).where('itemId', 'in', ids).execute();

/** What the page of the bin shows. */
export interface BinAnswer {
  items: {
    kind: string;
    id: string;
    name: string;
    deletedAt: string;
    /** How many days someone can still restore it. Zero when the command is late. */
    daysLeft: number;
    /** Empty for a command on the server, and when nobody knows. */
    userName: string | null;
    app: string | null;
    warning?: BinWarning;
    about?: BinAbout;
  }[];
  total: number;
  pageSize: number;
  daysToRestore: number;
  /** The ones that this person may see, also when there is nothing of that kind. */
  kinds: { id: string; title?: string; titles?: Record<string, string> }[];
}

const pageSize = 50;
const Query = z.object({
  search: Words(200).default(''),
  kind: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});
/** Whether someone saw what the bin says about it first. */
const Restore = z.object({ warned: z.boolean().default(false) });
const Item = z.object({ kind: z.string().max(200), id: z.string().max(200) });

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
}

/** The bin, at `/auth/api/bin`, and the command `bin:clean-up`. */
export function createBin({ db, allow }: Options) {
  const router = Router();
  const kinds = new Map<string, BinKind>();

  const seenBy = (user: User) =>
    [...kinds.values()].filter(
      ({ permission, ownPermission }) =>
        user.may(permission) || (ownPermission !== undefined && user.may(ownPermission)),
    );

  /** Selects what this person may see, restore and delete for good. */
  function visibleTo(user: User) {
    const each = seenBy(user).map(({ id, permission, ownPermission }) => {
      const isOwn =
        ownPermission !== undefined && user.may(ownPermission)
          ? sql`bin_items.owner_id = ${user.id}`
          : sql`false`;
      return sql`(kind = ${id} and (${user.reach(permission, 'binItems.ownerId')} or ${isOwn}))`;
    });
    return each.length ? sql<SqlBool>`(${sql.join(each, sql` or `)})` : sql<SqlBool>`false`;
  }

  router.get('/', allow('signed-in'), async ({ user, query }, response) => {
    const { search, kind, page } = Query.parse(query);
    const words = `%${search.trim().replace(/[\\%_]/g, String.raw`\$&`)}%`;
    const found = db
      .selectFrom('binItems')
      .leftJoin('users', 'users.id', 'userId')
      .where(visibleTo(user))
      .where('binItems.name', 'ilike', words)
      .$if(kind !== undefined, (all) => all.where('kind', '=', kind ?? ''));
    const items = await found
      .select(['kind', 'itemId as id', 'binItems.name', 'binItems.deletedAt', 'app'])
      .select((row) => row.fn.coalesce('users.name', 'userName').as('userName'))
      .select(
        sql<number>`greatest(0, ceil(
          extract(epoch from bin_items.deleted_at + ${daysToRestore} * interval '1 day' - now()) / 86400
        ))::int`.as('daysLeft'),
      )
      .orderBy('binItems.deletedAt', 'desc')
      .orderBy('kind')
      .orderBy('itemId')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    const { total } = await found
      .select((row) => row.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    const shown = await Promise.all(
      items.map(async (item) => ({
        ...{ ...item, deletedAt: item.deletedAt.toISOString() },
        warning: await kinds.get(item.kind)?.warn?.(db, item.id),
        about: await kinds.get(item.kind)?.about?.(db, item.id),
      })),
    );
    response.json({
      items: shown,
      ...{ total: Number(total), pageSize, daysToRestore },
      kinds: seenBy(user).map(({ id, title, titles }) => ({ id, title, titles })),
    } satisfies BinAnswer);
  });

  router.post('/:kind/:id/restore', allow('signed-in'), async (request, response) => {
    const by = byPerson(request);
    const item = Item.parse(request.params);
    const { warned } = Restore.parse(request.body ?? {});
    const { kind, name } = await db.transaction().execute(async (transaction) => {
      const { kind, name: before } = await take(transaction, request.user, item);
      if (!warned && (await kind.warn?.(transaction, item.id))) {
        throw fail(409, 'Something else has this address now.', 'address-taken');
      }
      const name = (await kind.restore(transaction, item.id, by)) ?? before;
      if (!kind.records) {
        const details = { ...about(kind), ...(name !== before && { name: [before, name] }) };
        await recordBy(transaction, by, 'bin.restored', { ...idOf(item), name }, details);
      }
      return { kind, name };
    });
    await kind.afterRestore?.();
    response.json({ name });
  });

  router.delete('/:kind/:id', allow('signed-in'), async (request, response) => {
    const by = byPerson(request);
    const item = Item.parse(request.params);
    const kind = await db.transaction().execute(async (transaction) => {
      const { kind, name } = await take(transaction, request.user, item);
      await kind.erase(transaction, item.id, by);
      if (!kind.records) {
        await recordBy(transaction, by, 'bin.erased', { ...idOf(item), name }, about(kind));
      }
      return kind;
    });
    await kind.afterErase?.(db);
    response.json({ id: item.id });
  });

  /** Takes it out of the bin. Someone who does the same at that moment waits, and then finds nothing. */
  async function take(transaction: Kysely<Database>, user: User, item: z.output<typeof Item>) {
    const found = await transaction
      .deleteFrom('binItems')
      .where('kind', '=', item.kind)
      .where('itemId', '=', item.id)
      .where(visibleTo(user))
      .returning('name')
      .executeTakeFirst();
    const kind = kinds.get(item.kind);
    if (!found || !kind) {
      throw fail(404, 'This is not in the bin any more.', 'not-in-bin');
    }
    return { kind, name: found.name };
  }

  /**
   * Deletes for good what has been here for too long, one by one, so nobody waits long for it. What a
   * plugin put here stays while that plugin does not work. Gives whether everything went well.
   */
  async function cleanUp(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
    const mine = [...kinds.values()].filter(({ hasOwnCommand }) => !hasOwnCommand);
    const isOld = sql<SqlBool>`deleted_at < now() - ${daysToRestore} * interval '1 day'`;
    const counts = new Map<BinKind, number>();
    const failed: string[] = [];
    const next = () =>
      db
        .selectFrom('binItems')
        .select(['kind', 'itemId'])
        .where(
          'kind',
          'in',
          mine.map(({ id }) => id),
        )
        .where(isOld)
        .where(sql<SqlBool>`kind || ' ' || item_id <> all(${failed}::text[])`)
        .orderBy('deletedAt')
        .limit(1)
        .executeTakeFirst();
    for (let item = await next(); item && !signal.aborted; item = await next()) {
      const { kind: id, itemId } = item;
      const kind = mine.find((kind) => kind.id === id);
      try {
        const isDone = await db.transaction().execute(async (transaction) => {
          // Someone can restore it at the last moment.
          const gone = await transaction
            .deleteFrom('binItems')
            .where('kind', '=', id)
            .where('itemId', '=', itemId)
            .where(isOld)
            .returning('itemId')
            .executeTakeFirst();
          if (gone) {
            await kind?.erase(transaction, itemId, nobody);
          }
          return Boolean(gone);
        });
        if (kind && isDone) {
          counts.set(kind, (counts.get(kind) ?? 0) + 1);
        }
      } catch (error) {
        // One problem does not keep the rest. The next time tries it again.
        failed.push(`${id} ${itemId}`);
        log.error(`Could not delete ${id} ${itemId} for good.`, error);
      }
      await pause();
    }
    // Also what an earlier time could not finish.
    for (const { afterErase } of mine) {
      await afterErase?.(db);
    }
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    if (total) {
      const all = [...counts].map(([kind, count]) => ({ ...about(kind), count }));
      await recordBy(db, nobody, 'bin.cleaned', undefined, { counts: all });
    }
    for (const [{ id }, count] of counts) {
      log.log(`Deleted for good: ${count} × ${id}`);
    }
    if (signal.aborted) {
      log.log('Stopped. The next time goes on from here.');
    } else if (!total && !failed.length) {
      log.log('Nothing has been in the bin for too long.');
    }
    return !failed.length;
  }

  return { router, cleanUp, add: (kind: BinKind) => void kinds.set(kind.id, kind) };
}

/** The command does it, so there is no person in the activity log. */
const nobody: By = { user: { may: () => true, reach: () => sql<SqlBool>`true` } };

/** What the activity log needs to name a kind, also after its plugin is gone. */
const about = ({ id, title, titles }: BinKind) => ({
  kind: id,
  ...(title !== undefined && { title, titles }),
});

/** The activity log only takes the IDs of Vocator itself, which a plugin does not have to use. */
const idOf = ({ id }: { id: string }) => (z.uuid().safeParse(id).success ? { id } : {});

/** Between two things, others can use the same tables. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 10));
