import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import type { ContactChanges } from './contact-events.ts';
import {
  areSame,
  comparable,
  findAllByUnique,
  keysOf,
  mostWithKey,
  showPairs,
  type Rules,
  type SavedRule,
} from './duplicates.ts';
import { mostAlike } from './match-kinds.ts';
import {
  decide,
  othersWithEmail,
  ownerFor,
  type Decision,
  type Finder,
  type Known,
  type Ready,
  type Tools,
} from './save-contact.ts';
import { sure } from './sure.ts';

/** The details of one of many people. */
export interface Person {
  ready: Ready | Extract<Decision, { status: 'refused' }>;
  /** The ID in Vocator, when the details say who it is about. */
  contactId?: string;
}

interface Entry {
  contact: Known;
  /** Not an anonymous contact. */
  known: boolean;
  mayEdit: boolean;
  /** The names of its tags in small letters. */
  tags: Set<string>;
}

type Index = Map<string, Set<string>>;

const add = (index: Index, key: string, id: string) =>
  void (index.get(key) ?? sure(index.set(key, new Set()).get(key))).add(id);

/** Without a plugin, everyone with the same key is the same, so more of them say nothing. */
const mostOf = (rule: SavedRule) =>
  rule.parts.some(({ way }) => way) ? mostWithKey : 3 * mostAlike;

/**
 * Finds who many people can be, with a few questions to the database for all of them together. After
 * that it answers from memory, and it also knows the ones that `keep` was told about.
 */
