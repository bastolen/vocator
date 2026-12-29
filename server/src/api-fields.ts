import { z } from 'zod';

import type { ApiRequest } from '@vocator/plugin-kit/server';

import { refuse } from './api-errors.ts';
import {
  apiRequest,
  fieldFromApi,
  fieldToApi,
  Page,
  pageOf,
  readCursor,
  type ApiTools,
} from './api-request.ts';
import { byApp } from './by.ts';
import {
  arrangeFields,
  deleteGroup,
  GroupTitle,
  makeGroup,
  readGroups,
  renameGroup,
} from './contact-field-groups.ts';
import {
  addField,
  changeField,
  deleteField,
  readFields,
  settings,
  type ContactField,
} from './contact-fields.ts';
import { FieldName, FieldType } from './field-types.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid().describe('The ID of the contact field.') });
const GroupId = z.object({ id: z.uuid().describe('The ID of the group.') });

const Field = z.object({
  id: z.uuid(),
  name: z.string().describe('What contacts have it under in `fields`. It never changes.'),
  title: z.string().describe('What people see.'),
  description: z.string(),
  type: FieldType.describe('It never changes.'),
  pluginType: z.string().nullable().describe('The type of a plugin, such as `hello:stars`.'),
  groupId: z.uuid().describe('The group with this field, which is a tab on the page of a contact.'),
  required: z.boolean().describe('Counts for new contacts, and when someone changes this field.'),
  unique: z.boolean().describe('Helps to find contacts that are the same person.'),
  searchable: z
    .boolean()
    .describe('Whether the search box above the list of contacts looks in it.'),
  sensitive: z.boolean().describe('Only who may see sensitive fields gets the value.'),
  minimum: z.number().nullable().describe('The lowest number.'),
  maximum: z.number().nullable().describe('The highest number.'),
  maxLength: z.int().nullable().describe('The most characters of a text.'),
  options: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .describe('For `choice` and `choices`. People read the label, and contacts have the value.'),
});

/** What someone can always change. The same rules as in the settings check each of them. */
const Settings = z.strictObject({
  title: settings.title.describe('What people see.'),
  description: settings.description.describe('Shows below the field when someone fills it in.'),
  groupId: z.uuid().describe('Without it, a new field goes to the first group.'),
  required: settings.required,
  unique: settings.isUnique,
  searchable: settings.searchable,
  sensitive: settings.sensitive,
  minimum: settings.least.describe('The lowest number.'),
  maximum: settings.most.describe('The highest number.'),
  maxLength: settings.maxLength.describe('The most characters of a text.'),
  options: settings.options.describe(
    'For `choice` and `choices`, all options in their order. What is not in the list goes away.',
  ),
});
const NewField = Settings.partial().extend({
  title: Settings.shape.title,
  name: FieldName.describe(
    'Small letters, numbers and underscores, such as `favorite_course`. You cannot change it later.',
  ),
  type: FieldType.describe('You cannot change it later.'),
  pluginType: z
    .string()
    .max(200)
    .optional()
    .describe('The type of a plugin, such as `hello:stars`.'),
});
const FieldChange = Settings.partial().extend({
  replace: z
    .record(z.string(), z.string().nullable())
    .optional()
    .describe(
      'For options that go away: the value that contacts get in its place, or `null` for none. For example `{ "old": "new" }`.',
    ),
});

const Group = z.object({
  id: z.uuid(),
  title: z.string().describe('Empty for the first group, as long as nobody gave it a name.'),
  fields: z
    .array(z.string())
    .describe('The fields in their order, such as `firstName` and `fields.favorite_course`.'),
});
const Named = z.strictObject({ title: GroupTitle });

const example = {
  field: {
    id: '0199f1d0-3c5a-7e21-a6d4-1b9e8f7c2a30',
    ...{
      name: 'favorite_course',
      title: 'Favorite course',
      description: '',
      type: 'choice' as const,
    },
    ...{ pluginType: null, groupId: '0199f1cf-90b2-7a4c-8e17-5d3c6b2a1f08' },
    ...{ required: false, unique: false, searchable: true, sensitive: false },
    ...{ minimum: null, maximum: null, maxLength: null },
    options: [
      { label: 'Ceramics', value: 'ceramics' },
      { label: 'Life drawing', value: 'drawing' },
    ],
  },
  group: {
    id: '0199f1cf-90b2-7a4c-8e17-5d3c6b2a1f08',
    title: 'Courses',
    fields: ['fields.favorite_course'],
  },
};

