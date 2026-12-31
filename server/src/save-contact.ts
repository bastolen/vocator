import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type {
  ApiApp,
  Database,
  NewContactDetails,
  SavedContact,
  User,
} from '@vocator/plugin-kit/server';

import { startAddress } from './bounces.ts';
import { addEvent, type AppName, type ContactChanges, type Match } from './contact-events.ts';
import { readValues, type FieldTypes } from './contact-fields.ts';
import {
  addChange,
  addTagsTo,
  Change,
  currentId,
  changedDetails,
  lockFields,
  nobody,
  notKnown,
  removeTagsFrom,
  withoutEmpty,
  withoutMissing,
} from './contacts.ts';
import {
  addKeys,
  checkChanged,
  comparable,
  duplicatesOf,
  findByRule,
  findByUnique,
  findDuplicates,
  haveOtherIds,
  lockDuplicates,
  readRules,
  showPairs,
  type Comparable,
  type PluginWays,
  type Rules,
  type SavedRule,
} from './duplicates.ts';
import { fail } from './errors.ts';
import type { FieldValue } from './field-types.ts';
import { sure } from './sure.ts';

const Details = Change.omit({ ownerId: true });

/** A plugin has no role, and sensitive fields are closed to it. */
const software = { may: () => false } satisfies Pick<User, 'may'>;
const everything = { may: () => true } satisfies Pick<User, 'may'>;

export interface Tools {
  fieldTypes: FieldTypes;
  ways: PluginWays;
  /** The title of the plugin that has the details, for the timeline. */
  plugin?: string;
  /** The app of the API that sent them, and what it may do. */
  app?: Pick<ApiApp, 'id' | 'name' | 'may' | 'user'>;
  /** The import that has them, and the colleague who started it. */
  from?: { user: User; id: string; name: string };
  /** The form that someone sent. It can fill in every field, because an administrator chose those. */
  form?: { id: string; name: string; entry: string };
  /** Only the browser said who sent the form, and not one of the answers. */
  byBrowser?: boolean;
  /** The app that sent the form. It has no say in what the form may fill in. */
  through?: AppName;
  /** Refuses people who are not there yet, or who are there already. */
  only?: 'add' | 'update';
  /** The ID in Vocator of who it is about. Nothing else decides then who is meant. */
  contactId?: string;
  /**
   * For many contacts in one transaction, that has the locks already and read this after them. It has
   * to call `checkChanged` at the end, because this leaves the search for duplicates to that.
   */
  known?: Rules;
}

/** What to do with the details of someone. Nothing changed yet. */
export type Decision =
  | Refused
  | {
      status: 'added';
      details: Comparable;
      values: Partial<Values>;
      candidates: string[];
      match?: Match;
    }
  | {
      status: 'updated';
      contact: Known;
      details: Comparable;
      values: Partial<Values>;
      emptied: string[];
      changed: ContactChanges;
      /** The others with the external ID that it gets, or has. */
      candidates: string[];
      match?: Match;
      /** Everything is there already. */
      isSame: boolean;
    };

interface Refused {
  status: 'refused';
  problem: string;
  field?: string;
  id?: string;
  candidates?: string[];
  /** The contacts that have the email address already. */
  others?: string[];
}

type Values = Omit<z.infer<typeof Details>, 'addTags' | 'removeTags' | 'fields'>;

/** A contact as it is saved now. */
export interface Known extends Comparable {
  sharesEmail: boolean;
}

/** Finds who the details can be about. An import does this for many people at the same time. */
export interface Finder {
  /** The contact with this ID, or the one that it was merged into. */
  byId(id: string): Promise<Known | undefined>;
  /** Who has this external ID, or had it before they were merged. Mostly one, but an import can share it. */
  byExternalId(externalId: string): Promise<{ id: string; isOld: boolean }[]>;
  /** The newest one first. */
  byEmail(email: string): Promise<Known[]>;
  byUnique(name: string, value: unknown): Promise<Comparable[]>;
  byRule(rule: SavedRule, details: Comparable): Promise<Comparable[]>;
  mayEdit(user: Pick<User, 'reach'>, id: string): Promise<boolean>;
  hasTags(id: string, names: string[]): Promise<boolean>;
}

