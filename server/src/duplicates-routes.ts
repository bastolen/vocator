import { Router } from 'express';
import { sql, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { byPerson, recordBy, type By } from './by.ts';
import { addEvent } from './contact-events.ts';
import { maySeeSensitive, readFields } from './contact-fields.ts';
import { contactColumns, mayDo, tagsOf, withVisible } from './contacts.ts';
import {
  areSame,
  comparable,
  comparableFields,
  forgetEmptyPairs,
  forgetRule,
  keysOf,
  lockDuplicates,
  mostWithKey,
  prepare,
  type Comparable,
  type PluginWays,
  type Rule,
} from './duplicates.ts';
import { fail } from './errors.ts';
import { mostAlike, mostFields, type RuleField } from './match-kinds.ts';
import { notAllowed } from './permissions.ts';
import { isRunning } from './run-once.ts';
import { sure } from './sure.ts';

export const RuleShape = z.object({
  fields: z
    .array(
      z.object({
        name: z.string().max(100),
        match: z.string().max(200),
        emptyIsSame: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(mostFields)
    .refine((fields) => new Set(fields.map(({ name }) => name)).size === fields.length),
  action: z.enum(['show', 'update']),
});
export type RuleShape = z.infer<typeof RuleShape>;
const Id = z.object({ id: z.uuid() });
const Order = z.object({ ids: z.array(z.uuid()).max(1000) });
const Search = z.object({
  page: z.int().min(1).max(1_000_000).default(1),
  /** Only those of one contact. */
  contactId: z.uuid().optional(),
});
const Pair = z.object({ ids: z.tuple([z.uuid(), z.uuid()]), different: z.boolean() });

const pageSize = 20;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  ways: PluginWays;
  /** Of phone numbers without a country code, when the contact has no country. */
  country: () => Promise<string | undefined>;
  /** Looks for duplicates right away, when that is little work. */
  checkFew: () => Promise<void>;
}

/** The routes of duplicate rules and possible duplicates, at `/auth/api/duplicates`. */
export function duplicatesRouter({ db, allow, ways, country, checkFew }: Options) {
  const router = Router();
  const parts = { ways, country };

  router.get('/rules', allow('duplicates.view'), async (_request, response) => {
    const custom = await readFields(db);
    const rules = await db
      .selectFrom('duplicateRules')
      .select(['id', 'fields', 'action', 'checked'])
      .orderBy('position')
      .orderBy('id')
      .execute();
    response.json({
      rules: rules.map((rule) => ({ ...rule, works: Boolean(prepare(rule.fields, custom, ways)) })),
      fields: custom,
      // Otherwise a rule that is not checked yet waits for the command.
      checking: await isRunning(db, 'duplicate:find'),
    });
  });

  router.post('/rules', allow('duplicates.edit'), async (request, response) => {
    const rule = RuleShape.parse(request.body);
    const id = await db
      .transaction()
      .execute((transaction) => addRule(transaction, rule, byPerson(request), parts));
    await checkFew();
    response.status(201).json({ id });
  });

  router.put('/rules/order', allow('duplicates.edit'), async (request, response) => {
    const { ids } = Order.parse(request.body);
    await orderRules(db, ids);
    response.json({ ids });
  });

  router.post('/rules/try', allow('duplicates.edit'), async ({ user, body }, response) => {
    const rule = RuleShape.parse(body);
    await checkRule(db, rule, user, ways);
    const { pairs, ...result } = await tryRule(
      db,
      sure(prepare(rule.fields, await readFields(db), ways, await country())),
    );
    const ids = pairs.flat();
    const visible =
      ids.length && user.may('contacts.view')
        ? await db
            .selectFrom('contacts')
            .select(['id', 'firstName', 'lastName', 'email', 'externalId'])
            .where('id', 'in', ids)
            .where(user.reach('contacts.view', 'contacts.ownerId'))
            .execute()
        : [];
    const byId = new Map(visible.map((contact) => [contact.id, contact]));
    response.json({
      ...result,
      examples: pairs
        .map((pair) => pair.flatMap((id) => byId.get(id) ?? []))
        .filter((pair) => pair.length === 2)
        .slice(0, 3),
    });
  });

  router.patch('/rules/:id', allow('duplicates.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const rule = RuleShape.parse(request.body);
    await db
      .transaction()
      .execute((transaction) => changeRule(transaction, id, rule, byPerson(request), parts));
    await checkFew();
    response.json({ id });
  });

  router.delete('/rules/:id', allow('duplicates.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute((transaction) => deleteRule(transaction, id, byPerson(request)));
    response.json({ id });
  });

  // A POST that changes nothing, like the search for contacts.
  router.post('/search', allow('contacts.view'), async ({ user, body }, response) => {
    const { page, contactId } = Search.parse(body);
    const custom = await readFields(db);
    const rules = await db.selectFrom('duplicateRules').select(['id', 'fields']).execute();
    const hidden = hiddenReasons(custom, rules, user);
    const mine = (id: 'contactId' | 'otherId') =>
      sql<SqlBool>`exists (
        select from contacts where contacts.id = ${sql.ref(`possibleDuplicates.${id}`)}
          and ${user.reach('contacts.view', 'contacts.ownerId')}
      )`;
    const found = db
      .selectFrom('possibleDuplicates')
      .where('different', '=', false)
      .where(sql<SqlBool>`not (reasons <@ ${hidden}::text[])`)
      .where(mine('contactId'))
      .where(mine('otherId'))
      .$if(contactId !== undefined, (query) =>
        query.where((row) =>
          row.or([row('contactId', '=', sure(contactId)), row('otherId', '=', sure(contactId))]),
        ),
      );
    const pairs = await found
      .select(['contactId', 'otherId', 'reasons'])
      .orderBy('foundAt', 'desc')
      .orderBy('contactId', 'desc')
      .orderBy('otherId', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    const { total } = await found
      .select((row) => row.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    const ids = [...new Set(pairs.flatMap(({ contactId, otherId }) => [contactId, otherId]))];
    const contacts = ids.length
      ? await db
          .selectFrom('contacts')
          .leftJoin('users', 'users.id', 'contacts.ownerId')
          .select(contactColumns)
          .select(tagsOf)
          .select(
            sql<boolean>`coalesce(${user.reach('contacts.edit', 'contacts.ownerId')}, false)`.as(
              'mayEdit',
            ),
          )
          .select(mayDo(user, 'contacts.delete').as('mayDelete'))
          .where('contacts.id', 'in', ids)
          .where(user.reach('contacts.view', 'contacts.ownerId'))
          .execute()
      : [];
    const byId = new Map(
      contacts.map((contact) => [contact.id, withVisible(contact, custom, user)]),
    );
    response.json({
      // Someone can delete one of the two in the meantime.
      pairs: pairs.flatMap(({ contactId, otherId, reasons }) => {
        const [one, other] = [byId.get(contactId), byId.get(otherId)];
        if (!one || !other) {
          return [];
        }
        const shown = reasons.filter((reason) => !hidden.includes(reason));
        return {
          contacts: [one, other],
          reasons: shown.flatMap((reason) => explain(reason, rules)),
        };
      }),
      total: Number(total),
      pageSize,
    });
  });

  /** Someone says that two contacts are different, or takes that back. */
  router.put('/different', allow('contacts.edit'), async ({ user, body }, response) => {
    const { ids, different } = Pair.parse(body);
    await db.transaction().execute(async (transaction) => {
      await lockDuplicates(transaction);
      const mine = await transaction
        .selectFrom('contacts')
        .select('id')
        .where('id', 'in', ids)
        .where(user.reach('contacts.edit', 'contacts.ownerId'))
        .execute();
      if (mine.length !== 2) {
        throw noPair();
      }
      const [contactId, otherId] = ids.toSorted();
      const pair = await transaction
        .selectFrom('possibleDuplicates')
        .select('different')
        .where('contactId', '=', sure(contactId))
        .where('otherId', '=', sure(otherId))
        .executeTakeFirst();
      if (!pair) {
        throw noPair();
      }
      if (pair.different === different) {
        return;
      }
      await transaction
        .updateTable('possibleDuplicates')
        .set({ different })
        .where('contactId', '=', sure(contactId))
        .where('otherId', '=', sure(otherId))
        .execute();
      for (const [id, otherId] of [ids, ids.toReversed()] as [string, string][]) {
        await addEvent(transaction, {
          ...{ contactId: id, kind: 'contact.different', userId: user.id },
          details: { different, otherId },
        });
      }
      await forgetEmptyPairs(transaction);
    });
    response.json({ ids, different });
  });

  return router;
}

type Parts = Pick<Options, 'ways' | 'country'>;

/** Makes a duplicate rule after the others, and gives its ID. Give it a transaction. */
export async function addRule(db: Kysely<Database>, rule: RuleShape, by: By, parts: Parts) {
  await lockDuplicates(db);
  const name = await checkRule(db, rule, by.user, parts.ways);
  const { id } = await db
    .insertInto('duplicateRules')
    .values({
      ...{ action: rule.action, fields: JSON.stringify(rule.fields), checkedUntil: null },
      country: await countryFor(rule, parts),
      position: sql<number>`(select coalesce(max(position), 0) + 1 from duplicate_rules)`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await recordBy(db, by, 'duplicates.made', { id, name });
  return id;
}

/** What is left out stays. Give it a transaction. */
export async function changeRule(
  db: Kysely<Database>,
  id: string,
  change: Partial<RuleShape>,
  by: By,
  parts: Parts,
) {
  await lockDuplicates(db);
  const old = await db
    .selectFrom('duplicateRules')
    .select(['fields', 'action'])
    .where('id', '=', id)
    .executeTakeFirst();
  if (!old) {
    throw noRule();
  }
  const rule = { fields: change.fields ?? old.fields, action: change.action ?? old.action };
  const name = await checkRule(db, rule, by.user, parts.ways);
  const isSame = JSON.stringify(sorted(old.fields)) === JSON.stringify(sorted(rule.fields));
  await db
    .updateTable('duplicateRules')
    .set({
      action: rule.action,
      fields: JSON.stringify(rule.fields),
      country: await countryFor(rule, parts),
    })
    .$if(!isSame, (query) => query.set({ checked: false, checkedUntil: null }))
    .where('id', '=', id)
    .execute();
  if (!isSame) {
    await forgetRule(db, id);
  }
  await recordBy(db, by, 'duplicates.changed', { id, name });
}

/** Give it a transaction. */
export async function deleteRule(db: Kysely<Database>, id: string, by: By) {
  await lockDuplicates(db);
  const deleted = await db
    .deleteFrom('duplicateRules')
    .where('id', '=', id)
    .returning('fields')
    .executeTakeFirst();
  if (!deleted) {
    throw noRule();
  }
  await forgetRule(db, id);
  await recordBy(db, by, 'duplicates.deleted', { id, name: await nameOf(db, deleted.fields) });
}

/** The first one that matches decides. */
export const orderRules = (db: Kysely<Database>, ids: string[]) =>
  sql`
    update duplicate_rules set position = wanted.position
    from unnest(${ids}::uuid[]) with ordinality wanted(id, position)
    where duplicate_rules.id = wanted.id`.execute(db);

/** Only a rule that compares phone numbers has to start again when the country changes. */
const countryFor = async ({ fields }: RuleShape, { country }: Parts) =>
  (fields.some(({ match }) => match === 'phone') && (await country())) || null;

/** Refuses a rule that cannot work, and gives its name for the activity log. */
async function checkRule(
  db: Kysely<Database>,
  { fields, action }: RuleShape,
  user: Pick<User, 'may'>,
  ways: PluginWays,
) {
  const rule = prepare(fields, await readFields(db), ways);
  if (!rule) {
    throw fail(400, 'A field cannot be compared in this way.', 'duplicate-field');
  }
  if (rule.sensitive && !maySeeSensitive(user)) {
    throw notAllowed();
  }
  if (fields.every(({ emptyIsSame }) => emptyIsSame)) {
    throw fail(400, 'At least one field has to be filled in.', 'duplicate-all-empty');
  }
  // Two different people can look alike.
  if (action === 'update' && fields.some(({ match }) => match !== 'exact')) {
    throw fail(400, 'A rule with a fuzzy field only shows duplicates.', 'duplicate-fuzzy-update');
  }
  return nameOf(db, fields);
}

const mainTitles: Record<string, string> = {
  ...{ first_name: 'First name', last_name: 'Last name', email: 'Email', phone: 'Phone' },
};

/** Such as "First name + Last name". */
async function nameOf(db: Kysely<Database>, fields: RuleField[]) {
  const custom = await readFields(db);
  return fields
    .map(({ name }) => mainTitles[name] ?? custom.find((one) => one.name === name)?.title ?? name)
    .join(' + ');
}

const sorted = (fields: RuleField[]) =>
  fields
    .map(({ name, match, emptyIsSame }) => [name, match, emptyIsSame] as const)
    .toSorted(([one], [other]) => (one < other ? -1 : 1));

interface SavedFields {
  id: string;
  fields: RuleField[];
}

/** That two people have the same value in a sensitive field also says something about it. */
export function hiddenReasons(
  custom: Awaited<ReturnType<typeof readFields>>,
  rules: SavedFields[],
  user: Pick<User, 'may'>,
) {
  if (maySeeSensitive(user)) {
    return [];
  }
  const secret = comparableFields(custom)
    .filter(({ sensitive }) => sensitive)
    .map(({ name }) => name);
  return [
    ...secret.map((name) => `unique:${name}`),
    ...rules
      .filter(({ fields }) => fields.some(({ name }) => secret.includes(name)))
      .map(({ id }) => `rule:${id}`),
  ];
}

/** Why two contacts are in the list, as the fields that are the same. */
export function explain(reason: string, rules: SavedFields[]) {
  const [kind, about] = reason.split(':');
  if (kind === 'rule') {
    const rule = rules.find(({ id }) => id === about);
    return rule ? [{ kind, fields: rule.fields.map(({ name, match }) => ({ name, match })) }] : [];
  }
  const name = kind === 'unique' ? sure(about) : kind === 'externalId' ? 'external_id' : 'email';
  return [{ kind, fields: [{ name, match: 'exact' }] }];
}

const mostTried = 50_000;
const triedAtOnce = 2000;

/** What a rule would find, without saving anything. With many contacts, only the newest count. */
async function tryRule(db: Kysely<Database>, rule: Rule) {
  const contacts = new Map<string, Comparable>();
  const byKey = new Map<string, string[]>();
  const keys = new Map<string, string[]>();
  let last: string | undefined;
  while (contacts.size < mostTried) {
    const next = (await db
      .selectFrom('contacts')
      .select(comparable)
      .where('known', '=', true)
      .$if(last !== undefined, (query) => query.where('id', '<', sure(last)))
      .orderBy('id', 'desc')
      .limit(triedAtOnce)
      .execute()) as Comparable[];
    for (const contact of next) {
      contacts.set(contact.id, contact);
      const own = keysOf(rule, contact).map((key) => key.toString('base64'));
      keys.set(contact.id, own);
      for (const key of own) {
        const same = byKey.get(key);
        if (same) {
          same.push(contact.id);
        } else {
          byKey.set(key, [contact.id]);
        }
      }
    }
    last = next.at(-1)?.id;
    if (next.length < triedAtOnce) {
      break;
    }
  }

  let done = 0;
  const same = new Map<string, string[]>();
  for (const [id, contact] of contacts) {
    // So Vocator can also answer others in the meantime.
    if (++done % 500 === 0) {
      await new Promise(setImmediate);
    }
    const near = new Set(
      sure(keys.get(id)).flatMap((key) => {
        const others = sure(byKey.get(key));
        return others.length > mostWithKey ? [] : others;
      }),
    );
    near.delete(id);
    const found: string[] = [];
    for (const other of near) {
      if (areSame(rule, contact, sure(contacts.get(other)))) {
        found.push(other);
      }
      if (found.length > mostAlike) {
        break;
      }
    }
    if (found.length) {
      same.set(id, found);
    }
  }
  const isCrowded = (id: string) => sure(same.get(id)).length > mostAlike;
  let matches = 0;
  let leftOut = 0;
  const pairs: [string, string][] = [];
  for (const [id, found] of same) {
    const shown = isCrowded(id) ? [] : found.filter((other) => !isCrowded(other));
    if (shown.length) {
      matches++;
    } else {
      leftOut++;
    }
    for (const other of shown) {
      if (id < other && pairs.length < 100) {
        pairs.push([id, other]);
      }
    }
  }
  const { total } = await db
    .selectFrom('contacts')
    .select((row) => row.fn.countAll<string>().as('total'))
    .where('known', '=', true)
    .executeTakeFirstOrThrow();
  return { matches, leftOut, tried: contacts.size, total: Number(total), pairs };
}

export const noRule = () => fail(404, 'This rule does not exist.', 'no-duplicate-rule');
const noPair = () => fail(404, 'These contacts are no longer in the list.', 'no-duplicate-pair');
