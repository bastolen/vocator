import { createHash } from 'node:crypto';

import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { readFields, type ContactField } from './contact-fields.ts';
import type { FieldType, FieldValue } from './field-types.ts';
import { isCountry, simplify } from './fuzzy.ts';
import { fuzzyOf, mainFields, mostAlike, type FuzzyKind, type RuleField } from './match-kinds.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    duplicateRules: {
      id: Generated<string>;
      position: number;
      fields: ColumnType<RuleField[], string, string>;
      action: RuleAction;
      checkedUntil: string | null;
      checked: Generated<boolean>;
      /** The default country that its keys were made with. */
      country: Generated<string | null>;
    };
    contactMatchKeys: { ruleId: string; key: Buffer; contactId: string };
    possibleDuplicates: {
      /** The lowest id of the two. */
      contactId: string;
      otherId: string;
      reasons: string[];
      different: Generated<boolean>;
      foundAt: Generated<Date>;
    };
    contactsToCheck: { contactId: string; since: Generated<Date> };
  }
}

/** `update` changes the contact that is there. `show` adds another one, and shows both. */
export type RuleAction = 'show' | 'update';

/**
 * How a plugin compares two texts. Comparing everyone with everyone takes too long, so it also makes
 * keys of a text. Only contacts with a key in common are compared.
 */
export interface Way {
  keys(text: string): string[];
  same(one: string, other: string): boolean;
}

/** The ways to compare of the plugins that run now, such as `hello:vowels`. */
export type PluginWays = Map<string, Way & { types: FieldType[] }>;

/**
 * When more contacts than this have a key in common, it is not used to find them. Otherwise everyone
 * with the same key of a plugin would be compared with everyone else.
 */
export const mostWithKey = 500;

/** What a rule looks at. */
export interface Comparable {
  id: string;
  externalId: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  fields: Record<string, unknown>;
}

interface Part {
  name: string;
  type: FieldType;
  emptyIsSame: boolean;
  /** What has to be the same of a fuzzy field. */
  simple?: (text: string, country?: string) => string;
  /** For a field that a plugin compares. Without this and `simple`, it has to be exact. */
  way?: Way;
}

/** A rule that is ready to use. */
export interface Rule {
  parts: Part[];
  /** The parts that the keys are made of. The others are compared after that. */
  inKeys: Part[];
  /** For the phone numbers of contacts without a country. */
  country?: string;
}

export interface SavedRule extends Rule {
  id: string;
  action: RuleAction;
  /** Whether one of its fields is only for people who may see sensitive fields. */
  sensitive: boolean;
}

const isMain = (name: string) => mainFields.find((field) => field.name === name);

/** The names and types of the fields that a rule can use. */
export const comparableFields = (fields: ContactField[]) => [
  ...mainFields.map(({ name, type }) => ({ name, type: type as FieldType, sensitive: false })),
  ...fields.map(({ name, type, sensitive }) => ({ name, type, sensitive })),
];

/** Gives nothing when a field is gone, or when the plugin that compares it does not run. */
export function prepare(
  wanted: RuleField[],
  fields: ContactField[],
  ways: PluginWays,
  country?: string | null,
): (Rule & { sensitive: boolean }) | undefined {
  const known = comparableFields(fields);
  const parts: Part[] = [];
  let sensitive = false;
  for (const { name, match, emptyIsSame } of wanted) {
    const field = known.find((field) => field.name === name);
    if (!field) {
      return;
    }
    sensitive ||= field.sensitive;
    const part = { name, type: field.type, emptyIsSame };
    if (match === 'exact') {
      parts.push(part);
    } else if (match === fuzzyOf(field.type)) {
      parts.push({ ...part, simple: simplify[match as FuzzyKind] });
    } else {
      // A sensitive value never goes to a plugin.
      const way = field.sensitive ? undefined : ways.get(match);
      if (!way?.types.includes(field.type)) {
        return;
      }
      parts.push({ ...part, way });
    }
  }
  // Of the fields that plugins compare only one, or a contact would get hundreds of keys.
  const one = parts.find(({ way }) => way);
  return {
    ...{ parts, sensitive, country: country ?? undefined },
    inKeys: parts.filter((part) => !part.way || part === one),
  };
}

