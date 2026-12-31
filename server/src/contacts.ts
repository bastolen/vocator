import { Router } from 'express';
import { sql, type Kysely, type SelectQueryBuilder, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { changes } from './activity.ts';
import { Email } from './auth.ts';
import { startAddress } from './bounces.ts';
import { byPerson, recordBy, type By } from './by.ts';
import { addEvent, type Change as Changed, type ContactChanges } from './contact-events.ts';
import { readGroups } from './contact-field-groups.ts';
import {
  maySeeSensitive,
  readFields,
  readValues,
  visibleValues,
  type ContactField,
  type FieldTypes,
} from './contact-fields.ts';
import {
  checkChanged,
  comparable,
  duplicatesOf,
  findByRule,
  findByUnique,
  findDuplicates,
  haveOtherIds,
  lockDuplicates,
  readRules,
  type Comparable,
  type PluginWays,
} from './duplicates.ts';
import { Words } from './email-content.ts';
import type { EmailFollowing } from './email-following.ts';
import { fail, isTaken } from './errors.ts';
import { FieldName, type FieldValue } from './field-types.ts';
import { phoneWays } from './fuzzy.ts';
import { mostAlike } from './match-kinds.ts';
import type { ScoreRules } from './point-rules.ts';
import { aboutRules, checkUse } from './rule-access.ts';
import { makeRoom, toCondition, type PluginRules } from './rule-query.ts';
import { Rules } from './rules.ts';
import { byPoints, highestFirst, joinPoints, pointsOfContact, scoreToSort } from './score-rules.ts';
import { readScores } from './scores.ts';
import { recountGone } from './segment-uses.ts';
import { sure } from './sure.ts';
import { setContactable } from './unsubscribing.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactColumns: { userId: string; columns: string[] };
  }
}

const pageSize = 50;
/** Of the contacts that look like the one that someone fills in. */
const mostShown = 5;

/** Nothing in it is the same as empty. */
const Text = (most: number) => Words(most).pipe(z.string().trim());
const orEmpty = <Schema extends z.ZodType<string, string>>(schema: Schema) =>
  z
    .union([z.null(), z.string().regex(/^\s*$/), schema])
    .transform((value) => value?.trim() || null)
    .optional();

export const TagNames = z.array(Text(60).pipe(z.string().min(1))).max(100);

/** What is left out stays as it is. */
export const Change = z.object({
  email: orEmpty(z.string().max(254).pipe(Email)),
  externalId: orEmpty(Text(200)),
  firstName: orEmpty(Text(200)),
  lastName: orEmpty(Text(200)),
  phone: orEmpty(Text(50).pipe(z.string().regex(/\d/))),
  ownerId: z.uuid().nullable().optional(),
  /** Only what is different, so two people can add a tag at the same time. */
  addTags: TagNames.optional(),
  removeTags: TagNames.optional(),
  /** The values of custom fields, by name. `null` empties one, and the others stay. */
  fields: z.record(z.string(), z.unknown()).optional(),
});

/** Who is in the list. */
export const Matching = z.object({
  query: Words(200).default(''),
  anonymous: z.boolean().default(false),
  /** The same rules as those of a segment. */
  rules: Rules.default({ match: 'all', rules: [] }),
  /** Only the contacts that one import added or changed. */
  import: z.object({ id: z.uuid(), only: z.enum(['added', 'changed']).optional() }).optional(),
});
/** Without anything, who did something last is first. */
export const Order = z.object({
  sort: z
    .union([z.enum(['activity', 'added', 'name']), z.templateLiteral(['score:', FieldName])])
    .default('activity'),
  down: z.boolean().default(true),
});
const Search = Matching.extend({
  ...Order.shape,
  page: z.int().min(1).max(1_000_000).default(1),
});

