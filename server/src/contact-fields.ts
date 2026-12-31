import { Router } from 'express';
import { sql, type ColumnType, type Generated, type Kysely, type RawBuilder } from 'kysely';
import { z } from 'zod';

import type {
  Database,
  FieldCheck,
  NewContactField,
  PluginContext,
  User,
} from '@vocator/plugin-kit/server';

import { daysToRestore, leaveBin, putInBin, type BinKind } from './bin.ts';
import { byPerson, recordBy, type By } from './by.ts';
import { refuseWhileLive } from './campaign-uses.ts';
import { forgetValues } from './contact-events.ts';
import {
  fieldGroupsRouter,
  findGroup,
  findOrAddGroup,
  GroupTitle,
  readGroups,
} from './contact-field-groups.ts';
import { Words } from './email-content.ts';
import { fail, isTaken } from './errors.ts';
import { FieldName, FieldType, type FieldValue, type Option } from './field-types.ts';
import { readValue } from './field-values.ts';
import { guard } from './guards.ts';
import { notAllowed } from './permissions.ts';
import type { PluginFieldType } from './plugins.ts';
import { segmentsWithField } from './segment-uses.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactFields: {
      id: Generated<string>;
      name: ColumnType<string, string, never>;
      title: string;
      type: ColumnType<FieldType, FieldType, never>;
      description: Generated<string>;
      groupId: string;
      position: Generated<number>;
      required: Generated<boolean>;
      isUnique: Generated<boolean>;
      searchable: Generated<boolean>;
      sensitive: Generated<boolean>;
      least: number | null;
      most: number | null;
      maxLength: number | null;
      options: ColumnType<Option[], string | undefined, string>;
      pluginType: ColumnType<string | null, string | null | undefined, never>;
      plugin: string | null;
      pluginTitle: string | null;
      createdAt: Generated<Date>;
      deletedAt: ColumnType<Date | null, never, Date | null>;
    };
    pluginContactFields: { name: string };
  }
}

/** The types of fields of plugins that run now, by the plugin and its key: `hello:stars`. */
export type FieldTypes = Map<string, { base: FieldType; check?: FieldCheck }>;

/** The names that contacts already have, so a merge tag always means one thing. */
const standardNames = ['email', 'external_id', 'first_name', 'last_name', 'phone', 'id', 'owner'];

const Line = (most: number) => Words(most).pipe(z.string().trim());
const Filled = (most: number) => Line(most).pipe(z.string().min(1));
const Options = z
  .array(z.object({ label: Filled(200), value: Filled(200) }))
  .max(1000)
  .refine((options) => new Set(options.map(({ value }) => value)).size === options.length, {
    message: 'Two options have the same value',
    params: { problem: 'same-value' },
  });
export const settings = {
  title: Filled(100),
  description: Line(500),
  required: z.boolean(),
  isUnique: z.boolean(),
  searchable: z.boolean(),
  sensitive: z.boolean(),
  least: z.number().nullable(),
  most: z.number().nullable(),
  maxLength: z.int().min(1).max(10_000).nullable(),
  options: Options,
};
export const ChangedField = z
  .object(settings)
  .partial()
  .extend({
    groupId: z.uuid().optional(),
    /** What comes in the place of an option that is gone: a value that stays, or nothing. */
    replace: z.record(z.string(), z.string().nullable()).optional(),
  });
const NewField = z
  .object(settings)
  .partial()
  .extend({ title: settings.title, name: FieldName, type: FieldType });
export const NewFieldOfPerson = NewField.extend({
  pluginType: z.string().max(200).optional(),
  /** The first group without it. */
  groupId: z.uuid().optional(),
});
const NewFieldOfPlugin = NewField.extend({ group: GroupTitle.optional() });
/** The position after every other field. */
export const atTheEnd = sql<number>`(
  select coalesce(max(position), 0) + 1 from (
    select position from contact_fields union all select position from standard_contact_fields
  ) field
)`;
const Id = z.object({ id: z.uuid() });