const mainValue: Record<string, (contact: Comparable) => string | null> = {
  first_name: ({ firstName }) => firstName,
  last_name: ({ lastName }) => lastName,
  email: ({ email }) => email,
  phone: ({ phone }) => phone,
};

/** Nothing when the field is empty. */
export function valueOf(contact: Comparable, name: string): FieldValue | undefined {
  const value = isMain(name) ? sure(mainValue[name])(contact) : contact.fields[name];
  return (value ?? undefined) as FieldValue | undefined;
}

/** The value as text. Two fields without a plugin are the same when this is. */
function textOf({ name, type, simple }: Part, contact: Comparable, country?: string) {
  const value = valueOf(contact, name);
  if (value === undefined) {
    return;
  }
  if (Array.isArray(value)) {
    return JSON.stringify(value.toSorted());
  }
  if (!simple) {
    return String(value);
  }
  const own = type === 'phone' ? contact.fields.country : undefined;
  return simple(String(value), typeof own === 'string' && isCountry(own) ? own : country);
}

/** What contacts that are the same by this rule have in common, at least one of these. */
export function keysOf({ inKeys, parts, country }: Rule, contact: Comparable) {
  const missing = parts.some(
    ({ name, emptyIsSame }) => !emptyIsSame && valueOf(contact, name) === undefined,
  );
  if (missing) {
    return [];
  }
  let keys = [''];
  for (const part of inKeys) {
    const text = textOf(part, contact, country);
    const own = text === undefined ? ['-'] : part.way ? part.way.keys(text) : [text];
    keys = keys.flatMap((key) =>
      own.map((one) => `${key}\0${text === undefined ? '' : '='}${one}`),
    );
  }
  return [...new Set(keys)].map((key) => createHash('sha256').update(key).digest().subarray(0, 16));
}

export const areSame = ({ parts, country }: Rule, one: Comparable, other: Comparable) =>
  parts.every((part) => {
    const [first, second] = [textOf(part, one, country), textOf(part, other, country)];
    if (first === undefined || second === undefined) {
      return first === second && part.emptyIsSame;
    }
    return part.way ? part.way.same(first, second) : first === second;
  });

/** The rules in their order, without the ones that cannot run now. */
export async function readRules(db: Kysely<Database>, ways: PluginWays) {
  const [rules, fields] = await Promise.all([
    db.selectFrom('duplicateRules').selectAll().orderBy('position').orderBy('id').execute(),
    readFields(db),
  ]);
  const ready = rules.flatMap(({ id, action, country, fields: wanted }): SavedRule[] => {
    const rule = prepare(wanted, fields, ways, country);
    return rule ? [{ id, action, ...rule }] : [];
  });
  return { rules: ready, unique: fields.filter(({ isUnique }) => isUnique), fields };
}

export type Rules = Awaited<ReturnType<typeof readRules>>;

/**
 * Only one change of contacts at a time can look for duplicates, or two of the same person at the same
 * moment would both miss the other. Take it first in a transaction, before anything else.
 */
export const lockDuplicates = (db: Kysely<Database>) =>
  sql`select pg_advisory_xact_lock(hashtext('contacts.duplicates'))`.execute(db);

export const comparable = [
  ...(['id', 'externalId', 'email', 'firstName', 'lastName', 'phone', 'fields'] as const),
] as const;

async function readComparable(db: Kysely<Database>, ids: string[]) {
  if (!ids.length) {
    return new Map<string, Comparable>();
  }
  const found = await db
    .selectFrom('contacts')
    .select(comparable)
    .where('known', '=', true)
    .where('id', 'in', ids)
    .execute();
  return new Map(found.map((contact) => [contact.id, contact as Comparable]));
}

/** Two external IDs that are not the same are always two contacts, for the fixed rules. */
export const haveOtherIds = (
  one: { externalId?: string | null },
  other: { externalId?: string | null },
) => Boolean(one.externalId && other.externalId && one.externalId !== other.externalId);