const known = [...comparable, 'sharesEmail'] as const;

/** Looks in the database for every question. */
export const findIn = (db: Kysely<Database>): Finder => ({
  byId: async (id) =>
    (await db
      .selectFrom('contacts')
      .select(known)
      .where('id', '=', await currentId(db, id))
      .executeTakeFirst()) as Known | undefined,
  async byExternalId(externalId) {
    const { rows } = await sql<{ id: string; isOld: boolean }>`
      select id, bool_and(is_old) as is_old from (
        select id, false as is_old from contacts where external_id = ${externalId}
        union all
        select contact_id, true from old_external_ids where external_id = ${externalId}
      ) found
      group by id order by id`.execute(db);
    return rows;
  },
  byEmail: async (email) =>
    (await db
      .selectFrom('contacts')
      .select(known)
      .where('email', '=', email)
      .orderBy('id', 'desc')
      .execute()) as Known[],
  byUnique: (name, value) => findByUnique(db, name, value),
  byRule: (rule, details) => findByRule(db, rule, details),
  mayEdit: async (user, id) =>
    Boolean(
      await db
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', id)
        .where(user.reach('contacts.edit', 'contacts.ownerId'))
        .executeTakeFirst(),
    ),
  async hasTags(contactId, names) {
    if (!names.length) {
      return true;
    }
    const { rows } = await sql<{ missing: string }>`
      select lower(wanted) as missing from unnest(${names}::text[]) wanted
      except
      select lower(name) from contact_tags join tags on tags.id = tag_id
      where contact_id = ${contactId}`.execute(db);
    return !rows.length;
  },
});

/**
 * Saves the details of someone that come from elsewhere, such as another system. The duplicate rules
 * decide whether that changes a contact or adds one. It never guesses: when more than one contact can
 * be meant, it adds another one and shows them all as possible duplicates.
 */
export function saveContact(
  db: Kysely<Database>,
  given: NewContactDetails,
  tools: Tools,
): Promise<SavedContact & { isSame?: boolean }> {
  const work = (transaction: Kysely<Database>) => save(transaction, given, tools);
  return db.isTransaction ? work(db) : db.transaction().execute(work);
}

/**
 * Adds a contact or changes the one that matches, with the timeline and the possible duplicates.
 */