interface RouterOptions {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  fieldTypes: FieldTypes;
  /** Looks for duplicates right away, when that is little work. */
  checkFew: () => Promise<void>;
}

/** Whoever works with contacts needs the fields too. */
const reader = guard(({ user }) => {
  if (!user.may('contacts.view') && !user.may('fields.view')) {
    throw notAllowed();
  }
});

/** The routes of custom fields, at `/auth/api/contact-fields`. */
export function contactFieldsRouter({ db, allow, fieldTypes, checkFew }: RouterOptions) {
  const router = Router().use(fieldGroupsRouter(db, allow));

  router.get('/', reader, async ({ user }, response) => {
    const fields = await readFields(db);
    const deleted = user.may('fields.delete')
      ? await db
          .selectFrom('contactFields')
          .select(['id', 'name', 'title', 'type', 'deletedAt'])
          .where('deletedAt', 'is not', null)
          .orderBy('deletedAt', 'desc')
          .execute()
      : [];
    response.json({ fields, groups: await readGroups(db), deleted, daysToRestore });
  });

  router.post('/', allow('fields.edit'), async (request, response) => {
    const field = NewFieldOfPerson.parse(request.body);
    const id = await db
      .transaction()
      .execute((transaction) => addField(transaction, field, byPerson(request), fieldTypes));
    response.status(201).json({ id });
  });

  router.patch('/:id', allow('fields.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const change = ChangedField.parse(request.body);
    await db
      .transaction()
      .execute((transaction) => changeField(transaction, id, change, byPerson(request)));
    // A unique field also says who is the same.
    await checkFew();
    response.json({ id });
  });

  /** What someone has to know before they delete a field. */
  router.get('/:id/use', allow('fields.view'), async ({ params, user }, response) => {
    const { id } = Id.parse(params);
    const field = await db
      .selectFrom('contactFields')
      .select('name')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!field) {
      throw noField();
    }
    const uses = await findUses(db, field.name);
    response.json({
      contacts: await countFilled(db, field.name),
      // Someone who may not see emails, for example, only hears how many there are.
      emails: user.may('emails.view') ? uses.emails : [],
      patterns: user.may('patterns.view') ? uses.patterns : [],
      forms: user.may('forms.view') ? uses.forms : [],
      rules: uses.rules,
      segments: user.may('segments.view') ? uses.segments : [],
      total: countUses(uses),
    });
  });

  router.delete('/:id', allow('fields.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db
      .transaction()
      .execute((transaction) => deleteField(transaction, id, byPerson(request)));
    await checkFew();
    response.json({ id });
  });

  router.post('/:id/restore', allow('fields.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      await leaveBin(transaction, 'field', [id]);
      await restoreField(transaction, id, byPerson(request));
    });
    await checkFew();
    response.json({ id });
  });

  /** Only a deleted field, so nobody erases one by accident. */
  router.delete('/:id/values', allow('fields.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      await leaveBin(transaction, 'field', [id]);
      await eraseField(transaction, id, byPerson(request));
    });
    response.json({ id });
  });

  return router;
}