/** The contacts that are the same as these details by one rule. Nobody when there are too many. */
export async function findByRule(
  db: Kysely<Database>,
  rule: SavedRule,
  details: Comparable,
): Promise<Comparable[]> {
  const keys = keysOf(rule, details);
  if (!keys.length) {
    return [];
  }
  const { rows: found } = await sql<{ contactId: string }>`
    select distinct unnest(others.ids) as contact_id
    from unnest(${keys}::bytea[]) own(key)
    cross join lateral (
      select array_agg(contact_id) as ids from (
        select contact_id from contact_match_keys
        where rule_id = ${rule.id} and key = own.key
        limit ${mostWithKey + 1}
      ) sharing
      having count(*) <= ${mostWithKey}
    ) others`.execute(db);
  const others = await readComparable(
    db,
    found.map(({ contactId }) => contactId),
  );
  const same = [...others.values()].filter(
    (other) => other.id !== details.id && areSame(rule, details, other),
  );
  return same.length > mostAlike ? [] : same;
}

/** The contacts with the same value in a unique field, whatever their external ID is. */
export const findByUnique = (db: Kysely<Database>, name: string, value: unknown, notId?: string) =>
  db
    .selectFrom('contacts')
    .select(comparable)
    .where('known', '=', true)
    // The first one uses the index. For a list of choices, it also finds longer lists.
    .where(sql<boolean>`fields @> ${JSON.stringify({ [name]: value })}::jsonb`)
    .where(sql<boolean>`fields -> ${name}::text = ${JSON.stringify(value)}::jsonb`)
    .$if(notId !== undefined, (query) => query.where('id', '<>', sure(notId)))
    .orderBy('id')
    .limit(mostAlike + 1)
    .execute() as Promise<Comparable[]>;

/** The same for many values. The contacts are by their value as JSON. */
export async function findAllByUnique(db: Kysely<Database>, name: string, values: unknown[]) {
  const wanted = [
    ...new Set(values.filter((value) => value !== undefined).map((value) => JSON.stringify(value))),
  ];
  const having = new Map(wanted.map((value) => [value, [] as Comparable[]]));
  if (!wanted.length) {
    return having;
  }
  const { rows } = await sql<Comparable & { place: number }>`
    select place::int, ${sql.join(comparable.map((column) => sql.ref(`found.${column}`)))}
    from unnest(${wanted}::text[]) with ordinality wanted(value, place)
    cross join lateral (
      select * from contacts
      where known and fields @> jsonb_build_object(${name}::text, wanted.value::jsonb)
        and fields -> ${name}::text = wanted.value::jsonb
      -- One of them can be the contact that this is about.
      order by id limit ${mostAlike + 2}
    ) found`.execute(db);
  for (const { place, ...contact } of rows) {
    sure(having.get(sure(wanted[place - 1]))).push(contact);
  }
  return having;
}

/** Lets the rules find a new contact, until `checkChanged` looks for its duplicates. */
export async function addKeys(db: Kysely<Database>, { rules }: Rules, contact: Comparable) {
  const rows = rules.flatMap((rule) => keysOf(rule, contact).map((key) => ({ id: rule.id, key })));
  if (!rows.length) {
    return;
  }
  await sql`
    insert into contact_match_keys (rule_id, contact_id, key)
    select id, ${contact.id}::uuid, key
    from unnest(${rows.map(({ id }) => id)}::uuid[], ${rows.map(({ key }) => key)}::bytea[])
      made(id, key)
    on conflict do nothing`.execute(db);
}

interface Found {
  contactId: string;
  otherId: string;
  reason: string;
}