/** What other systems can do with contact fields and their groups. */
export const fieldRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'contact-fields.list': apiRequest({
    ...{ method: 'GET', path: '/contact-fields', permission: 'fields.view' },
    title: 'List contact fields',
    description:
      'Gives the fields that people made for contacts, in the order of their names. What every contact has, such as an email address, is not in it. The groups say how they are on the page of a contact.',
    query: Page,
    answer: pageOf(Field),
    example: { answer: { data: [example.field], next: null } },
    async run({ db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([FieldName])) ?? [];
      const rows = (await readFields(db))
        .filter(({ name }) => from === undefined || name > from)
        .toSorted((one, other) => (one.name < other.name ? -1 : 1));
      return tools.page(rows, '/contact-fields', {}, ({ name }) => [name], toField);
    },
  }),

  'contact-fields.read': apiRequest({
    ...{ method: 'GET', path: '/contact-fields/{id}', permission: 'fields.view' },
    title: 'Get a contact field',
    description: 'Gives one contact field.',
    params: Id,
    answer: Field,
    example: { answer: example.field },
    run: async ({ db, params }) => toField(await oneField(db, params.id)),
  }),

  'contact-fields.add': apiRequest({
    ...{ method: 'POST', path: '/contact-fields', permission: 'fields.edit' },
    title: 'Add a contact field',
    description: 'Adds a field at the end of a group. Every contact has it from then on.',
    body: NewField,
    answer: Field,
    example: {
      body: {
        ...{ name: 'favorite_course', title: 'Favorite course', type: 'choice' },
        options: example.field.options,
      },
      answer: example.field,
    },
    async run({ app, db, address, body: { name, type, pluginType, ...given }, afterwards }) {
      const field = { name, type, pluginType, ...fromSettings(given), title: given.title };
      const id = await addField(db, field, byApp(app, address), tools.fieldTypes);
      afterwards(tools.checkFew);
      return toField(await oneField(db, id));
    },
  }),

  'contact-fields.change': apiRequest({
    ...{ method: 'PATCH', path: '/contact-fields/{id}', permission: 'fields.edit' },
    title: 'Change a contact field',
    description:
      'Changes what you send, and leaves the rest. When contacts have an option that goes away, say in `replace` what comes in its place. Only an app that may see sensitive fields can make one not sensitive.',
    params: Id,
    body: FieldChange,
    answer: Field,
    example: {
      body: {
        options: [{ label: 'Ceramics', value: 'ceramics' }],
        replace: { drawing: null },
      },
      answer: { ...example.field, options: [{ label: 'Ceramics', value: 'ceramics' }] },
    },
    async run({ app, db, address, params, body: { replace, ...given }, afterwards }) {
      await oneField(db, params.id);
      const change = { ...fromSettings(given), replace };
      await changeField(db, params.id, change, byApp(app, address));
      afterwards(tools.checkFew);
      return toField(await oneField(db, params.id));
    },
  }),

  'contact-fields.delete': apiRequest({
    ...{ method: 'DELETE', path: '/contact-fields/{id}', permission: 'fields.delete' },
    title: 'Delete a contact field',
    description:
      'Takes a field away from every contact. That does not work while an email, a pattern, a segment or a duplicate rule uses it. For 30 days, someone can restore it with its values in Vocator. Until then, another field cannot get its name.',
    params: Id,
    async run({ app, db, address, params, afterwards }) {
      await oneField(db, params.id);
      await deleteField(db, params.id, byApp(app, address));
      afterwards(tools.checkFew);
    },
  }),

  'contact-field-groups.list': apiRequest({
    ...{ method: 'GET', path: '/contact-field-groups', permission: 'fields.view' },
    title: 'List groups of contact fields',
    description:
      'Gives the groups in their order, each with its fields. A group is a tab on the page of a contact.',
    query: Page,
    answer: pageOf(Group),
    example: { answer: { data: [example.group], next: null } },
    async run({ db, query: { after } }) {
      const [place, id] = readCursor(after, z.tuple([z.int(), z.uuid()])) ?? [];
      const places = await db.selectFrom('contactFieldGroups').select(['id', 'position']).execute();
      const placeOf = (id: string) => sure(places.find((group) => group.id === id)).position;
      const rows = (await readGroups(db))
        .map((group) => ({ ...group, place: placeOf(group.id) }))
        .filter((group) =>
          place === undefined
            ? true
            : group.place > place || (group.place === place && group.id > sure(id)),
        );
      return tools.page(rows, '/contact-field-groups', {}, ({ place, id }) => [place, id], toGroup);
    },
  }),

  'contact-field-groups.add': apiRequest({
    ...{ method: 'POST', path: '/contact-field-groups', permission: 'fields.edit' },
    title: 'Add a group of contact fields',
    description: 'Adds a group after the others. It is empty until you move a field to it.',
    body: Named,
    answer: Group,
    example: { body: { title: 'Courses' }, answer: { ...example.group, fields: [] } },
    async run({ app, db, address, body: { title } }) {
      const id = await makeGroup(db, title, byApp(app, address));
      return { id, title, fields: [] };
    },
  }),

  'contact-field-groups.change': apiRequest({
    ...{ method: 'PATCH', path: '/contact-field-groups/{id}', permission: 'fields.edit' },
    title: 'Rename a group of contact fields',
    description: 'Gives a group another name.',
    params: GroupId,
    body: Named,
    answer: Group,
    example: { body: { title: 'Courses' }, answer: example.group },
    async run({ app, db, address, params: { id }, body: { title } }) {
      await renameGroup(db, id, title, byApp(app, address));
      return toGroup(sure((await readGroups(db)).find((group) => group.id === id)));
    },
  }),

  'contact-field-groups.delete': apiRequest({
    ...{ method: 'DELETE', path: '/contact-field-groups/{id}', permission: 'fields.edit' },
    title: 'Delete a group of contact fields',
    description:
      'Deletes a group and keeps its fields, which go to the end of the first group that is left. The only group stays.',
    params: GroupId,
    run: ({ app, db, address, params }) => deleteGroup(db, params.id, byApp(app, address)),
  }),

  'contact-field-groups.arrange': apiRequest({
    ...{ method: 'PUT', path: '/contact-field-groups', permission: 'fields.edit' },
    title: 'Arrange contact fields',
    description:
      'Puts the groups in this order, and the fields of each in this order. A field can also go to another group. Send all groups with all their fields, because what you leave out keeps its old place in the order.',
    body: z.strictObject({
      groups: z
        .array(z.strictObject({ id: z.uuid(), fields: z.array(z.string().max(100)).max(1000) }))
        .min(1)
        .max(200),
    }),
    answer: z.object({ groups: z.array(Group) }),
    example: {
      body: { groups: [{ id: example.group.id, fields: example.group.fields }] },
      answer: { groups: [example.group] },
    },
    async run({ app, db, address, body }) {
      const known = (await readGroups(db)).flatMap(({ fields }) => fields);
      const groups = body.groups.map(({ id, fields }, index) => ({
        id,
        fields: fields.map((path, place) => {
          const name = fieldFromApi(path);
          if (name !== undefined && known.includes(name)) {
            return name;
          }
          const field = `groups.${index}.fields.${place}`;
          throw refuse('no-field', { errors: [{ field, message: 'Unknown' }] });
        }),
      }));
      await arrangeFields(db, groups, byApp(app, address));
      return { groups: (await readGroups(db)).map(toGroup) };
    },
  }),
});

async function oneField(db: Parameters<typeof readFields>[0], id: string) {
  const field = (await readFields(db)).find((field) => field.id === id);
  if (!field) {
    throw refuse('not-found', { detail: 'There is no contact field with this ID.' });
  }
  return field;
}

function toField(field: ContactField): z.infer<typeof Field> {
  const { id, name, title, description, type, pluginType, groupId, options } = field;
  const { required, isUnique, searchable, sensitive, least, most, maxLength } = field;
  return {
    ...{ id, name, title, description, type, pluginType, groupId, options },
    ...{ required, unique: isUnique, searchable, sensitive },
    ...{ minimum: least, maximum: most, maxLength },
  };
}

/** The names that Vocator itself has for them. What was not sent is not in it. */
function fromSettings({ unique, minimum, maximum, ...rest }: Partial<z.infer<typeof Settings>>) {
  return {
    ...rest,
    ...(unique !== undefined && { isUnique: unique }),
    ...(minimum !== undefined && { least: minimum }),
    ...(maximum !== undefined && { most: maximum }),
  };
}

const toGroup = ({ id, title, fields }: z.infer<typeof Group>) => ({
  ...{ id, title },
  fields: fields.map(fieldToApi),
});
