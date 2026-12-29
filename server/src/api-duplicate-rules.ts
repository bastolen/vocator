import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiRequest, Database } from '@vocator/plugin-kit/server';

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
import { readFields } from './contact-fields.ts';
import { addRule, changeRule, deleteRule, noRule, orderRules } from './duplicates-routes.ts';
import { prepare } from './duplicates.ts';
import { mostFields } from './match-kinds.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid().describe('The ID of the rule.') });

const RuleField = z.object({
  field: z.string().describe('Such as `firstName`, `phone` or `fields.birthdate`.'),
  match: z
    .string()
    .describe(
      'How to compare it. `exact` looks at every character. `text` does not look at capitals, accents, spaces and punctuation, and `phone` compares numbers in the international format. A plugin can add more, such as `hello:vowels`.',
    ),
  emptyIsSame: z.boolean().describe('Whether two empty fields are the same too.'),
});
const action = z
  .enum(['show', 'update'])
  .describe(
    'What happens when new details match a contact: `show` adds a contact and shows both as possible duplicates, and `update` changes the contact that is there.',
  );
const Rule = z.object({
  id: z.uuid(),
  fields: z.array(RuleField).describe('All of them have to match.'),
  action,
  checked: z
    .boolean()
    .describe('Whether Vocator has compared the contacts that were there already with this rule.'),
  works: z.boolean().describe('It does not while the plugin that compares a field is off.'),
});
const fields = z
  .array(
    z.strictObject({
      field: RuleField.shape.field.max(100),
      match: RuleField.shape.match.max(200),
      emptyIsSame: RuleField.shape.emptyIsSame.default(false),
    }),
  )
  .min(1)
  .max(mostFields)
  .refine((fields) => new Set(fields.map(({ field }) => field)).size === fields.length, {
    message: 'A field is in it twice.',
  })
  .describe('All of them have to match.');
const NewRule = z.strictObject({ fields, action });

const example = {
  id: '0199f1e2-6b1d-7f3a-92c8-4e7d5a9b3c61',
  fields: [
    { field: 'lastName', match: 'text', emptyIsSame: false },
    { field: 'fields.birthdate', match: 'exact', emptyIsSame: false },
  ],
  action: 'show' as const,
  ...{ checked: true, works: true },
};