/** Finds the duplicates of these contacts by one rule, after making their keys again. */
async function matchRule(db: Kysely<Database>, rule: SavedRule, contacts: Comparable[]) {
  const ids = contacts.map(({ id }) => id);
  const rows = contacts.flatMap((contact) =>
    keysOf(rule, contact).map((key) => ({ id: contact.id, key })),
  );
  const made = sql`
    unnest(${rows.map(({ id }) => id)}::uuid[], ${rows.map(({ key }) => key)}::bytea[]) made(id, key)`;
  // Only the ones that are not right any more, because the others with such a key are checked again.
  await sql`
    delete from contact_match_keys
    where rule_id = ${rule.id} and contact_id = any(${ids}::uuid[])
      and (contact_id, key) not in (select id, key from ${made})`.execute(db);
  if (!rows.length) {
    return [];
  }
  await sql`
    insert into contact_match_keys (rule_id, contact_id, key)
    select ${rule.id}::uuid, id, key from ${made}
    on conflict do nothing`.execute(db);

  const same = await sameByRule(db, rule, contacts);
  const others = new Map([...same.values()].flat().map((other) => [other.id, other]));
  for (const id of ids) {
    others.delete(id);
  }
  const hasWay = rule.parts.some(({ way }) => way);
  // For a plugin, one contact can look like many who do not look like each other. Without one, all of
  // them have as many as this one.
  const sameOfOthers = hasWay ? await sameByRule(db, rule, [...others.values()]) : new Map();
  const crowded = new Set<string>();
  for (const [id, list] of [...same, ...sameOfOthers]) {
    if (list.length <= mostAlike) {
      continue;
    }
    crowded.add(id);
    if (!hasWay) {
      for (const other of list) {
        crowded.add(other.id);
      }
    }
  }
  const reason = `rule:${rule.id}`;
  if (crowded.size) {
    await forgetReason(db, reason, [...crowded]);
  }
  return [...same].flatMap(([contactId, list]) =>
    list
      .filter((other) => !crowded.has(contactId) && !crowded.has(other.id))
      .map((other): Found => ({ contactId, otherId: other.id, reason })),
  );
}

/** For each of these contacts, the others that are the same by one rule. */
async function sameByRule(db: Kysely<Database>, rule: SavedRule, contacts: Comparable[]) {
  const same = new Map<string, Comparable[]>();
  if (!contacts.length) {
    return same;
  }
  const { rows: pairs } = await sql<{ contactId: string; otherId: string }>`
    select distinct own.contact_id, near.id as other_id
    from contact_match_keys own
    cross join lateral (
      select array_agg(contact_id) as ids from (
        select contact_id from contact_match_keys other
        where other.rule_id = own.rule_id and other.key = own.key
        limit ${mostWithKey + 1}
      ) sharing
      having count(*) <= ${mostWithKey}
    ) others
    cross join lateral unnest(others.ids) near(id)
    where own.rule_id = ${rule.id} and own.contact_id = any(${contacts.map(({ id }) => id)}::uuid[])
      and near.id <> own.contact_id`.execute(db);
  const others = await readComparable(db, [...new Set(pairs.map(({ otherId }) => otherId))]);
  const near = Map.groupBy(pairs, ({ contactId }) => contactId);
  for (const contact of contacts) {
    const found = (near.get(contact.id) ?? []).flatMap(({ otherId }) => others.get(otherId) ?? []);
    same.set(
      contact.id,
      found.filter((other) => areSame(rule, contact, other)),
    );
  }
  return same;
}

/** For when too many contacts have the same value. The first ones were shown until now. */
const forgetReason = (db: Kysely<Database>, reason: string, ids: string[]) =>
  sql`
    update possible_duplicates set reasons = array_remove(reasons, ${reason}::text)
    where (contact_id = any(${ids}::uuid[]) or other_id = any(${ids}::uuid[]))
      and ${reason} = any(reasons)`.execute(db);

