import { Router } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { byPerson, recordBy, type By } from './by.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactFieldGroups: { id: Generated<string>; title: Generated<string>; position: number };
    standardContactFields: { name: string; groupId: string; position: number };
  }
}

/** A tab on the contact page. */
export interface FieldGroup {
  id: string;
  /** Empty for the first group of Vocator, as long as nobody renamed it. */
  title: string;
  /** The names in their order, of the fields that every contact has and of the others. */
  fields: string[];
}

export const GroupTitle = Words(100).pipe(z.string().trim().min(1));
const Named = z.object({ title: GroupTitle });
export const Layout = z.object({
  groups: z
    .array(z.object({ id: z.uuid(), fields: z.array(z.string().max(100)).max(1000) }))
    .min(1)
    .max(200),
});
const Id = z.object({ id: z.uuid() });

/** The routes of the groups, at `/auth/api/contact-fields`. */
export function fieldGroupsRouter(db: Kysely<Database>, allow: PluginContext['allow']) {
  const router = Router();

  router.post('/groups', allow('fields.edit'), async (request, response) => {
    const { title } = Named.parse(request.body);
    const id = await db
      .transaction()
      .execute((transaction) => makeGroup(transaction, title, byPerson(request)));
    response.status(201).json({ id });
  });

  router.patch('/groups/:id', allow('fields.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { title } = Named.parse(request.body);
    await db
      .transaction()
      .execute((transaction) => renameGroup(transaction, id, title, byPerson(request)));
    response.json({ id });
  });

  router.delete('/groups/:id', allow('fields.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db
      .transaction()
      .execute((transaction) => deleteGroup(transaction, id, byPerson(request)));
    response.json({ id });
  });

  router.put('/layout', allow('fields.edit'), async (request, response) => {
    const { groups } = Layout.parse(request.body);
    await db
      .transaction()
      .execute((transaction) => arrangeFields(transaction, groups, byPerson(request)));
    response.json({});
  });

  return router;
}

/** Makes a group at the end, and gives its ID. Give it a transaction, like the others here. */
export async function makeGroup(db: Kysely<Database>, title: string, by: By) {
  await lock(db);
  const id = await addGroup(db, title);
  await recordBy(db, by, 'field-group.made', { id, name: title });
  return id;
}

export async function renameGroup(db: Kysely<Database>, id: string, title: string, by: By) {
  await lock(db);
  await checkTitle(db, title, id);
  const { numUpdatedRows } = await db
    .updateTable('contactFieldGroups')
    .set({ title })
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  if (!numUpdatedRows) {
    throw noGroup();
  }
  await recordBy(db, by, 'field-group.renamed', { id, name: title });
}

/** Never deletes a field. They go to the end of the first group that is left. */
export async function deleteGroup(db: Kysely<Database>, id: string, by: By) {
  await lock(db);
  const groups = await readGroups(db);
  const gone = groups.find((group) => group.id === id);
  if (!gone) {
    throw noGroup();
  }
  const [first, ...others] = groups.filter((group) => group !== gone);
  if (!first) {
    throw fail(409, 'There has to be one group.', 'last-field-group');
  }
  const fields = [...first.fields, ...gone.fields];
  await saveLayout(db, [{ ...first, fields }, ...others]);
  // Someone can still restore a field that is deleted.
  await db
    .updateTable('contactFields')
    .set({ groupId: first.id })
    .where('groupId', '=', id)
    .execute();
  await db.deleteFrom('contactFieldGroups').where('id', '=', id).execute();
  await recordBy(db, by, 'field-group.deleted', { id, name: gone.title });
}