/** What someone filled in and did not save yet. */
const Similar = Change.omit({ ownerId: true, addTags: true, removeTags: true }).extend({
  id: z.uuid().optional(),
});
const Id = z.object({ id: z.uuid() });
const Contactable = z.object({
  way: z.enum(['unsubscribed', 'subscribed', 'blocked', 'unblocked']),
  reason: Text(500).default(''),
});
const Columns = z.object({ columns: z.array(z.string().max(200)).max(200) });

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  fieldTypes: FieldTypes;
  ways: PluginWays;
  rules: PluginRules;
  timeZone: (from?: Kysely<Database>) => Promise<string>;
  /** The default country. */
  country: (from?: Kysely<Database>) => Promise<string | undefined>;
  following: EmailFollowing['current'];
  scores: ScoreRules;
}

/** The routes of contacts, at `/auth/api/contacts`. What someone types is never in an address. */
export function contactsRouter(options: Options) {
  const {
    db,
    allow,
    fieldTypes,
    ways,
    rules: plugins,
    timeZone,
    country,
    following,
    scores,
  } = options;
  const router = Router();

  // Also the number of the page is in here, so this is a POST that changes nothing.
  router.post('/search', allow('contacts.view'), async ({ user, body }, response) => {
    const { sort, down, page, ...wanted } = Search.parse(body);
    const { contacts, total } = await db.transaction().execute(async (transaction) => {
      const found = await matching(transaction, user, wanted, plugins, timeZone, country);
      const scoreId = await scoreToSort(transaction, user, sort);
      if (scoreId) {
        await makeRoom(transaction);
      }
      const listed = joinPoints(found, scoreId)
        .leftJoin('users', 'users.id', 'contacts.ownerId')
        .select(contactColumns)
        .select(tagsOf)
        .select((user.may('scores.view') ? pointsOfContact : sql<null>`null`).as('scores'));
      const onPage = (query: typeof listed) =>
        query
          .limit(pageSize)
          .offset((page - 1) * pageSize)
          .execute();
      // The highest points come right out of an index. The page can also reach who has none.
      const highest = scoreId && down ? await onPage(highestFirst(listed)) : [];
      const contacts =
        highest.length === pageSize ? highest : await onPage(inOrder(listed, { sort, down }));
      return { contacts, total: await count(found) };
    });
    const custom = await readFields(db);
    response.json({
      contacts: contacts.map(({ scores, ...contact }) => ({
        ...withVisible(contact, custom, user),
        ...(user.may('scores.view') && { scores }),
      })),
      ...{ total, pageSize },
      /** The name of the import, for what the list shows. */
      import: wanted.import
        ? ((
            await db
              .selectFrom('contactImports')
              .select('name')
              .where('id', '=', wanted.import.id)
              .executeTakeFirst()
          )?.name ?? null)
        : undefined,
    });
  });

  /** What a filter can be about. */
  router.get('/filters', allow('contacts.view', { reach: false }), async ({ user }, response) => {
    response.json(await aboutRules(db, user, { rules: plugins, following }));
  });

  /** What the screens need to know once. It has nothing about a contact. */
  router.get('/about', allow('contacts.view'), async ({ user }, response) => {
    const owners = await possibleOwners(db).orderBy('users.name').execute();
    const tags = await db
      .selectFrom('tags')
      .select('name')
      .where((row) =>
        row.exists(row.selectFrom('contactTags').whereRef('tagId', '=', 'tags.id').select('tagId')),
      )
      .orderBy((row) => row.fn('lower', ['name']))
      .execute();
    const chosen = await db
      .selectFrom('contactColumns')
      .select('columns')
      .where('userId', '=', user.id)
      .executeTakeFirst();
    const visitor = await db
      .selectFrom('contacts')
      .select('id')
      .where('known', '=', false)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .limit(1)
      .executeTakeFirst();
    response.json({
      owners,
      tags: tags.map(({ name }) => name),
      fields: await readFields(db),
      groups: await readGroups(db),
      maySeeSensitive: user.may('contacts.sensitive'),
      scores: user.may('scores.view') ? await readScores(db) : undefined,
      /** Nothing until someone chooses. */
      columns: chosen?.columns ?? null,
      hasAnonymous: Boolean(visitor),
    });
  });

  router.put('/columns', allow('contacts.view', { reach: false }), async (request, response) => {
    const { columns } = Columns.parse(request.body);
    await db
      .insertInto('contactColumns')
      .values({ userId: request.user.id, columns })
      .onConflict((conflict) => conflict.column('userId').doUpdateSet({ columns }))
      .execute();
    response.json({ columns });
  });

  router.post('/', allow('contacts.edit', { reach: false }), async ({ user, body }, response) => {
    const { addTags = [], removeTags: _, fields: given = {}, ...values } = Change.parse(body);
    // An anonymous contact only comes from a website or a form.
    if (!values.email && !values.externalId) {
      throw notKnown();
    }
    // Someone who only sees some contacts would otherwise lose sight of the new one.
    if (!values.ownerId && user.permissions['contacts.edit'] !== 'all' && !user.admin) {
      values.ownerId = user.id;
    }
    const id = await explain(() =>
      db.transaction().execute(async (transaction) => {
        await lockDuplicates(transaction);
        await checkOwner(transaction, values.ownerId);
        const filled = readValues(await lockFields(transaction), given, user, true, fieldTypes);
        const { id } = await transaction
          .insertInto('contacts')
          .values({
            ...values,
            createdBy: user.id,
            fields: JSON.stringify(withoutEmpty(filled)),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await addTagsTo(transaction, id, addTags);
        await addEvent(transaction, { contactId: id, kind: 'contact.added', userId: user.id });
        await findDuplicates(transaction, [id], ways);
        return id;
      }),
    );
    response.status(201).json({ id });
  });

  // Contacts that may be the same person. By hand, someone always decides themselves, so this warns
  // before they save and refuses nothing. Who the others are is only for people who may see them.
  router.post(
    '/similar',
    allow('contacts.edit', { reach: false }),
    async ({ user, body }, response) => {
      const { id, fields: given = {}, ...values } = Similar.parse(body);
      const found = await db.transaction().execute(async (transaction) => {
        await lockDuplicates(transaction);
        await checkChanged(transaction, ways);
        const { rules, unique, fields: custom } = await readRules(transaction, ways);
        const read = readValues(custom, given, user, false, fieldTypes);
        const old =
          id &&
          (await transaction
            .selectFrom('contacts')
            .select(comparable)
            .where('id', '=', id)
            .where(user.reach('contacts.edit', 'contacts.ownerId'))
            .executeTakeFirst());
        if (id && !old) {
          throw noContact();
        }
        const before = (old || nobody) as Comparable;
        const details = {
          ...{ ...before, ...withoutMissing(values) },
          fields: withoutEmpty({ ...(before.fields as Record<string, FieldValue>), ...read }),
        } as Comparable;
        const changed = [
          ...Object.keys(read),
          ...Object.keys(withoutMissing(values)).map((name) => columnOf[name] ?? name),
        ];
        const used: string[] = [];
        const same = new Map<string, Comparable>();
        for (const { name } of unique) {
          const value = details.fields[name];
          if (value === undefined || !changed.includes(name)) {
            continue;
          }
          const others = await findByUnique(transaction, name, value, details.id);
          if (others.length) {
            used.push(name);
          }
          // A value that this many have says nothing about who someone is.
          if (others.length > mostAlike) {
            continue;
          }
          for (const other of others) {
            if (!haveOtherIds(details, other)) {
              same.set(other.id, other);
            }
          }
        }
        for (const rule of rules) {
          if (rule.sensitive && !maySeeSensitive(user)) {
            continue;
          }
          if (!rule.parts.some(({ name }) => changed.includes(name))) {
            continue;
          }
          for (const other of await findByRule(transaction, rule, details)) {
            same.set(other.id, other);
          }
        }
        // What is in the list already, or what someone called different, is no news.
        const known = id ? await duplicatesOf(transaction, id, true) : [];
        return { used, ids: [...same.keys()].filter((other) => !known.includes(other)) };
      });
      const contacts = found.ids.length
        ? await db
            .selectFrom('contacts')
            .select(['id', 'firstName', 'lastName', 'email', 'externalId'])
            .where('id', 'in', found.ids)
            .where(user.reach('contacts.view', 'contacts.ownerId'))
            .orderBy('id')
            .limit(mostShown)
            .execute()
        : [];
      response.json({ used: found.used, contacts, total: found.ids.length });
    },
  );

  router.get('/:id', allow('contacts.view'), async ({ user, params }, response) => {
    const id = await currentId(db, Id.parse(params).id);
    const contact = await db
      .selectFrom('contacts')
      .leftJoin('users', 'users.id', 'contacts.ownerId')
      .leftJoin('users as maker', 'maker.id', 'contacts.createdBy')
      .select(contactColumns)
      .select(tagsOf)
      .select(['maker.name as createdBy', 'contacts.changedAt'])
      .select(['unsubscribedAt', 'unsubscribedReason', 'unsubscribedCause'])
      .select(['blockedAt', 'blockedReason', 'bouncedAt', 'bouncedReason'])
      .$if(user.may('scores.view'), (query) => query.select('leftOutOfScoresAt'))
      // The email that they unsubscribed with, if it was one.
      .select((row) =>
        row
          .selectFrom('contactEvents')
          .select(sql<string | null>`details #>> '{email,name}'`.as('name'))
          .whereRef('contactId', '=', 'contacts.id')
          .where('kind', '=', 'contact.unsubscribed')
          .where('contacts.unsubscribedAt', 'is not', null)
          .orderBy('at', 'desc')
          .limit(1)
          .as('unsubscribedWith'),
      )
      .select(mayDo(user, 'contacts.edit').as('mayEdit'))
      .select(mayDo(user, 'contacts.delete').as('mayDelete'))
      .where('contacts.id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    if (!contact) {
      throw noContact();
    }
    response.json(withVisible(contact, await readFields(db), user));
  });

  router.patch('/:id', allow('contacts.edit'), async ({ user, params, body }, response) => {
    const id = await currentId(db, Id.parse(params).id);
    const given = Change.parse(body);
    await db
      .transaction()
      .execute((transaction) =>
        changeContact(transaction, id, given, { user, userId: user.id }, { fieldTypes, ways }),
      );
    // Someone who gives a contact to a colleague may not see it any more.
    const visible = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    response.json({ id, visible: Boolean(visible) });
  });

  /** Unsubscribes or blocks someone by hand, or takes that back. */
  router.post('/:id/contactable', allow('contacts.edit'), async (request, response) => {
    const { user } = request;
    const id = await currentId(db, Id.parse(request.params).id);
    const { way, reason } = Contactable.parse(request.body);
    if ((way === 'subscribed' || way === 'blocked') && !reason) {
      throw fail(400, 'Fill in a reason.', 'reason-needed');
    }
    await db.transaction().execute(async (transaction) => {
      const contact = await transaction
        .selectFrom('contacts')
        .select('contacts.id')
        .where('contacts.id', '=', id)
        .where(user.reach('contacts.edit', 'contacts.ownerId'))
        .forUpdate()
        .executeTakeFirst();
      if (!contact) {
        throw noContact();
      }
      const changed = await setContactable(transaction, id, way, {
        ...{ reason, userId: user.id, scores },
      });
      if (!changed || way === 'unsubscribed' || way === 'subscribed') {
        return;
      }
      // Without who it is, because this log stays when someone deletes the contact.
      await recordBy(transaction, byPerson(request), `contact.${way}`, undefined, {});
    });
    response.json({ id });
  });

  router.delete('/:id', allow('contacts.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db
      .transaction()
      .execute((transaction) => deleteContact(transaction, id, byPerson(request)));
    response.json({ id });
  });

  return router;
}

/** Changes what is given, and leaves the rest. Give it a transaction. */
export const changeContact = (
  db: Kysely<Database>,
  id: string,
  { addTags = [], removeTags = [], fields: given = {}, ...values }: z.infer<typeof Change>,
  { user, userId, app }: By,
  { fieldTypes, ways }: Pick<Options, 'fieldTypes' | 'ways'>,
  /** Why it changes, when nobody does it by hand. */
  why: Pick<ContactChanges, 'campaign'> = {},
) =>
  explain(async () => {
    await lockDuplicates(db);
    // Before the contact, in the same order as a change of a field, so they never block each other.
    const custom = await lockFields(db);
    const old = await db
      .selectFrom('contacts')
      .select([...mainFields, 'ownerId', 'fields'])
      .where('id', '=', id)
      .where(user.reach('contacts.edit', 'contacts.ownerId'))
      .forUpdate()
      .executeTakeFirst();
    if (!old) {
      throw noContact();
    }
    const { email, externalId } = { ...old, ...withoutMissing(values) };
    const { ownerId, ...details } = withoutMissing(values);
    // An anonymous contact can stay one, but nobody becomes one.
    if (!email && !externalId && (old.email || old.externalId)) {
      throw notKnown();
    }
    await checkOwner(db, ownerId);
    const filled = readValues(custom, given, user, false, fieldTypes);
    const emptied = Object.keys(filled).filter((name) => filled[name] === null);
    const removedTags = await removeTagsFrom(db, id, removeTags);
    const addedTags = await addTagsTo(db, id, addTags);
    const newOwner = ownerId === undefined ? old.ownerId : ownerId;
    const changed: ContactChanges = {
      ...changedDetails(custom, old, details, filled),
      ...(newOwner !== old.ownerId && {
        owner: [await nameOf(db, old.ownerId), await nameOf(db, newOwner)],
      }),
      ...{ addedTags, removedTags },
    };
    // Other systems ask who changed since a moment, so the same details again are no change.
    if (!isChange(changed)) {
      return;
    }
    await db
      .updateTable('contacts')
      .set({ ...withoutMissing(values), changedAt: sql`now()` })
      // Only what is different, so two people can change another field at the same time.
      .$if(Object.keys(filled).length > 0, (query) =>
        query.set({
          fields: sql<string>`(fields || ${JSON.stringify(withoutEmpty(filled))}::jsonb)
            - ${emptied}::text[]`,
        }),
      )
      .where('id', '=', id)
      .execute();
    await addChange(db, id, changed, userId, { app, ...why });
    await startAddress(db, id);
    await findDuplicates(db, [id], ways);
  });

/**
 * Deletes a contact for good. Nothing about the person stays, so the activity log only says how many.
 * Give it a transaction.
 */
export async function deleteContact(db: Kysely<Database>, id: string, by: By) {
  await recountGone(db, [id]);
  const deleted = await db
    .deleteFrom('contacts')
    .where('id', '=', id)
    .where(by.user.reach('contacts.delete', 'contacts.ownerId'))
    .returning('id')
    .executeTakeFirst();
  if (!deleted) {
    throw noContact();
  }
  await recordBy(db, by, 'contact.deleted', undefined, { contacts: 1 });
}

/**
 * Everything that a contact does themselves goes through here, such as opening an email. A change by a
 * colleague is no activity. Within a minute nothing is saved again, because a visitor who looks at ten
 * pages would otherwise change the contact ten times.
 */
export async function contactWasActive(db: Kysely<Database>, id: string, at = new Date()) {
  const contactId = await currentId(db, id);
  await db
    .updateTable('contacts')
    .set({ activeAt: at })
    .where('id', '=', contactId)
    .where((row) =>
      row.or([row('activeAt', 'is', null), row('activeAt', '<', new Date(at.getTime() - 60_000))]),
    )
    .execute();
}

/** The contacts in the list that someone may see. Give it a transaction. */
export async function matching(
  db: Kysely<Database>,
  user: User,
  { query, anonymous, rules, import: imported }: z.infer<typeof Matching>,
  plugins: PluginRules,
  timeZone: (from?: Kysely<Database>) => Promise<string>,
  /** For phone numbers without a country code. */
  country: (from?: Kysely<Database>) => Promise<string | undefined>,
) {
  let found = db.selectFrom('contacts').where(user.reach('contacts.view', 'contacts.ownerId'));
  if (!anonymous) {
    found = found.where('known', '=', true);
  }
  if (imported) {
    found = found.where('contacts.id', 'in', (row) =>
      row
        .selectFrom('contactEvents')
        .select('contactId')
        .where(sql<boolean>`details #>> '{import,id}' = ${imported.id}`)
        // Not who only joined a segment.
        .where('kind', 'like', 'contact.%')
        .$if(imported.only !== undefined, (query) =>
          query.where('kind', '=', `contact.${sure(imported.only)}`),
        ),
    );
  }
  for (const words of wordsOf(query, await country(db))) {
    found = found.where((row) =>
      row.or(
        words.flatMap((word) => {
          const wanted = sql<string>`search_text(${pattern(word)})`;
          return [row('search', 'like', wanted), row('fieldsSearch', 'like', wanted)];
        }),
      ),
    );
  }
  if (!rules.rules.length) {
    return found;
  }
  const subjects = await checkUse(db, rules, user, plugins);
  await makeRoom(db);
  return found.where(
    toCondition(rules, subjects, plugins, await timeZone(db), new Date(), { everyone: true }),
  );
}

/** Puts contacts in the order of the list. For a score, `joinPoints` comes first. */
export const inOrder = <Tables, From extends keyof Tables, Row>(
  contacts: SelectQueryBuilder<Tables, From, Row>,
  { sort, down }: z.infer<typeof Order>,
) =>
  contacts
    // The least active first is the other way round, so it starts with who never did anything.
    .$if(sort === 'activity', (query) =>
      query.orderBy(sql.ref('contacts.activeAt'), (order) =>
        down ? order.desc().nullsLast() : order.asc().nullsFirst(),
      ),
    )
    .$if(sort === 'name', (query) =>
      query.orderBy(sql.ref('contacts.sortName'), (order) =>
        (down ? order.desc() : order.asc()).nullsLast(),
      ),
    )
    // Whoever has no scores is always at the end.
    .$if(sort.startsWith('score:'), (query) =>
      query.orderBy(byPoints, (order) => (down ? order.desc() : order.asc()).nullsLast()),
    )
    // The id is in the order in which contacts were added.
    .orderBy(sql.ref('contacts.id'), down ? 'desc' : 'asc');

async function count(contacts: SelectQueryBuilder<Database, 'contacts', object>) {
  const { total } = await contacts
    .select((row) => row.fn.countAll<string>().as('total'))
    .executeTakeFirstOrThrow();
  return Number(total);
}

/** What people see of a contact. It needs a join with `users`. */
export const contactColumns = [
  'contacts.id',
  'contacts.email',
  'contacts.externalId',
  'contacts.firstName',
  'contacts.lastName',
  'contacts.phone',
  'contacts.ownerId',
  'users.name as owner',
  'contacts.createdAt',
  'contacts.activeAt',
  'contacts.fields',
] as const;

export const tagsOf = sql<string[]>`array(
  select tags.name from contact_tags join tags on tags.id = tag_id
  where contact_id = contacts.id order by lower(tags.name)
)`.as('tags');

/** A field cannot change or go away until the values are saved. */
export async function lockFields(db: Kysely<Database>) {
  await sql`lock table contact_fields in share mode`.execute(db);
  return readFields(db);
}

export const withoutEmpty = (values: Record<string, FieldValue | null>) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));