/** Finds duplicates by the external ID, the unique fields and the email address. */
async function matchFixed(db: Kysely<Database>, unique: ContactField[], contacts: Comparable[]) {
  const found: Found[] = [];
  const ids = contacts.map(({ id }) => id);
  for (const { name } of unique) {
    const values = contacts.map(({ fields }) => fields[name]);
    const having = await findAllByUnique(db, name, values);
    for (const contact of contacts) {
      const value = contact.fields[name];
      if (value === undefined) {
        continue;
      }
      const others = sure(having.get(JSON.stringify(value))).filter(({ id }) => id !== contact.id);
      const reason = `unique:${name}`;
      if (others.length > mostAlike) {
        await forgetReason(db, reason, [contact.id, ...others.map(({ id }) => id)]);
        continue;
      }
      for (const other of others) {
        if (haveOtherIds(contact, other)) {
          continue;
        }
        found.push({ contactId: contact.id, otherId: other.id, reason });
      }
    }
  }
  const { rows } = await sql<Found>`
    select one.id as contact_id, other.id as other_id, 'email' as reason
    from contacts one join contacts other on other.email = one.email and other.id <> one.id
    where one.id = any(${ids}::uuid[])
      and (one.external_id is null or other.external_id is null)
    union all
    select one.id, other.id, 'externalId'
    from contacts one join contacts other
      on other.external_id = one.external_id and other.id <> one.id
    where one.id = any(${ids}::uuid[])
    union all
    select one.id, old.contact_id, 'externalId'
    from contacts one join old_external_ids old
      on old.external_id = one.external_id and old.contact_id <> one.id
    where one.id = any(${ids}::uuid[]) or old.contact_id = any(${ids}::uuid[])`.execute(db);
  return [...found, ...rows];
}

/**
 * Looks again for the duplicates of these contacts, after `lockDuplicates`. With `only` it looks at one
 * rule, and leaves what other rules found.
 */
export async function findDuplicates(
  db: Kysely<Database>,
  ids: string[],
  ways: PluginWays,
  only?: string,
) {
  if (!ids.length) {
    return;
  }
  const { rules, unique } = await readRules(db, ways);
  const contacts = [...(await readComparable(db, ids)).values()];
  // What was received does not come from the contacts, so it stays until someone decides.
  const inScope = only
    ? sql<boolean>`reason = ${`rule:${only}`}`
    : sql<boolean>`reason <> 'received'`;
  await sql`
    update possible_duplicates
    set reasons = array(select reason from unnest(reasons) reason where not (${inScope}))
    where contact_id = any(${ids}::uuid[]) or other_id = any(${ids}::uuid[])`.execute(db);
  if (contacts.length) {
    const found: Found[] = only ? [] : await matchFixed(db, unique, contacts);
    for (const rule of rules) {
      if (!only || rule.id === only) {
        found.push(...(await matchRule(db, rule, contacts)));
      }
    }
    await showPairs(db, found);
  }
  if (!only) {
    // An anonymous contact is never a duplicate, also when they were known before.
    const gone = ids.filter((id) => !contacts.some((contact) => contact.id === id));
    if (gone.length) {
      await db.deleteFrom('contactMatchKeys').where('contactId', 'in', gone).execute();
    }
    await db.deleteFrom('contactsToCheck').where('contactId', 'in', ids).execute();
  }
  await forgetEmptyPairs(db);
}

export const forgetEmptyPairs = (db: Kysely<Database>) =>
  db
    .deleteFrom('possibleDuplicates')
    .where(sql<boolean>`reasons = '{}'`)
    .where('different', '=', false)
    .execute();

export async function showPairs(db: Kysely<Database>, found: Found[]) {
  if (!found.length) {
    return;
  }
  await sql`
    insert into possible_duplicates (contact_id, other_id, reasons)
    select least(one, other), greatest(one, other), array_agg(distinct reason)
    from unnest(
      ${found.map(({ contactId }) => contactId)}::uuid[],
      ${found.map(({ otherId }) => otherId)}::uuid[],
      ${found.map(({ reason }) => reason)}::text[]
    ) pair(one, other, reason)
    group by 1, 2
    on conflict (contact_id, other_id) do update set reasons = array(
      select distinct reason from unnest(possible_duplicates.reasons || excluded.reasons) reason
    )`.execute(db);
}

/** The contacts that may be the same as this one. With `all`, also those that someone called different. */
export async function duplicatesOf(db: Kysely<Database>, id: string, all = false) {
  const pairs = await db
    .selectFrom('possibleDuplicates')
    .select(['contactId', 'otherId'])
    .where((row) => row.or([row('contactId', '=', id), row('otherId', '=', id)]))
    .$if(!all, (query) => query.where('different', '=', false))
    .orderBy('contactId')
    .orderBy('otherId')
    .execute();
  return pairs.map(({ contactId, otherId }) => (contactId === id ? otherId : contactId));
}

