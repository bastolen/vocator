import { Router, type RequestHandler } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ContactAction, Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { addEvents, type ContactChanges } from './contact-events.ts';
import { checkOwner, isOneOf, Matching, matching, noContact, TagNames } from './contacts.ts';
import { fail } from './errors.ts';
import { findUser, notAllowed } from './permissions.ts';
import type { PluginRules } from './rule-query.ts';
import { isRunning } from './run-once.ts';
import { recountGone } from './segment-uses.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    bulkChanges: {
      id: Generated<string>;
      userId: string | null;
      change: Change;
      total: Generated<number>;
      changed: Generated<number>;
      address: string | null;
      madeAt: Generated<Date>;
      endedAt: Date | null;
      problem: string | null;
    };
    bulkChangeContacts: { changeId: string; contactId: string };
  }
}

/** Lets contacts start a campaign, and gives how many did. */
type AddToCampaign = (
  db: Kysely<Database>,
  campaign: string,
  who: { contactIds: string[]; userId: string },
) => Promise<number>;

/** Something that a plugin does with many contacts, by `hello:greet`. */
export type ContactActions = Map<string, { permission?: string; run: ContactAction }>;

const Change = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('tags'), add: TagNames.default([]), remove: TagNames.default([]) })
    .refine(({ add, remove }) => add.length + remove.length > 0, 'Choose at least one tag.'),
  z.object({ kind: z.literal('owner'), ownerId: z.uuid().nullable() }),
  z.object({ kind: z.literal('plugin'), action: z.string().max(200) }),
  z.object({ kind: z.literal('campaign'), campaign: z.uuid() }),
  z.object({ kind: z.literal('delete') }),
]);
type Change = z.infer<typeof Change>;

/** Who it is about: the ticked contacts, or everyone in the list. */
export const Target = z.union([z.object({ ids: z.array(z.uuid()).min(1).max(1000) }), Matching]);
/** An export changes nothing, but people also want to know how many contacts it is for. */
const kinds = ['tags', 'owner', 'plugin', 'campaign', 'delete', 'export'] as const;
const Count = z.object({ target: Target, kind: z.enum(kinds) });
const Start = z.object({ target: Target, change: Change });
const Delete = z.object({
  target: Target,
  /** The number that someone saw. With another number now, they have to look again. */
  expected: z.int().min(1),
});
const Id = z.object({ id: z.uuid() });

/**
 * How many contacts go in one transaction, so others never wait long for one of them. A change of no more
 * than this happens right away. A larger one waits for the command `bulk-change:run`.
 */
const batch = 500;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  confirmChanges: RequestHandler;
  rules: PluginRules;
  timeZone: () => Promise<string>;
  /** The default country. */
  country: () => Promise<string | undefined>;
  actions: ContactActions;
  addToCampaign: AddToCampaign;
  /** Looks for duplicates right away, when that is little work. */
  checkFew: () => Promise<void>;
}

type Tools = Pick<Options, 'actions' | 'addToCampaign'>;

const permissionFor = (kind: (typeof kinds)[number]) =>
  ({
    ...{ tags: 'contacts.edit', owner: 'contacts.edit' },
    ...{ plugin: 'contacts.view', campaign: 'contacts.view', delete: 'contacts.delete' },
    export: 'contacts.export',
  })[kind];

/** The contacts that someone chose, and may do this with. Give it a transaction. */
export async function chosen(
  db: Kysely<Database>,
  user: User,
  target: z.infer<typeof Target>,
  permission: string,
  { rules, timeZone, country }: Pick<Options, 'rules' | 'timeZone' | 'country'>,
) {
  const query =
    'ids' in target
      ? db
          .selectFrom('contacts')
          .where('contacts.id', 'in', target.ids)
          .where(user.reach('contacts.view', 'contacts.ownerId'))
      : await matching(db, user, target, rules, timeZone, country);
  // Someone can see contacts that they may not change.
  return query.where(user.reach(permission, 'contacts.ownerId'));
}