export const withVisible = <Contact extends { fields: Record<string, unknown> }>(
  contact: Contact,
  fields: Awaited<ReturnType<typeof readFields>>,
  user: User,
) => ({
  ...contact,
  fields: visibleValues(fields, contact.fields as Record<string, FieldValue>, user),
});

/** Whether someone may do this with the contact in the row. Without an owner, it is of nobody. */
export const mayDo = (user: User, permission: string) =>
  sql<boolean>`coalesce(${user.reach(permission, 'contacts.ownerId')}, false)`;

/**
 * What a contact has to have, in any order. Each is a list of ways to write it: a phone number is also
 * found by its digits.
 */
export function wordsOf(query: string, country?: string) {
  const digits = phoneWays(query, country);
  if (digits.length) {
    return [[query.trim(), ...digits]];
  }
  return query
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => [word]);
}

const pattern = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`;

export const isOneOf = (names: string[]) =>
  sql<SqlBool>`lower(name) in (select lower(wanted) from unnest(${names}::text[]) wanted)`;

export const mainFields = ['email', 'externalId', 'firstName', 'lastName', 'phone'] as const;
type Main = Record<(typeof mainFields)[number], string | null>;

const pick = (values: Main) =>
  Object.fromEntries(mainFields.map((name) => [name, values[name]])) as Main;

/** What is different in the main and the custom fields. */
export const changedDetails = (
  custom: ContactField[],
  old: Main & { fields: object },
  details: Partial<Main>,
  filled: Record<string, FieldValue | null>,
): ContactChanges => ({
  main: changes(pick(old), pick({ ...old, ...details })) as Record<string, Changed<string>>,
  fields: changedFields(custom, old.fields as Record<string, FieldValue>, filled),
});

const isChange = (changed: ContactChanges) =>
  Object.values(changed).some((part) => Object.keys(part).length);

/** Adds a change to the timeline. Saving the same details again is nothing that happened. */
export async function addChange(
  db: Kysely<Database>,
  contactId: string,
  changed: ContactChanges,
  userId?: string,
  /** Why it changed, when nobody did it by hand. */
  why: Pick<ContactChanges, 'match' | 'plugin' | 'import' | 'app' | 'form' | 'campaign'> = {},
) {
  if (!isChange(changed)) {
    return;
  }
  const details = { ...changed, ...why };
  await addEvent(db, { contactId, kind: 'contact.changed', userId, details });
}

/** What is different in the custom fields. Of a sensitive one, only that it changed. */
function changedFields(
  fields: ContactField[],
  before: Record<string, FieldValue>,
  after: Record<string, FieldValue | null>,
): ContactChanges['fields'] {
  return Object.fromEntries(
    fields.flatMap(({ name, sensitive }) => {
      if (after[name] === undefined) {
        return [];
      }
      const change: Changed = [before[name] ?? null, after[name]];
      if (JSON.stringify(change[0]) === JSON.stringify(change[1])) {
        return [];
      }
      return [[name, sensitive ? null : change]];
    }),
  );
}

/** How people call a contact, such as in the timeline of another one. */
export const titleOf = (contact: {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  externalId: string | null;
}) =>
  [contact.firstName, contact.lastName].filter(Boolean).join(' ') ||
  contact.email ||
  contact.externalId ||
  '';

export async function nameOf(db: Kysely<Database>, userId: string | null) {
  if (!userId) {
    return null;
  }
  const user = await db
    .selectFrom('users')
    .select('name')
    .where('id', '=', userId)
    .executeTakeFirst();
  return user?.name ?? null;
}

/** The names of these tags, in the order of the alphabet. */
async function namesOfTags(db: Kysely<Database>, tags: { tagId: string }[]) {
  if (!tags.length) {
    return [];
  }
  const ids = tags.map(({ tagId }) => tagId);
  const named = await db
    .selectFrom('tags')
    .select('name')
    .where('id', 'in', ids)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  return named.map(({ name }) => name);
}

/** Gives the names of the tags that the contact had. */
export async function removeTagsFrom(db: Kysely<Database>, contactId: string, names: string[]) {
  if (!names.length) {
    return [];
  }
  const removed = await db
    .deleteFrom('contactTags')
    .where('contactId', '=', contactId)
    .where('tagId', 'in', (row) => row.selectFrom('tags').select('id').where(isOneOf(names)))
    .returning('tagId')
    .execute();
  return namesOfTags(db, removed);
}

/**
 * Uses a tag that is there already, also when it has other capitals. Gives the names of the tags that
 * the contact did not have yet.
 */
export async function addTagsTo(db: Kysely<Database>, contactId: string, names: string[]) {
  if (!names.length) {
    return [];
  }
  // In one order, so two people who add the same new tags never wait for each other.
  await sql`
    insert into tags (name)
    select distinct on (lower(wanted)) wanted from unnest(${names}::text[]) wanted
    order by lower(wanted)
    on conflict do nothing`.execute(db);
  const added = await db
    .insertInto('contactTags')
    .columns(['contactId', 'tagId'])
    .expression((row) =>
      row
        .selectFrom('tags')
        .select([sql<string>`${contactId}::uuid`.as('contactId'), 'id as tagId'])
        .where(isOneOf(names)),
    )
    .onConflict((conflict) => conflict.doNothing())
    .returning('tagId')
    .execute();
  return namesOfTags(db, added);
}

/** Colleagues who can sign in, and whose role lets them see contacts. */
export const possibleOwners = (db: Kysely<Database>) =>
  db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name'])
    .where('active', '=', true)
    .where(sql<SqlBool>`(admin or permissions ? 'contacts.view')`);

export async function checkOwner(db: Kysely<Database>, ownerId?: string | null) {
  if (!ownerId) {
    return;
  }
  const owner = await possibleOwners(db).where('users.id', '=', ownerId).executeTakeFirst();
  if (!owner) {
    throw fail(400, 'This person cannot be an owner.', 'no-owner');
  }
}

export const withoutMissing = <Values extends object>(values: Values) =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as Partial<Values>;

/** Says which field another contact has already. */
export async function explain<Result>(work: () => Promise<Result>) {
  try {
    return await work();
  } catch (error) {
    if (!isTaken(error)) {
      throw error;
    }
    if ((error as { constraint?: string }).constraint === 'contacts_external_id_key') {
      throw fail(409, 'Another contact has this external ID.', 'external-id-taken');
    }
    throw fail(409, 'Another contact has this email address.', 'contact-email-taken');
  }
}

/** The names of the main fields in a duplicate rule. */
const columnOf: Record<string, string> = {
  ...{ firstName: 'first_name', lastName: 'last_name', externalId: 'external_id' },
};

/** Before someone fills in anything. No contact has this id. */
export const nobody: Comparable = {
  ...{ id: '00000000-0000-0000-0000-000000000000', email: null, externalId: null },
  ...{ firstName: null, lastName: null, phone: null, fields: {} },
};

/** The id of a contact now. When it was merged into another one, that is the id of the other. */
export async function currentId(db: Kysely<Database>, id: string) {
  const merged = await db
    .selectFrom('mergedContacts')
    .select('contactId')
    .where('oldId', '=', id)
    .executeTakeFirst();
  return merged?.contactId ?? id;
}

export const noContact = () => fail(404, 'This contact does not exist.', 'no-contact');
export const notKnown = () =>
  fail(400, 'A contact needs an email address or an external ID.', 'contact-not-known');