const changedAtOnce = 200;
const scannedAtOnce = 500;
/** With no more contacts than this, nobody has to wait for the command `duplicate:find`. */
const few = 500;

/** Looks at everything that waits when that is little. Otherwise the command `duplicate:find` does it. */
export async function checkFew(db: Kysely<Database>, ways: PluginWays, country?: string) {
  const { rows } = await sql<{ contacts: number; changed: number }>`
    select (select count(*) from (select from contacts where known limit ${few + 1}) one)::int as contacts,
      (select count(*) from (select from contacts_to_check limit ${few + 1}) one)::int as changed`.execute(
    db,
  );
  const { contacts, changed } = sure(rows[0]);
  if (contacts <= few) {
    while (await checkSomeContacts(db, ways, country)) {
      // The condition does the work.
    }
  } else if (changed <= few) {
    const check = () =>
      db.transaction().execute(async (transaction) => {
        await lockDuplicates(transaction);
        return checkChanged(transaction, ways);
      });
    while (await check()) {
      // The condition does the work.
    }
  }
}

/**
 * Does a part of the work that waits: contacts that changed, and otherwise a rule that still has to go
 * through all contacts. Says whether there was something to do. After a restart it goes on where it was.
 */
export const checkSomeContacts = (db: Kysely<Database>, ways: PluginWays, country?: string) =>
  db.transaction().execute(async (transaction) => {
    await lockDuplicates(transaction);
    await useCountry(transaction, country);
    if (await checkChanged(transaction, ways)) {
      return true;
    }
    const rule = await transaction
      .selectFrom('duplicateRules')
      .select(['id', 'checkedUntil'])
      .where('checked', '=', false)
      .orderBy('position')
      .limit(1)
      .executeTakeFirst();
    if (!rule) {
      return false;
    }
    const next = await transaction
      .selectFrom('contacts')
      .select('id')
      .where('known', '=', true)
      .$if(rule.checkedUntil !== null, (query) => query.where('id', '>', sure(rule.checkedUntil)))
      .orderBy('id')
      .limit(scannedAtOnce)
      .execute();
    const ids = next.map(({ id }) => id);
    await findDuplicates(transaction, ids, ways, rule.id);
    await transaction
      .updateTable('duplicateRules')
      .set(ids.length < scannedAtOnce ? { checked: true } : { checkedUntil: sure(ids.at(-1)) })
      .where('id', '=', rule.id)
      .execute();
    return true;
  });

/** With another default country, the rules for phone numbers go through all contacts again. */
async function useCountry(db: Kysely<Database>, country: string | null = null) {
  const changed = await db
    .updateTable('duplicateRules')
    .set({ country, checked: false, checkedUntil: null })
    .where(sql<boolean>`fields @> '[{ "match": "phone" }]'`)
    .where(sql<boolean>`country is distinct from ${country}::text`)
    .returning('id')
    .execute();
  for (const { id } of changed) {
    await forgetRule(db, id);
  }
}

/** Takes away what a rule found, before it starts again or when it is deleted. */
export async function forgetRule(db: Kysely<Database>, id: string) {
  await db.deleteFrom('contactMatchKeys').where('ruleId', '=', id).execute();
  await sql`
    update possible_duplicates set reasons = array_remove(reasons, ${`rule:${id}`}::text)
    where ${`rule:${id}`} = any(reasons)`.execute(db);
  await forgetEmptyPairs(db);
}

/** Contacts that changed without a search for duplicates, such as by a plugin. */
export async function checkChanged(db: Kysely<Database>, ways: PluginWays, atOnce = changedAtOnce) {
  const { rows } = await sql<{ contactId: string }>`
    select contact_id from contacts_to_check order by since limit ${atOnce}
    for update skip locked`.execute(db);
  await findDuplicates(
    db,
    rows.map(({ contactId }) => contactId),
    ways,
  );
  return rows.length > 0;
}