export async function findForAll(
  db: Kysely<Database>,
  people: Person[],
  rules: Rules,
  user: User,
  /** Keeps others from changing these contacts until the end of the transaction. */
  isReal: boolean,
) {
  const given = people.flatMap(({ ready }) => ('status' in ready ? [] : [ready.details]));
  const entries = new Map<string, Entry>();
  const emails: Index = new Map();
  const externalIds: Index = new Map();
  const oldExternalIds: Index = new Map();
  const uniques: Index = new Map();
  const keys: Index = new Map();
  const crowded = new Set<string>();

  const wantedIds = people.flatMap(({ contactId }) => (contactId ? [contactId.toLowerCase()] : []));
  const currentIds = new Map<string, string>();
  if (wantedIds.length) {
    const { rows } = await sql<{ oldId: string; contactId: string }>`
      select old_id, contact_id from merged_contacts
      where old_id::text = any(${wantedIds}::text[])`.execute(db);
    for (const { oldId, contactId } of rows) {
      currentIds.set(oldId, contactId);
    }
  }

  const wantedExternal = [...new Set(given.flatMap(({ externalId }) => externalId ?? []))];
  if (wantedExternal.length) {
    const { rows } = await sql<{ externalId: string; contactId: string }>`
      select external_id, contact_id from old_external_ids
      where external_id = any(${wantedExternal}::text[])`.execute(db);
    for (const { externalId, contactId } of rows) {
      add(oldExternalIds, externalId, contactId);
    }
  }

  const uniqueKey = (name: string, value: unknown) => `${name}\0${JSON.stringify(value)}`;
  const found = new Set<string>([
    ...wantedIds.map((id) => currentIds.get(id) ?? id),
    ...[...oldExternalIds.values()].flatMap((ids) => [...ids]),
  ]);
  for (const { name } of rules.unique) {
    const having = await findAllByUnique(
      db,
      name,
      given.map(({ fields }) => fields[name]),
    );
    for (const contact of [...having.values()].flat()) {
      found.add(contact.id);
    }
  }

  const keyName = (rule: SavedRule, key: Buffer) => `${rule.id}${key.toString('latin1')}`;
  for (const rule of rules.rules) {
    const wanted = new Map(
      given.flatMap((details) => keysOf(rule, details).map((key) => [keyName(rule, key), key])),
    );
    if (!wanted.size) {
      continue;
    }
    const { rows } = await sql<{ key: Buffer; ids: string[] }>`
      select key, ids from unnest(${[...wanted.values()]}::bytea[]) own(key)
      cross join lateral (
        select array_agg(contact_id::text) as ids from (
          select contact_id from contact_match_keys
          where rule_id = ${rule.id} and key = own.key
          limit ${mostOf(rule) + 1}
        ) sharing
      ) others
      where ids is not null`.execute(db);
    for (const { key, ids } of rows) {
      const name = keyName(rule, key);
      if (ids.length > mostOf(rule)) {
        crowded.add(name);
      } else {
        for (const id of ids) {
          add(keys, name, id);
          found.add(id);
        }
      }
    }
  }

  const loadedEmails = new Set<string>();
  async function load(ids: string[], byEmail: string[], byExternalId: string[]) {
    for (const email of byEmail) {
      loadedEmails.add(email);
    }
    if (!ids.length && !byEmail.length && !byExternalId.length) {
      return;
    }
    // Each part has an index of its own.
    const wanted = sql`
      select id from contacts where id = any(${ids.filter(isUuid)}::uuid[])
      union select id from contacts where email = any(${byEmail}::text[])
      union select id from contacts where external_id = any(${byExternalId}::text[])`;
    const { rows } = await sql<Known & { known: boolean; mayEdit: boolean; tags: string[] }>`
      select ${sql.join(comparable.map((column) => sql.ref(column)))}, shares_email, known,
        ${user.reach('contacts.edit', 'contacts.ownerId')} as may_edit,
        array(
          select lower(name) from contact_tags join tags on tags.id = tag_id
          where contact_id = contacts.id
        ) as tags
      from contacts where id in (${wanted})
      order by id ${isReal ? sql`for no key update of contacts` : sql``}`.execute(db);
    for (const { known, mayEdit, tags, ...contact } of rows) {
      if (entries.has(contact.id)) {
        continue;
      }
      entries.set(contact.id, { contact, known, mayEdit, tags: new Set(tags) });
      index(contact);
    }
  }
  /** Lets the others find this contact. What it was before does no harm, because that is compared too. */
  function index(contact: Known) {
    if (contact.email) {
      add(emails, contact.email, contact.id);
    }
    if (contact.externalId) {
      add(externalIds, contact.externalId, contact.id);
    }
    for (const { name } of rules.unique) {
      const value = contact.fields[name];
      if (value !== undefined) {
        add(uniques, uniqueKey(name, value), contact.id);
      }
    }
  }
  const wantedEmails = [...new Set(given.flatMap(({ email }) => email ?? []))];
  await load([...found], wantedEmails, wantedExternal);
  // A contact that gets another external ID may not be able to share its email address any more.
  const more = [...entries.values()].flatMap(({ contact: { email } }) =>
    email && !loadedEmails.has(email) ? [email] : [],
  );
  await load([], [...new Set(more)], []);

  const all = (ids?: Set<string>) =>
    [...(ids ?? [])].flatMap((id) => entries.get(id) ?? []).sort(byId);
  const finder: Finder = {
    byId: async (id) => entries.get(currentIds.get(id.toLowerCase()) ?? id.toLowerCase())?.contact,
    async byExternalId(externalId) {
      const now = all(externalIds.get(externalId)).filter(
        ({ contact }) => contact.externalId === externalId,
      );
      const ids = new Map([...(oldExternalIds.get(externalId) ?? [])].map((id) => [id, true]));
      for (const { contact } of now) {
        ids.set(contact.id, false);
      }
      return [...ids]
        .map(([id, isOld]) => ({ id, isOld }))
        .sort((one, other) => compare(one.id, other.id));
    },
    byEmail: async (email) =>
      all(emails.get(email))
        .map(({ contact }) => contact)
        .filter((contact) => contact.email === email)
        .reverse(),
    byUnique: async (name, value) =>
      all(uniques.get(uniqueKey(name, value)))
        .filter(({ known }) => known)
        .map(({ contact }) => contact)
        .filter(({ fields }) => JSON.stringify(fields[name]) === JSON.stringify(value))
        .slice(0, mostAlike + 1),
    async byRule(rule, details) {
      const near = new Set<string>();
      for (const key of keysOf(rule, details)) {
        const name = keyName(rule, key);
        const ids = keys.get(name);
        if (!ids || crowded.has(name) || ids.size > mostOf(rule)) {
          continue;
        }
        for (const id of ids) {
          near.add(id);
        }
      }
      const same = all(near).flatMap(({ contact, known }) =>
        known && contact.id !== details.id && areSame(rule, details, contact) ? [contact] : [],
      );
      return same.length > mostAlike ? [] : same;
    },
    mayEdit: async (_, id) => entries.get(id)?.mayEdit ?? false,
    async hasTags(id, names) {
      const tags = entries.get(id)?.tags;
      return names.every((name) => tags?.has(name.toLowerCase()));
    },
  };
  return {
    finder,
    tagsOf: (id: string) => sure(entries.get(id)).tags,
    /** Remembers how a contact is now, for the people after this one. */
    keep(contact: Known) {
      const entry = entries.get(contact.id);
      if (entry) {
        entry.contact = contact;
      } else {
        entries.set(contact.id, { contact, known: true, mayEdit: true, tags: new Set() });
      }
      index(contact);
      for (const rule of rules.rules) {
        for (const key of keysOf(rule, contact)) {
          add(keys, keyName(rule, key), contact.id);
        }
      }
    },
  };
}