/** Changes many contacts at once, at `/auth/api/contacts/bulk`. */
export function createBulkChanges(options: Options) {
  const { db, allow, confirmChanges, checkFew, addToCampaign } = options;
  const router = Router();
  /** Does the next part. Gives whether there is more to do. */
  async function work(id: string) {
    try {
      return await nextBatch(db, id, options);
    } catch (error) {
      console.error('A change of many contacts stopped.', error);
      await db.transaction().execute((transaction) => end(transaction, id, 'failed'));
      return false;
    }
  }

  async function start(
    user: User,
    { target, change }: z.infer<typeof Start>,
    address: string | undefined,
    expected?: number,
  ) {
    const permission = permissionFor(change.kind);
    const { id, total } = await db.transaction().execute(async (transaction) => {
      const query = await chosen(transaction, user, target, permission, options);
      const { id } = await transaction
        .insertInto('bulkChanges')
        .values({ userId: user.id, change: JSON.stringify(change) as never, address })
        .returning('id')
        .executeTakeFirstOrThrow();
      const { numInsertedOrUpdatedRows: total = 0n } = await transaction
        .insertInto('bulkChangeContacts')
        .columns(['changeId', 'contactId'])
        .expression(query.select([sql<string>`${id}::uuid`.as('changeId'), 'contacts.id']))
        .executeTakeFirstOrThrow();
      if (!total) {
        throw noContact();
      }
      if (expected !== undefined && Number(total) !== expected) {
        throw fail(409, 'There are more or fewer contacts now. Look again.', 'bulk-changed');
      }
      await transaction
        .updateTable('bulkChanges')
        .set({ total: Number(total) })
        .where('id', '=', id)
        .execute();
      return { id, total };
    });
    if (total <= batch) {
      while (await work(id)) {
        // The condition does the work.
      }
      await checkFew();
    }
    return statusOf(db, user.id, id);
  }

  /** How many contacts someone may do this with. */
  router.post('/count', allow('contacts.view'), async ({ user, body }, response) => {
    const { target, kind } = Count.parse(body);
    const { total } = await db.transaction().execute(async (transaction) => {
      const query = await chosen(transaction, user, target, permissionFor(kind), options);
      return query.select((row) => row.fn.countAll<string>().as('total')).executeTakeFirstOrThrow();
    });
    response.json({ total: Number(total) });
  });

  router.post('/', allow('contacts.view'), async ({ user, body, ip }, response) => {
    const { target, change } = Start.parse(body);
    // That one has a route of its own, which asks for the password.
    if (change.kind === 'delete' || !user.may(permissionFor(change.kind))) {
      throw notAllowed();
    }
    if (change.kind === 'owner') {
      await checkOwner(db, change.ownerId);
    }
    if (change.kind === 'plugin') {
      const action = options.actions.get(change.action);
      if (!action) {
        throw fail(404, 'This action does not exist.', 'no-action');
      }
      if (action.permission && !user.may(action.permission)) {
        throw notAllowed();
      }
    }
    if (change.kind === 'campaign') {
      if (!user.may('campaigns.run')) {
        throw notAllowed();
      }
      // Says right away that this campaign is not live.
      await addToCampaign(db, change.campaign, { contactIds: [], userId: user.id });
    }
    response.json(await start(user, { target, change }, ip));
  });

  router.post(
    '/delete',
    allow('contacts.delete'),
    confirmChanges,
    async ({ user, body, ip }, response) => {
      const { target, expected } = Delete.parse(body);
      response.json(await start(user, { target, change: { kind: 'delete' } }, ip, expected));
    },
  );

  /** What this person started and still goes on, to show it when they open the page again. */
  router.get('/', allow('contacts.view', { reach: false }), async ({ user }, response) => {
    const busy = await db
      .selectFrom('bulkChanges')
      .select('id')
      .where('userId', '=', user.id)
      .where('endedAt', 'is', null)
      .orderBy('id')
      .execute();
    response.json(await Promise.all(busy.map(({ id }) => statusOf(db, user.id, id))));
  });

  router.get(
    '/:id',
    allow('contacts.view', { reach: false }),
    async ({ user, params }, response) => {
      response.json(await statusOf(db, user.id, Id.parse(params).id));
    },
  );

  /** What is done stays. */
  router.post(
    '/:id/stop',
    allow('contacts.view', { reach: false }),
    async ({ user, params }, response) => {
      const { id } = Id.parse(params);
      await statusOf(db, user.id, id);
      await db.transaction().execute((transaction) => end(transaction, id, 'stopped'));
      response.json(await statusOf(db, user.id, id));
    },
  );

  return {
    router,
    /** The command `bulk-change:run`. All changes take turns, so a small one never waits for a large one. */
    async run(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
      let good = true;
      let some = false;
      while (!signal.aborted) {
        const open = await db
          .selectFrom('bulkChanges')
          .select('id')
          .where('endedAt', 'is', null)
          .orderBy('id')
          .execute();
        if (!open.length) {
          break;
        }
        some = true;
        for (const { id } of open) {
          if (signal.aborted) {
            break;
          }
          if (await work(id)) {
            continue;
          }
          const { total, changed, problem } = await db
            .selectFrom('bulkChanges')
            .select(['total', 'changed', 'problem'])
            .where('id', '=', id)
            .executeTakeFirstOrThrow();
          if (problem === 'failed') {
            good = false;
          }
          log.log(
            `${changed} of ${total} contacts changed${problem ? `, and then it ${problem}` : ''}`,
          );
        }
        // Between two parts, others can change a contact.
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (signal.aborted) {
        log.log('Stopped. The next time goes on from here.');
      } else if (!some) {
        log.log('There was nothing to change.');
      }
      return good;
    },
  };
}

/** Nobody needs to know what someone did here for longer than a day. The timelines have it. */
export const forgetBulkChanges = (db: Kysely<Database>) =>
  db
    .deleteFrom('bulkChanges')
    .where('endedAt', '<', new Date(Date.now() - 24 * 60 * 60 * 1000))
    .execute();

async function statusOf(db: Kysely<Database>, userId: string, id: string) {
  const status = await db
    .selectFrom('bulkChanges')
    .select(['id', 'change', 'total', 'changed', 'endedAt', 'problem'])
    .select((row) =>
      row
        .selectFrom('bulkChangeContacts')
        .select((row) => row.fn.countAll<string>().as('left'))
        .whereRef('changeId', '=', 'bulkChanges.id')
        .as('left'),
    )
    .where('id', '=', id)
    .where('userId', '=', userId)
    .executeTakeFirst();
  if (!status) {
    throw fail(404, 'This change does not exist.', 'no-bulk-change');
  }
  const { change, endedAt, left, ...rest } = status;
  const { kind } = change;
  const ended = endedAt !== null;
  // A small change is busy right away.
  const waiting = !ended && rest.total > batch && !(await isRunning(db, 'bulk-change:run'));
  return { ...rest, kind, done: rest.total - Number(left), ended, waiting };
}

/** Ends a change, and writes down how many contacts were deleted. */
async function end(db: Kysely<Database>, id: string, problem: 'stopped' | 'failed' | null) {
  const ended = await db
    .updateTable('bulkChanges')
    .set({ endedAt: sql`now()`, problem })
    .where('id', '=', id)
    .where('endedAt', 'is', null)
    .returning(['change', 'changed', 'userId', 'address'])
    .executeTakeFirst();
  if (!ended) {
    return;
  }
  await db.deleteFrom('bulkChangeContacts').where('changeId', '=', id).execute();
  const { change, changed, userId, address } = ended;
  if (change.kind !== 'delete' || !changed) {
    return;
  }
  await record(db, {
    ...{ kind: 'contact.deleted', userId: userId ?? undefined, address: address ?? undefined },
    details: { contacts: changed },
  });
}

/** Does the next contacts of a change. Gives whether there is more to do. */
async function nextBatch(
  db: Kysely<Database>,
  id: string,
  tools: Tools,
  tries = 5,
): Promise<boolean> {
  try {
    return await db.transaction().execute(async (transaction) => {
      // This waits for another Vocator that is busy with it, and for someone who stops it.
      const change = await transaction
        .selectFrom('bulkChanges')
        .select(['change', 'total', 'userId', 'endedAt'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!change || change.endedAt) {
        return false;
      }
      // Their role can be another one by now.
      const user = change.userId && (await findUser(transaction, change.userId));
      if (!user) {
        await end(transaction, id, 'stopped');
        return false;
      }
      const { rows } = await sql<{ contactId: string }>`
        delete from bulk_change_contacts where change_id = ${id} and contact_id in (
          select contact_id from bulk_change_contacts where change_id = ${id}
          order by contact_id limit ${batch}
        ) returning contact_id`.execute(transaction);
      const ids = rows.map(({ contactId }) => contactId);
      if (ids.length) {
        const changed = await apply(transaction, { ids, user, ...change }, tools);
        await transaction
          .updateTable('bulkChanges')
          .set((row) => ({ changed: row('changed', '+', changed) }))
          .where('id', '=', id)
          .execute();
      }
      if (ids.length === batch) {
        return true;
      }
      await end(transaction, id, null);
      return false;
    });
  } catch (error) {
    // Two transactions waited for each other, and PostgreSQL ended this one.
    if ((error as { code?: string }).code !== '40P01' || !tries) {
      throw error;
    }
    return nextBatch(db, id, tools, tries - 1);
  }
}

interface Work {
  ids: string[];
  user: User;
  change: Change;
  total: number;
}

/** Changes these contacts and says so in their timelines. Gives how many are different now. */
async function apply(
  db: Kysely<Database>,
  { ids, user, change, total }: Work,
  { actions, addToCampaign }: Tools,
) {
  const { kind } = change;
  const mayChange = db
    .selectFrom('contacts')
    .select(['contacts.id', 'contacts.ownerId'])
    .where('contacts.id', 'in', ids)
    .where(user.reach(permissionFor(kind), 'contacts.ownerId'))
    .orderBy('contacts.id');
  if (kind === 'delete') {
    const contacts = (await mayChange.forUpdate().execute()).map(({ id }) => id);
    if (!contacts.length) {
      return 0;
    }
    await recountGone(db, contacts);
    await db.deleteFrom('contacts').where('id', 'in', contacts).execute();
    return contacts.length;
  }

  // An update of a segment only needs the contact to stay, so it does not wait for this.
  const contacts = await mayChange.forNoKeyUpdate().execute();
  if (!contacts.length) {
    return 0;
  }
  const contactIds = contacts.map(({ id }) => id);
  if (kind === 'plugin') {
    const action = actions.get(change.action);
    if (!action) {
      throw new Error(`Nothing knows the action "${change.action}".`);
    }
    if (action.permission && !user.may(action.permission)) {
      return 0;
    }
    await action.run(db, { contactIds, userId: user.id });
    return contactIds.length;
  }

  if (kind === 'campaign') {
    // Their role can be another one by now.
    if (!user.may('campaigns.run')) {
      return 0;
    }
    return addToCampaign(db, change.campaign, { contactIds, userId: user.id });
  }

  const changed = new Map<string, ContactChanges>();
  if (kind === 'owner') {
    const { ownerId } = change;
    const others = contacts.filter((contact) => contact.ownerId !== ownerId);
    if (!others.length) {
      return 0;
    }
    const known = [...new Set([ownerId, ...others.map((other) => other.ownerId)])];
    const names = new Map(
      (
        await db
          .selectFrom('users')
          .select(['id', 'name'])
          .where(
            'id',
            'in',
            known.filter((id) => id !== null),
          )
          .execute()
      ).map(({ id, name }) => [id, name]),
    );
    // They were deleted since the start.
    if (ownerId && !names.has(ownerId)) {
      throw new Error('The new owner is gone.');
    }
    const nameOf = (id: string | null) => names.get(id ?? '') ?? null;
    await db
      .updateTable('contacts')
      .set({ ownerId, changedAt: sql`now()` })
      .where(
        'id',
        'in',
        others.map(({ id }) => id),
      )
      .execute();
    for (const other of others) {
      changed.set(other.id, { owner: [nameOf(other.ownerId), nameOf(ownerId)] });
    }
  } else {
    for (const { contactId, name, added } of await changeTags(db, contactIds, change)) {
      const tags = changed.get(contactId) ?? {};
      (tags[added ? 'addedTags' : 'removedTags'] ??= []).push(name);
      changed.set(contactId, tags);
    }
    if (!changed.size) {
      return 0;
    }
    await db
      .updateTable('contacts')
      .set({ changedAt: sql`now()` })
      .where('id', 'in', [...changed.keys()])
      .execute();
  }
  await addEvents(
    db,
    [...changed].map(([contactId, details]) => ({
      contactId,
      details: { ...details, ...(total > 1 && { bulk: total }) },
    })),
    { kind: 'contact.changed', userId: user.id },
  );
  return changed.size;
}

/** Gives what is different, with the tags of a contact in the order of the alphabet. */
async function changeTags(
  db: Kysely<Database>,
  ids: string[],
  { add, remove }: { add: string[]; remove: string[] },
) {
  if (add.length) {
    // In one order, so two people who add the same new tags never wait for each other.
    await sql`
      insert into tags (name)
      select distinct on (lower(wanted)) wanted from unnest(${add}::text[]) wanted
      order by lower(wanted)
      on conflict do nothing`.execute(db);
  }
  const { rows } = await sql<{ contactId: string; name: string; added: boolean }>`
    with removed as (
      delete from contact_tags where contact_id = any(${ids}::uuid[])
        and tag_id in (select id from tags where ${isOneOf(remove)})
      returning contact_id, tag_id
    ), added as (
      insert into contact_tags (contact_id, tag_id)
      select contact_id, tags.id from unnest(${ids}::uuid[]) contact_id
      cross join tags where ${isOneOf(add)}
      on conflict do nothing
      returning contact_id, tag_id
    )
    select contact_id, tags.name, added from (
      select *, true as added from added union all select *, false from removed
    ) one join tags on tags.id = tag_id
    order by contact_id, lower(tags.name)`.execute(db);
  return rows;
}