/** What other systems can do with duplicate rules. */
export const duplicateRuleRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'duplicate-rules.list': apiRequest({
    ...{ method: 'GET', path: '/duplicate-rules', permission: 'duplicates.view' },
    title: 'List duplicate rules',
    description:
      'Gives the rules that say when two contacts may be the same person, in their order. The first one that matches decides. Before these, Vocator always looks at the external ID, unique fields and the email address.',
    query: Page,
    answer: pageOf(Rule),
    example: { answer: { data: [example], next: null } },
    async run({ db, query: { after } }) {
      const [position, id] = readCursor(after, z.tuple([z.int(), z.uuid()])) ?? [];
      const rows = await readRules(db)
        .$if(position !== undefined, (query) =>
          query.where((row) =>
            row.or([
              row('position', '>', sure(position)),
              row.and([row('position', '=', sure(position)), row('id', '>', sure(id))]),
            ]),
          ),
        )
        .limit(tools.pageSize + 1)
        .execute();
      const toRule = await ruleMaker(db, tools);
      const placeOf = ({ position, id }: Row) => [position, id];
      return tools.page(rows, '/duplicate-rules', {}, placeOf, toRule);
    },
  }),

  'duplicate-rules.read': apiRequest({
    ...{ method: 'GET', path: '/duplicate-rules/{id}', permission: 'duplicates.view' },
    title: 'Get a duplicate rule',
    description: 'Gives one duplicate rule.',
    params: Id,
    answer: Rule,
    example: { answer: example },
    run: ({ db, params }) => oneRule(db, params.id, tools),
  }),

  'duplicate-rules.add': apiRequest({
    ...{ method: 'POST', path: '/duplicate-rules', permission: 'duplicates.edit' },
    title: 'Add a duplicate rule',
    description:
      'Adds a rule after the others. Vocator then also compares the contacts that are there already. With many contacts, the command `duplicate:find` does that. At least one field has to be filled in, and a rule with `update` can only have fields with `exact`.',
    body: NewRule,
    answer: Rule,
    example: {
      body: { fields: example.fields, action: 'show' },
      answer: { ...example, checked: false },
    },
    async run({ app, db, address, body, afterwards }) {
      const rule = { action: body.action, fields: fromApi(body.fields) };
      const id = await addRule(db, rule, byApp(app, address), tools);
      afterwards(tools.checkFew);
      return oneRule(db, id, tools);
    },
  }),

  'duplicate-rules.change': apiRequest({
    ...{ method: 'PATCH', path: '/duplicate-rules/{id}', permission: 'duplicates.edit' },
    title: 'Change a duplicate rule',
    description:
      'Changes what you send, and leaves the rest. With other fields, Vocator compares all contacts again.',
    params: Id,
    body: NewRule.partial(),
    answer: Rule,
    example: { body: { action: 'show' }, answer: example },
    async run({ app, db, address, params, body, afterwards }) {
      const change = { action: body.action, fields: body.fields && fromApi(body.fields) };
      await changeRule(db, params.id, change, byApp(app, address), tools);
      afterwards(tools.checkFew);
      return oneRule(db, params.id, tools);
    },
  }),

  'duplicate-rules.delete': apiRequest({
    ...{ method: 'DELETE', path: '/duplicate-rules/{id}', permission: 'duplicates.delete' },
    title: 'Delete a duplicate rule',
    description: 'Deletes a rule, and the possible duplicates that only this rule found.',
    params: Id,
    run: ({ app, db, address, params }) => deleteRule(db, params.id, byApp(app, address)),
  }),

  'duplicate-rules.order': apiRequest({
    ...{ method: 'PUT', path: '/duplicate-rules/order', permission: 'duplicates.edit' },
    title: 'Order duplicate rules',
    description: 'Puts the rules in this order. Send the IDs of all of them.',
    body: z.strictObject({ ids: z.array(z.uuid()).max(1000) }),
    answer: z.object({ ids: z.array(z.uuid()) }),
    example: { body: { ids: [example.id] }, answer: { ids: [example.id] } },
    async run({ db, body: { ids } }) {
      const all = await db.selectFrom('duplicateRules').select('id').forUpdate().execute();
      const isAll = ids.length === all.length && all.every(({ id }) => ids.includes(id));
      if (!isAll) {
        throw refuse('check-input', {
          errors: [{ field: 'ids', message: 'Send the ID of every rule once.' }],
        });
      }
      await orderRules(db, ids);
      return { ids };
    },
  }),
});

const readRules = (db: Kysely<Database>) =>
  db
    .selectFrom('duplicateRules')
    .select(['id', 'fields', 'action', 'checked', 'position'])
    .orderBy('position')
    .orderBy('id');
type Row = Awaited<ReturnType<ReturnType<typeof readRules>['execute']>>[number];

async function ruleMaker(db: Kysely<Database>, { ways }: ApiTools) {
  const custom = await readFields(db);
  return ({ id, fields, action, checked }: Row): z.infer<typeof Rule> => ({
    ...{ id, action, checked },
    fields: fields.map(({ name, match, emptyIsSame }) => ({
      ...{ field: fieldToApi(name), match, emptyIsSame },
    })),
    works: Boolean(prepare(fields, custom, ways)),
  });
}

async function oneRule(db: Kysely<Database>, id: string, tools: ApiTools) {
  const row = await readRules(db).where('id', '=', id).executeTakeFirst();
  if (!row) {
    throw noRule();
  }
  return (await ruleMaker(db, tools))(row);
}

const fromApi = (given: z.infer<typeof fields>) =>
  given.map(({ field, match, emptyIsSame }, index) => {
    const name = fieldFromApi(field);
    if (name !== undefined) {
      return { name, match, emptyIsSame };
    }
    throw refuse('no-field', { errors: [{ field: `fields.${index}.field`, message: 'Unknown' }] });
  });