/** The order of the groups, and which fields are in each. What is not in it stays where it is. */
export async function arrangeFields(
  db: Kysely<Database>,
  groups: Pick<FieldGroup, 'id' | 'fields'>[],
  by: By,
) {
  await lock(db);
  const before = await readGroups(db);
  if (groups.some(({ id }) => !before.some((group) => group.id === id))) {
    throw noGroup();
  }
  await saveLayout(db, groups);
  const titles = await db
    .selectFrom('contactFields')
    .select(['id', 'name', 'title'])
    .where('deletedAt', 'is', null)
    .execute();
  for (const { id, title, fields } of await readGroups(db)) {
    const old = sure(before.find((group) => group.id === id)).fields;
    for (const name of fields.filter((name) => !old.includes(name))) {
      const field = titles.find((field) => field.name === name);
      const subject = { id: field?.id, name: field?.title ?? name };
      await recordBy(db, by, 'field.moved', subject, { group: title });
    }
  }
}

export async function readGroups(db: Kysely<Database>): Promise<FieldGroup[]> {
  const { rows } = await sql<FieldGroup>`
    select id, title, coalesce(
      (
        select json_agg(name order by position, name) from (
          select name, position, group_id from contact_fields where deleted_at is null
          union all select name, position, group_id from standard_contact_fields
        ) field where group_id = contact_field_groups.id
      ),
      '[]'
    ) as fields
    from contact_field_groups order by position, id`.execute(db);
  return rows;
}

/** The group of a new field: the one that someone chose, or the first one. */
export async function findGroup(db: Kysely<Database>, id?: string) {
  const group = await db
    .selectFrom('contactFieldGroups')
    .select('id')
    .$if(id !== undefined, (query) => query.where('id', '=', sure(id)))
    .orderBy('position')
    .orderBy('id')
    .limit(1)
    // Nobody can delete it before the field is in it.
    .forKeyShare()
    .executeTakeFirst();
  if (!group) {
    throw noGroup();
  }
  return group.id;
}

/** For the field of a plugin: the group with this title, which it makes when there is none. */
export async function findOrAddGroup(db: Kysely<Database>, title: string) {
  await lock(db);
  return (await withTitle(db, title)) ?? (await addGroup(db, title));
}

async function addGroup(db: Kysely<Database>, title: string) {
  await checkTitle(db, title);
  const { id } = await db
    .insertInto('contactFieldGroups')
    .values({
      title,
      position: sql<number>`(select coalesce(max(position), 0) + 1 from contact_field_groups)`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function withTitle(db: Kysely<Database>, title: string) {
  const group = await db
    .selectFrom('contactFieldGroups')
    .select('id')
    .where(sql<boolean>`lower(title) = lower(${title})`)
    .executeTakeFirst();
  return group?.id;
}

async function checkTitle(db: Kysely<Database>, title: string, own?: string) {
  const other = await withTitle(db, title);
  if (other && other !== own) {
    throw fail(409, 'There is already a group with this name.', 'field-group-taken');
  }
}

/** Numbers all fields through the groups, so the order of the fields alone is the same one. */
async function saveLayout(db: Kysely<Database>, groups: Pick<FieldGroup, 'id' | 'fields'>[]) {
  const ids = groups.map(({ id }) => id);
  await sql`
    update contact_field_groups set position = wanted.position
    from unnest(${ids}::uuid[]) with ordinality wanted(id, position)
    where contact_field_groups.id = wanted.id`.execute(db);
  const places = groups.flatMap(({ id, fields }) => fields.map((name) => ({ id, name })));
  const wanted = sql`
    unnest(${places.map(({ id }) => id)}::uuid[], ${places.map(({ name }) => name)}::text[])
      with ordinality wanted(group_id, name, position)`;
  await sql`
    update contact_fields set group_id = wanted.group_id, position = wanted.position
    from ${wanted} where contact_fields.name = wanted.name and deleted_at is null`.execute(db);
  await sql`
    update standard_contact_fields set group_id = wanted.group_id, position = wanted.position
    from ${wanted} where standard_contact_fields.name = wanted.name`.execute(db);
}

/** One change at a time, so two people never save half of each other's order. */
const lock = (db: Kysely<Database>) =>
  sql`lock table contact_field_groups in share row exclusive mode`.execute(db);

const noGroup = () => fail(404, 'This group does not exist any more.', 'no-field-group');