/** Makes a contact field, and gives its ID. Give it a transaction. */
export async function addField(
  db: Kysely<Database>,
  field: z.infer<typeof NewFieldOfPerson>,
  by: By,
  fieldTypes: FieldTypes,
) {
  if (field.pluginType && fieldTypes.get(field.pluginType)?.base !== field.type) {
    throw fail(400, `There is no type "${field.pluginType}".`, 'no-field-type');
  }
  if (standardNames.includes(field.name)) {
    throw nameTaken();
  }
  checkSettings(field);
  const { options = [], ...rest } = field;
  try {
    const { id } = await db
      .insertInto('contactFields')
      .values({
        ...rest,
        searchable: rest.searchable ?? (rest.isUnique && !rest.sensitive) ?? false,
        options: JSON.stringify(options),
        groupId: await findGroup(db, field.groupId),
        position: atTheEnd,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await recordBy(db, by, 'field.made', { id, name: field.title });
    return id;
  } catch (error) {
    if (isTaken(error)) {
      throw nameTaken();
    }
    throw error;
  }
}

/** Changes what is given, and leaves the rest. Give it a transaction. */
export async function changeField(
  db: Kysely<Database>,
  id: string,
  { replace = {}, options, ...values }: z.infer<typeof ChangedField>,
  by: By,
) {
  const old = await db
    .selectFrom('contactFields')
    .selectAll()
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!old) {
    throw noField();
  }
  // Whoever may not see the values could otherwise open them for themselves.
  if (old.sensitive && values.sensitive === false && !maySeeSensitive(by.user)) {
    throw notAllowed();
  }
  const field = { ...old, ...values, options: options ?? old.options };
  checkSettings(field);
  if (field.groupId !== old.groupId) {
    await findGroup(db, field.groupId);
  }
  await db
    .updateTable('contactFields')
    .set({
      ...values,
      options: JSON.stringify(field.options),
      ...(field.groupId !== old.groupId && { position: atTheEnd }),
    })
    .where('id', '=', id)
    .execute();
  if (options) {
    const sensitive = old.sensitive || field.sensitive;
    await replaceOptions(db, old, options, replace, { by, sensitive });
  }
  if (field.sensitive && !old.sensitive) {
    await forgetValues(db, old.name);
  }
  const searchChanged =
    old.searchable !== field.searchable ||
    old.sensitive !== field.sensitive ||
    (field.searchable && options !== undefined);
  if (searchChanged) {
    await refreshSearch(db, old.name);
  }
  await recordBy(db, by, 'field.changed', { id, name: field.title });
}

/** Someone can still restore it for some time. Give it a transaction. */
export async function deleteField(db: Kysely<Database>, id: string, by: By) {
  const field = await db
    .updateTable('contactFields')
    .set({ deletedAt: new Date() })
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .returning(['name', 'title', 'searchable'])
    .executeTakeFirst();
  if (!field) {
    throw noField();
  }
  if (countUses(await findUses(db, field.name))) {
    throw fail(409, 'Something still uses this field.', 'field-in-use');
  }
  await refuseWhileLive(db, { type: 'field', id: `contact:${field.name}` });
  if (field.searchable) {
    await refreshSearch(db, field.name);
  }
  await putInBin(db, { kind: 'field', id, name: field.title }, by);
  await recordBy(db, by, 'field.deleted', { id, name: field.title });
}

async function restoreField(db: Kysely<Database>, id: string, by: By) {
  const field = await db
    .updateTable('contactFields')
    .set({ deletedAt: null })
    .where('id', '=', id)
    .where('deletedAt', 'is not', null)
    .returning(['name', 'title', 'searchable'])
    .executeTakeFirst();
  if (!field) {
    throw noField();
  }
  if (field.searchable) {
    await refreshSearch(db, field.name);
  }
  await recordBy(db, by, 'field.restored', { id, name: field.title });
}

async function eraseField(db: Kysely<Database>, id: string, by: By) {
  const [title] = await erase(db, [id]);
  if (title === undefined) {
    throw noField();
  }
  await recordBy(db, by, 'field.erased', { id, name: title });
}

/** Contact fields have their own list too, under Settings, and `cleanup:run` erases the old ones. */
export const fieldInBin = (checkFew: () => Promise<void>): BinKind => ({
  ...{ id: 'field', permission: 'fields.delete', hasOwnCommand: true, records: true },
  ...{ restore: restoreField, erase: eraseField, afterRestore: checkFew },
});

export const readFields = (db: Kysely<Database>) =>
  db
    .selectFrom('contactFields')
    .innerJoin('contactFieldGroups', 'contactFieldGroups.id', 'contactFields.groupId')
    .select(['contactFields.id', 'name', 'contactFields.title', 'type', 'description', 'groupId'])
    .select(['required', 'isUnique', 'searchable', 'sensitive', 'least', 'most', 'maxLength'])
    .select(['options', 'pluginType', 'pluginTitle'])
    .where('deletedAt', 'is', null)
    .orderBy('contactFieldGroups.position')
    .orderBy('contactFields.position')
    .orderBy('name')
    .execute();

export type ContactField = Awaited<ReturnType<typeof readFields>>[number];

export const maySeeSensitive = (user: Pick<User, 'may'>) => user.may('contacts.sensitive');

/** What a plugin says about a field is checked in the same way as what a person fills in. */
export async function addPluginField(
  db: Kysely<Database>,
  plugin: { id: string; title: string; types: PluginFieldType[] },
  given: NewContactField,
) {
  const { fieldType } = given;
  const own = plugin.types.find(({ key }) => key === fieldType);
  if (fieldType && own?.base !== given.type) {
    throw new Error(`"${fieldType}" is not a type of field with the base "${given.type}".`);
  }
  const { options = [], group, ...field } = NewFieldOfPlugin.parse(given);
  const start = `${plugin.id.replaceAll('-', '_')}_`;
  if (!field.name.startsWith(start)) {
    throw new Error(`The name of the contact field "${field.name}" has to start with "${start}".`);
  }
  checkSettings({ ...field, options });
  await db.transaction().execute(async (transaction) => {
    // Only the first time. After that, it is up to the people who work with it.
    const { numInsertedOrUpdatedRows: isNew } = await transaction
      .insertInto('pluginContactFields')
      .values({ name: field.name })
      .onConflict((conflict) => conflict.doNothing())
      .executeTakeFirstOrThrow();
    if (!isNew) {
      return;
    }
    await transaction
      .insertInto('contactFields')
      .values({
        ...field,
        ...{ options: JSON.stringify(options), position: atTheEnd },
        groupId: await (group ? findOrAddGroup(transaction, group) : findGroup(transaction)),
        ...{ plugin: plugin.id, pluginTitle: plugin.title },
        pluginType: own && `${plugin.id}:${own.key}`,
      })
      .execute();
  });
}

/** Leaves out what is deleted, and what this person may not see. The names of those are apart. */
export function visibleValues(
  fields: ContactField[],
  values: Record<string, FieldValue>,
  user: Pick<User, 'may'>,
) {
  const maySee = maySeeSensitive(user);
  return Object.fromEntries(
    fields.flatMap(({ name, sensitive }) =>
      values[name] === undefined || (sensitive && !maySee) ? [] : [[name, values[name]]],
    ),
  );
}

/**
 * Checks the values that someone filled in, and gives what to save. `null` empties a field. A field
 * that has to be filled in only counts for a new contact, and for a field that someone changes.
 */
export function readValues(
  fields: ContactField[],
  given: Record<string, unknown>,
  user: Pick<User, 'may'>,
  isNew: boolean,
  types: FieldTypes,
) {
  const values: Record<string, FieldValue | null> = {};
  for (const [name, value] of Object.entries(given)) {
    const field = fields.find((field) => field.name === name);
    if (!field) {
      throw fail(400, `There is no field "${name}".`, 'no-field');
    }
    if (field.sensitive && !maySeeSensitive(user)) {
      throw notAllowed();
    }
    try {
      const read = readValue(field, value);
      // A sensitive value never goes to a plugin.
      const type = field.sensitive ? undefined : types.get(field.pluginType ?? '');
      // What the plugin makes of it still has to fit.
      values[name] = read !== null && type?.check ? readValue(field, type.check(read)) : read;
    } catch {
      throw wrongValue(field, 'field-value');
    }
  }
  for (const field of fields) {
    // Someone who may not see a field cannot be asked to fill it in.
    if (!field.required || (field.sensitive && !maySeeSensitive(user))) {
      continue;
    }
    const empty = isNew ? values[field.name] == null : values[field.name] === null;
    if (empty) {
      throw wrongValue(field, 'field-required');
    }
  }
  return values;
}

const wrongValue = ({ name, title }: ContactField, code: string) =>
  Object.assign(fail(400, `The value of "${title}" does not fit.`, code), { field: name });

/** Erases what was deleted too long ago. */
export async function eraseOldFields(db: Kysely<Database>) {
  await db.transaction().execute(async (transaction) => {
    const old = await transaction
      .selectFrom('contactFields')
      .select('id')
      .where('deletedAt', '<', sql<Date>`now() - ${daysToRestore} * interval '1 day'`)
      .execute();
    if (old.length) {
      const ids = old.map(({ id }) => id);
      await leaveBin(transaction, 'field', ids);
      await erase(transaction, ids);
    }
  });
}

async function erase(db: Kysely<Database>, ids: string[]) {
  const erased = await db
    .deleteFrom('contactFields')
    .where('id', 'in', ids)
    .where('deletedAt', 'is not', null)
    .returning(['name', 'title'])
    .execute();
  for (const { name } of erased) {
    await sql`
      update contacts set fields = fields - ${name}::text where fields ? ${name}`.execute(db);
    await forgetValues(db, name);
    await sql`
      update sent_emails set filled = filled - ${[`contact:${name}`, `contact:${name}.value`]}::text[]
      where filled ?| ${[`contact:${name}`, `contact:${name}.value`]}::text[]`.execute(db);
  }
  return erased.map(({ title }) => title);
}

function checkSettings({
  type,
  least,
  most,
  options = [],
  searchable,
  sensitive,
}: {
  type: FieldType;
  least?: number | null;
  most?: number | null;
  options?: Option[];
  searchable?: boolean;
  sensitive?: boolean;
}) {
  if (least != null && most != null && least > most) {
    throw fail(400, 'The lowest number is higher than the highest.', 'field-range');
  }
  if ((type === 'choice' || type === 'choices') !== options.length > 0) {
    throw fail(400, 'Only a field with choices has options, at least one.', 'field-options');
  }
  if (searchable && sensitive) {
    throw fail(400, 'A sensitive field cannot be searched.', 'field-sensitive-search');
  }
}

/** Nobody keeps a value that is no option any more. */
async function replaceOptions(
  db: Kysely<Database>,
  { name, type, options: before }: { name: string; type: FieldType; options: Option[] },
  after: Option[],
  replace: Record<string, string | null>,
  { by, sensitive }: { by: By; sensitive: boolean },
) {
  /** Every contact that it changes gets a line in the timeline. */
  const told = (update: RawBuilder<unknown>) =>
    sql`
      with changed as (
        ${update} returning contacts.id, old.fields -> ${name}::text as before,
          new.fields -> ${name}::text as after
      )
      insert into contact_events (contact_id, kind, user_id, user_name, details)
      select id, 'contact.changed', ${by.userId ?? null}::uuid,
        (select name from users where id = ${by.userId ?? null}::uuid),
        ${JSON.stringify(by.app ? { app: by.app } : {})}::jsonb || jsonb_build_object(
        'reason', 'option',
        'fields', jsonb_build_object(${name}::text, ${
          sensitive ? sql`null` : sql`jsonb_build_array(before, after)`
        })
      ) from changed`.execute(db);
  const gone = before.filter(({ value }) => !after.some((option) => option.value === value));
  for (const { value } of gone) {
    // A rule never changes by itself, because then other people would be in the segment.
    if ((await segmentsWithField(db, name, value)).length) {
      throw fail(409, `A segment uses the option "${value}".`, 'option-in-segment');
    }
    const holds = type === 'choices' ? [value] : value;
    const used = sql<boolean>`fields @> ${JSON.stringify({ [name]: holds })}::jsonb`;
    const next = replace[value];
    if (next === undefined) {
      const user = await db.selectFrom('contacts').select('id').where(used).limit(1).execute();
      if (user.length) {
        throw fail(409, `The option "${value}" is in use.`, 'option-in-use');
      }
      continue;
    }
    if (next !== null && !after.some((option) => option.value === next)) {
      throw fail(400, `"${next}" is no option.`, 'no-option');
    }
    if (type === 'choice') {
      await told(sql`
        update contacts set changed_at = now(), fields = ${
          next === null
            ? sql`fields - ${name}::text`
            : sql`jsonb_set(fields, array[${name}::text], to_jsonb(${next}::text))`
        } where ${used}`);
      continue;
    }
    // In the order that it had, and never the same one twice.
    await told(sql`
      update contacts set changed_at = now(), fields = case when kept.list is null then fields - ${name}::text
        else jsonb_set(fields, array[${name}::text], kept.list) end
      from (
        select id as contact_id, (
          select jsonb_agg(value order by place) from (
            select value, min(place) as place from (
              select case when value = ${value} then ${next}::text else value end as value, place
              from jsonb_array_elements_text(fields -> ${name}::text)
                with ordinality one(value, place)
            ) changed where value is not null group by value
          ) single
        ) as list
        from contacts where ${used}
      ) kept where contacts.id = kept.contact_id`);
  }
}

/** The trigger on `fields` makes the text for the search box again. */
const refreshSearch = (db: Kysely<Database>, name: string) =>
  sql`update contacts set fields = fields where fields ? ${name}`.execute(db);

async function countFilled(db: Kysely<Database>, name: string) {
  const { total } = await db
    .selectFrom('contacts')
    .select((row) => row.fn.countAll<string>().as('total'))
    .where(sql<boolean>`fields ? ${name}`)
    .executeTakeFirstOrThrow();
  return Number(total);
}

/**
 * The segments with a rule about this field, the forms that fill it, and the emails and patterns with a merge tag of it: in the
 * draft, or in what people get now. Older versions do not count, because putting one back gives a warning.
 */
async function findUses(db: Kysely<Database>, name: string) {
  // As a field in a text, and as a tag in a link or in code.
  const tag = `("field": "|\\{\\{\\s*)contact:${name}(\\.value)?\\s*["|}]`;
  interface Use {
    id: string;
    name: string;
  }
  const { rows: emails } = await sql<Use>`
    select id, name from emails
    where deleted_at is null and (draft::text ~ ${tag} or (
      select content::text from email_versions where email_id = emails.id
      order by number desc limit 1
    ) ~ ${tag})
    order by lower(name), id`.execute(db);
  const { rows: patterns } = await sql<Use>`
    select id, name from patterns
    where deleted_at is null and (draft::text ~ ${tag} or published::text ~ ${tag})
    order by lower(name), id`.execute(db);
  const rules = await db
    .selectFrom('duplicateRules')
    .select('id')
    .where(sql<boolean>`fields @> ${JSON.stringify([{ name }])}::jsonb`)
    .execute();
  const segments = await segmentsWithField(db, name);
  const field = JSON.stringify({ name });
  const asks = (content: string) =>
    sql.join(
      ['$.blocks[*]', '$.blocks[*].columns[*].blocks[*]'].map(
        (blocks) =>
          sql`jsonb_path_exists(${sql.ref(content)}, ${`${blocks} ? (@.field == $name)`}::jsonpath, ${field}::jsonb)`,
      ),
      sql` or `,
    );
  const { rows: forms } = await sql<Use>`
    select id, name from forms
    where deleted_at is null and (${asks('draft')} or ${asks('published')})
    order by lower(name), id`.execute(db);
  return { emails, patterns, forms, segments, rules: rules.length };
}

const countUses = ({
  emails,
  patterns,
  forms,
  segments,
  rules,
}: Awaited<ReturnType<typeof findUses>>) =>
  emails.length + patterns.length + forms.length + segments.length + rules;

const noField = () => fail(404, 'This field does not exist.', 'no-field');
const nameTaken = () => fail(409, 'There is already a field with this name.', 'field-name-taken');