const compare = (one: string, other: string) => (one < other ? -1 : one > other ? 1 : 0);
const byId = (one: Entry, other: Entry) => compare(one.contact.id, other.contact.id);
const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

/**
 * Does the same as `saveContact` for many people in one transaction, with a few statements for all of
 * them together. It needs the locks, and `checkChanged` has to come after it. The rows have to be saved
 * one by one when this fails.
 */
export async function saveContacts(
  db: Kysely<Database>,
  people: Person[],
  tools: Pick<Tools, 'fieldTypes' | 'only'> & { from: NonNullable<Tools['from']>; known: Rules },
): Promise<Decision[]> {
  const { from, known: rules } = tools;
  const { user } = from;
  const { finder, keep, tagsOf } = await findForAll(db, people, rules, user, true);
  const why = { import: { id: from.id, name: from.name } };
  const names = [
    ...new Set(people.flatMap(({ ready }) => ('status' in ready ? [] : ready.addTags))),
  ];
  const tags = await findTags(db, names);
  const { rows: ids } = await sql<{ id: string }>`
    select uuidv7() as id from generate_series(1, ${people.length}::int)`.execute(db);

  const added = new Map<string, Known>();
  const updated = new Map<
    string,
    { contact: Known; emptied: Set<string>; shares?: string | null }
  >();
  const events: { id: string; kind: string; details: ContactChanges }[] = [];
  const newTags: { id: string; tag: string }[] = [];
  const received: Parameters<typeof showPairs>[1] = [];
  const decisions: Decision[] = [];

  function addTags(id: string, wanted: string[]) {
    const had = tagsOf(id);
    const missing = [...new Set(wanted.map((name) => name.toLowerCase()))].filter(
      (name) => !had.has(name),
    );
    const found = tags.filter(({ lower }) => missing.includes(lower));
    for (const { id: tag, lower } of found) {
      newTags.push({ id, tag });
      had.add(lower);
    }
    return found.map(({ name }) => name);
  }

  for (const [place, { ready, contactId }] of people.entries()) {
    const decision = await decide(finder, ready, { from, only: tools.only, contactId }, rules);
    decisions.push(decision);
    if (decision.status === 'refused') {
      for (const otherId of decision.others ?? []) {
        received.push({ contactId: sure(decision.id), otherId, reason: 'received' });
      }
      continue;
    }
    if ('status' in ready) {
      continue;
    }
    const { details, values, match } = decision;
    if (decision.status === 'added') {
      const { id } = sure(ids[place]);
      const sharesEmail = (await othersWithEmail(finder, details, false)).length > 0;
      const contact = { ...details, id, sharesEmail };
      keep(contact);
      added.set(id, contact);
      addTags(id, ready.addTags);
      events.push({ id, kind: 'contact.added', details: { match, ...why } });
      continue;
    }
    if (decision.isSame) {
      continue;
    }
    const { contact: before, emptied, changed, candidates } = decision;
    const contact: Known = {
      ...{ ...before, ...values, fields: { ...before.fields, ...details.fields } },
    };
    for (const name of emptied) {
      delete contact.fields[name];
    }
    if (contact.email !== before.email) {
      contact.sharesEmail = false;
    }
    keep(contact);
    const { id } = contact;
    if (added.has(id)) {
      added.set(id, contact);
    } else {
      const earlier = updated.get(id);
      updated.set(id, {
        contact,
        emptied: new Set([...(earlier?.emptied ?? []), ...emptied]),
        shares: candidates.length ? contact.externalId : earlier?.shares,
      });
    }
    const all = { ...changed, addedTags: addTags(id, ready.addTags) };
    events.push({ id, kind: 'contact.changed', details: { ...all, match, ...why } });
  }

  if (added.size) {
    const rows = [...added.values()].map(({ fields, ...contact }) => ({ ...contact, fields }));
    await sql`
      insert into contacts (
        id, email, external_id, first_name, last_name, phone, fields, shares_email, owner_id,
        created_by, import_id
      )
      select id, email, "externalId", "firstName", "lastName", phone, fields, "sharesEmail",
        ${ownerFor(user)}::uuid, ${user.id}::uuid, ${from.id}::uuid
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) given(
        id uuid, email text, "externalId" text, "firstName" text, "lastName" text, phone text,
        fields jsonb, "sharesEmail" boolean
      )`.execute(db);
  }
  if (updated.size) {
    const rows = [...updated.values()].map(({ contact, emptied, shares }) => ({
      ...{ ...contact, emptied: [...emptied].filter((name) => !(name in contact.fields)), shares },
    }));
    await sql`
      update contacts set
        email = given.email, external_id = "externalId", first_name = "firstName",
        last_name = "lastName", phone = given.phone, changed_at = now(),
        fields = (contacts.fields || given.fields) - array(select jsonb_array_elements_text(emptied)),
        shared_external_id = coalesce(shares, shared_external_id)
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) given(
        id uuid, email text, "externalId" text, "firstName" text, "lastName" text, phone text,
        fields jsonb, emptied jsonb, shares text
      )
      where contacts.id = given.id`.execute(db);
  }
  if (events.length) {
    await sql`
      insert into contact_events (contact_id, kind, user_id, user_name, details)
      select id, kind, ${user.id}::uuid, (select name from users where id = ${user.id}), details
      from jsonb_to_recordset(${JSON.stringify(events)}::jsonb)
        given(id uuid, kind text, details jsonb)`.execute(db);
  }
  if (newTags.length) {
    await sql`
      insert into contact_tags (contact_id, tag_id)
      select * from unnest(${newTags.map(({ id }) => id)}::uuid[], ${newTags.map(({ tag }) => tag)}::uuid[])
      on conflict do nothing`.execute(db);
  }
  await showPairs(db, received);
  // Those that are new do not have their ID in the decision yet.
  return decisions.map((decision, place) =>
    decision.status === 'added'
      ? { ...decision, details: { ...decision.details, id: sure(ids[place]).id } }
      : decision,
  );
}

/** The tags with these names, in the order of the alphabet. It adds the ones that are not there. */
async function findTags(db: Kysely<Database>, names: string[]) {
  if (!names.length) {
    return [];
  }
  await sql`
    insert into tags (name)
    select distinct on (lower(wanted)) wanted from unnest(${names}::text[]) wanted
    order by lower(wanted)
    on conflict do nothing`.execute(db);
  const { rows } = await sql<{ id: string; name: string; lower: string }>`
    select id, name, lower(name) from tags
    where lower(name) in (select lower(wanted) from unnest(${names}::text[]) wanted)
    order by lower(name)`.execute(db);
  return rows;
}