async function save(db: Kysely<Database>, given: NewContactDetails, tools: Tools) {
  const { ways, plugin, app, from, form, through, byBrowser, known } = tools;
  if (!known) {
    await lockDuplicates(db);
    await lockFields(db);
    // Only a few parts, because a plugin can have changed very many. `duplicate:find` looks at the others.
    for (let part = 0; part < 3 && (await checkChanged(db, ways)); part++) {
      // The condition does the work.
    }
  }
  const rules = known ?? (await readRules(db, ways));
  const finder = findIn(db);
  const decision = await decide(finder, readDetails(given, tools, rules), tools, rules);
  const { addTags = [], removeTags = [] } = given;
  const user = from?.user ?? app?.user;
  const why = {
    plugin,
    ...(app && { app: { id: app.id, name: app.name } }),
    ...(from && { import: { id: from.id, name: from.name } }),
    ...(form && { form }),
    ...(through && { app: through }),
    ...(byBrowser && { byBrowser }),
  };

  if (decision.status === 'refused') {
    const { problem, field, id, candidates = [], others } = decision;
    if (!others) {
      return { ...refused(problem, field), possibleDuplicates: candidates };
    }
    const pairs = others.map((otherId) => ({ contactId: sure(id), otherId, reason: 'received' }));
    await showPairs(db, pairs);
    return { ...refused(problem, field), id, possibleDuplicates: await duplicatesOf(db, sure(id)) };
  }

  const { details, values } = decision;
  // The ID came from the browser then, and not from an answer.
  const match = byBrowser ? undefined : decision.match;
  if (decision.status === 'added') {
    const { id } = await db
      .insertInto('contacts')
      .values({
        ...{ email: null, externalId: null, firstName: null, lastName: null, phone: null },
        ...{ ...values, ownerId: ownerFor(user), createdBy: user?.id ?? null },
        fields: JSON.stringify(details.fields),
        sharesEmail: (await othersWithEmail(finder, details, false)).length > 0,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await addTagsTo(db, id, addTags);
    await addEvent(db, {
      ...{ contactId: id, kind: 'contact.added', userId: user?.id, details: { match, ...why } },
    });
    if (form) {
      await addEvent(db, { contactId: id, kind: 'form.sent', details: why });
    }
    return finish({ ...details, id }, 'added', decision.candidates);
  }

  const { contact, emptied, changed, isSame, candidates } = decision;
  // The same details again change nothing, so nobody looks as if they were changed today.
  if ((from || app || form) && isSame) {
    if (form) {
      await addEvent(db, { contactId: contact.id, kind: 'form.sent', details: { match, ...why } });
    }
    const possibleDuplicates = known ? [] : await duplicatesOf(db, contact.id);
    return { status: 'updated' as const, id: contact.id, possibleDuplicates, isSame };
  }
  await db
    .updateTable('contacts')
    .set({
      ...{ ...values, changedAt: sql`now()` },
      ...(candidates.length && { sharedExternalId: values.externalId }),
      fields: sql<string>`(fields || ${JSON.stringify(details.fields)}::jsonb)
        - ${emptied}::text[]`,
    })
    .where('id', '=', contact.id)
    .execute();
  const removedTags = await removeTagsFrom(db, contact.id, removeTags);
  const addedTags = await addTagsTo(db, contact.id, addTags);
  const all = { ...changed, addedTags, removedTags };
  if (form) {
    const details = { ...all, match, ...why };
    await addEvent(db, { contactId: contact.id, kind: 'form.sent', details });
  } else {
    await addChange(db, contact.id, all, user?.id, { match, ...why });
  }
  await startAddress(db, contact.id);
  const after = { ...contact, ...values, fields: { ...contact.fields, ...details.fields } };
  for (const name of emptied) {
    delete after.fields[name];
  }
  return finish(after, 'updated', candidates);

  async function finish(
    contact: Comparable,
    status: 'added' | 'updated',
    candidates: string[] = [],
  ): Promise<SavedContact> {
    const { id } = contact;
    if (known) {
      await addKeys(db, known, contact);
      return { status, id, possibleDuplicates: candidates };
    }
    await findDuplicates(db, [id], ways);
    return { status, id, possibleDuplicates: await duplicatesOf(db, id) };
  }
}

/** The details of someone, once they are checked in the same way as in the form. */
export interface Ready {
  details: Comparable;
  values: Partial<Values>;
  addTags: string[];
  removeTags: string[];
  filled: ReturnType<typeof readValues>;
  /** Fails when a new contact needs something that is not there. */
  checkNew: () => unknown;
}

export function readDetails(
  given: NewContactDetails,
  { fieldTypes, from, app, form }: Pick<Tools, 'fieldTypes' | 'from' | 'app' | 'form'>,
  { fields }: Rules,
): Ready | Refused {
  const parsed = Details.safeParse(given);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return no('check-input', field === undefined ? {} : { field: String(field) });
  }
  const { addTags = [], removeTags = [], fields: custom = {}, ...rest } = parsed.data;
  const values = withoutMissing(rest);
  const user = from?.user ?? app ?? (form ? everything : software);
  const read = (isNew: boolean) => readValues(fields, custom, user, isNew, fieldTypes);
  try {
    const filled = read(false);
    const details: Comparable = { ...nobody, ...values, fields: withoutEmpty(filled) };
    return {
      ...{ details, values, addTags, removeTags, filled },
      // A visitor cannot know what else colleagues want to have, so a form always adds someone.
      checkNew: () => (form ? undefined : read(true)),
    };
  } catch (error) {
    return refusalOf(error);
  }
}

/** Looks what has to happen with these details. */
export async function decide(
  finder: Finder,
  ready: Ready | Refused,
  { from, app, form, only, contactId }: Pick<Tools, 'from' | 'app' | 'form' | 'only' | 'contactId'>,
  rules: Rules,
): Promise<Decision> {
  if ('status' in ready) {
    return ready;
  }
  const { details, addTags, removeTags, filled, checkNew } = ready;
  const { fields } = rules;
  const values = { ...ready.values };
  // What someone filled in, such as a name, never says on its own who they are.
  const isAnonymous = form && !details.email && !details.externalId;
  try {
    const { contact, candidates, match }: Awaited<ReturnType<typeof findOne>> =
      contactId !== undefined
        ? await findById(finder, contactId, details)
        : isAnonymous
          ? { candidates: [] }
          : await findOne(finder, details, rules);

    if (!contact) {
      // Until someone merges them, nobody knows which one is meant.
      if (match?.by === 'externalId') {
        return no('external-id-shared', { field: 'externalId', candidates });
      }
      if (only === 'update') {
        return no(candidates.length ? 'import-unclear' : 'import-not-there', { candidates });
      }
      checkNew();
      if (!details.email && !details.externalId && !isAnonymous) {
        return no('contact-not-known', { candidates });
      }
      return { status: 'added', details, values, candidates, match };
    }

    const { id } = contact;
    const editor = from?.user ?? app?.user;
    if (editor && !(await finder.mayEdit(editor, id))) {
      return no('import-not-yours', { id });
    }
    if (only === 'add') {
      return no('import-there-already', { id });
    }
    // The ID that stayed after merging is the right one.
    const isOld =
      match?.by === 'oldExternalId' ||
      (contactId && values.externalId && (await isOldId(finder, id, values.externalId)));
    if (isOld) {
      values.externalId = contact.externalId;
    }
    const after = { ...contact, ...values };
    // An anonymous contact can stay one, but nobody becomes one.
    if (!after.email && !after.externalId && (contact.email || contact.externalId)) {
      throw notKnown();
    }
    const hasNewEmail = after.email !== contact.email;
    if (hasNewEmail || after.externalId !== contact.externalId) {
      const others = await othersWithEmail(finder, after, contact.sharesEmail && !hasNewEmail);
      if (others.length) {
        return no('contact-email-taken', { field: 'email', id, others });
      }
    }
    const changed = changedDetails(fields, contact, values, filled);
    const isSame =
      !Object.values(changed).some((part) => Object.keys(part).length) &&
      !removeTags.length &&
      (await finder.hasTags(id, addTags));
    const emptied = Object.keys(filled).filter((name) => filled[name] === null);
    const update = { contact, details, values, emptied, changed, match, isSame };
    return { ...update, status: 'updated', candidates: isOld ? [] : candidates };
  } catch (error) {
    return refusalOf(error);
  }
}

const no = (problem: string, more: Partial<Refused> = {}): Refused => ({
  ...{ ...more, status: 'refused', problem },
});

function refusalOf(error: unknown) {
  const { status, code, field } = error as { status?: number; code?: string; field?: string };
  if (!status || !code) {
    throw error;
  }
  return no(code, { field });
}

/** Someone who only sees some contacts would otherwise lose sight of a new one. */
export const ownerFor = (user?: User) =>
  user && !user.admin && user.permissions['contacts.edit'] !== 'all' ? user.id : null;

/**
 * The contact with this ID, or the one that it was merged into. It is never a guess, so it refuses an
 * ID that nobody has. `candidates` are the others with the same external ID.
 */
async function findById(
  finder: Finder,
  given: string,
  { externalId }: Comparable,
): Promise<Awaited<ReturnType<typeof findOne>>> {
  const wrong = (code: string) =>
    Object.assign(fail(400, 'This ID does not fit.', code), { field: 'vocatorId' });
  const parsed = z.uuid().safeParse(given);
  const contact = parsed.success && (await finder.byId(parsed.data));
  if (!contact) {
    throw wrong('import-id-unknown');
  }
  // The file is right about the external ID, also when others have it too. They may be one person.
  const others = externalId ? await finder.byExternalId(externalId) : [];
  const candidates = others.flatMap(({ id }) => (id === contact.id ? [] : [id]));
  return { contact, candidates, match: { by: 'id' } };
}

const isOldId = async (finder: Finder, id: string, externalId: string) =>
  (await finder.byExternalId(externalId)).some((found) => found.id === id && found.isOld);

const refused = (problem: string, field?: string): SavedContact => ({
  ...{ status: 'refused', problem, possibleDuplicates: [] },
  ...(field !== undefined && { field }),
});

/**
 * The one contact that these details are about. First the external ID decides, then the unique fields,
 * the email address, and the rules that people made. The first that finds someone counts. Without a
 * contact, `candidates` are all who can be meant. `match` says what they have in common.
 */
async function findOne(
  finder: Finder,
  details: Comparable,
  { rules, unique }: Rules,
): Promise<{ contact?: Known; candidates: string[]; match?: Match }> {
  const { externalId, email } = details;
  const one = async ({ id }: { id: string }, match: Match) => ({
    match,
    contact: sure(await finder.byId(id)),
    candidates: [],
  });
  const several = (found: Comparable[], match: Match) => ({
    ...{ match, candidates: found.map(({ id }) => id) },
  });
  if (externalId) {
    const found = await finder.byExternalId(externalId);
    const [first] = found;
    if (found.length > 1) {
      return { candidates: found.map(({ id }) => id), match: { by: 'externalId' } };
    }
    if (first) {
      return one(first, { by: first.isOld ? 'oldExternalId' : 'externalId' });
    }
  }

  const byUnique = new Map<string, Comparable>();
  const names = new Set<string>();
  for (const { name } of unique) {
    const value = details.fields[name] as FieldValue | undefined;
    if (value === undefined) {
      continue;
    }
    for (const found of await finder.byUnique(name, value)) {
      if (haveOtherIds(details, found)) {
        continue;
      }
      byUnique.set(found.id, found);
      names.add(name);
    }
  }
  if (byUnique.size) {
    const found = [...byUnique.values()];
    const match: Match = { by: 'unique', fields: [...names] };
    // When the email address points to one of them too, it is clear who is meant.
    const both = found.filter((contact) => email && contact.email === email);
    if (found.length === 1 || both.length === 1) {
      return one(both.length === 1 ? sure(both[0]) : sure(found[0]), match);
    }
    return several(found, match);
  }

  if (email) {
    const all = await finder.byEmail(email);
    const found = all.filter((contact) => !haveOtherIds(details, contact));
    if (found.length === 1) {
      return one(sure(found[0]), { by: 'email' });
    }
    if (found.length > 1) {
      // The newest one without an external ID was added for this address before.
      const before = externalId ? undefined : found.find((contact) => !contact.externalId);
      return before ? one(before, { by: 'email' }) : several(found, { by: 'email' });
    }
  }

  for (const rule of rules) {
    const found = await finder.byRule(rule, details);
    if (!found.length) {
      continue;
    }
    const [first] = found;
    const isClear = found.length === 1 && !haveOtherIds(details, sure(first));
    const match: Match = { by: 'rule', fields: rule.parts.map(({ name }) => name) };
    return rule.action === 'update' && isClear ? one(sure(first), match) : several(found, match);
  }
  return { candidates: [] };
}

/** The contacts with this email address that cannot share it, in the same way as the database says. */
export async function othersWithEmail(
  finder: Finder,
  { id, email, externalId }: Comparable,
  sharesEmail: boolean,
) {
  if (!email) {
    return [];
  }
  const isNew = id === nobody.id;
  return (await finder.byEmail(email))
    .filter((other) => other.id !== id)
    .filter((other) => !externalId || !other.externalId)
    .filter((other) => !(!isNew && other.id > id ? other.sharesEmail : sharesEmail))
    .map((other) => other.id);
}
