import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, ApiSchema, Database } from '@vocator/plugin-kit/server';

import {
  category,
  exampleCategories,
  inCategory,
  ownCategories,
  withCategories,
  withItsCategories,
} from './api-category-filter.ts';
import { Contact, contactExample, contactMaker, readContacts } from './api-contacts.ts';
import { refuse } from './api-errors.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { byApp } from './by.ts';
import { maySeeSensitive } from './contact-fields.ts';
import { currentId } from './contacts.ts';
import { notAllowed } from './permissions.ts';
import { findClosed, isOpen, noSegment } from './rule-access.ts';
import { readSubjects } from './rule-query.ts';
import { moment, Operator, operatorsOf } from './rules.ts';
import {
  addSegment,
  changeSegment,
  ChangedSegment,
  chooseByHand,
  deleteSegment,
  NewSegment,
  openByHand,
} from './segments.ts';
import { sure } from './sure.ts';

/** How many contacts an app can add or remove at once. */
const mostAtOnce = 100;

const Id = z.object({ id: z.uuid().describe('The ID of the segment.') });
const Time = z.iso.datetime();

const not = z.literal(true).optional().describe('Turns it around, for "and not".');
const OneRule = z
  .object({
    on: z.string().describe('What it is about, such as `contact:city`, `tags` or `owner`.'),
    is: Operator.describe('Which of these work is in the list of what rules can be about.'),
    value: z
      .union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))])
      .optional()
      .describe('Some rules have none, such as `filled`.'),
    where: z
      .record(
        z.string(),
        z.object({
          is: z.enum(['any', 'contains', 'starts']),
          value: z.union([z.array(z.string()), z.string()]),
        }),
      )
      .optional()
      .describe(
        'Only for an `event`: which ones count, by the `key` of its `details`. Without it, all of them.',
      ),
    when: z
      .object({
        is: Operator,
        value: z.union([z.string(), z.number(), z.array(z.string())]).optional(),
      })
      .optional()
      .describe('Only for an `event`: when it was, such as in the last 90 days. Without it, ever.'),
    not,
  })
  .describe('A rule.');
/**
 * Only one level, because a page with all five would be too long to read. A group in it stays as it is,
 * and `Rules` checks what someone sends.
 */
const Shown = z.object({
  match: z.enum(['all', 'any']).describe('`all` is "and", and `any` is "or".'),
  rules: z.array(
    z.union([
      OneRule,
      z
        .looseObject({ match: z.enum(['all', 'any']), rules: z.array(z.looseObject({})), not })
        .describe('A group with rules of its own, up to five levels deep.'),
    ]),
  ),
});

const Segment = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  rules: Shown.nullable().describe('Empty when the segment is closed for the app.'),
  closed: z
    .boolean()
    .describe(
      'It has a rule about a sensitive field, and the app may not see those. Who is in it would give the value away.',
    ),
  people: z.int().describe('How many contacts are in it.'),
  withEmail: z.int().describe('How many of them have an email address.'),
  withPhone: z.int().describe('How many of them have a phone number.'),
  createdAt: Time,
  rulesChangedAt: Time,
  categories: ownCategories,
  updatedAt: Time.nullable().describe(
    'When Vocator last looked who fits the rules. When that is before `rulesChangedAt`, the people still fit the old rules.',
  ),
});

/** Describes the rules in a short way, and checks everything else about them. */
const withRules = <Shape extends z.ZodRawShape, Output>(
  checked: z.ZodType<Output>,
  described: z.ZodObject<Shape>,
): ApiSchema<Output> => ({
  '~standard': {
    validate: checked['~standard'].validate,
    jsonSchema: described['~standard'].jsonSchema,
  },
});
const name = z.string().min(1).max(100);
const description = z.string().max(500).optional();
const rules = Shown.optional().describe(
  'Without rules, only who you add by hand is in the segment.',
);

const Subject = z.object({
  on: z.string().describe('What goes in `on` of a rule.'),
  title: z.string().nullable().describe('What people call it, for a contact field or a plugin.'),
  kind: z
    .string()
    .describe('What it compares, such as `text`, `number`, `date`, `choice` or `tags`.'),
  operators: z.array(Operator).describe('What can be in `is`.'),
  options: z.array(z.object({ label: z.string(), value: z.string() })),
  sensitive: z.boolean(),
  details: z
    .array(
      z.object({
        key: z.string().describe('What goes in `where` of a rule.'),
        title: z.string().nullable().describe('What people call it, for a plugin.'),
        options: z.array(z.object({ label: z.string(), value: z.string() })),
        free: z
          .boolean()
          .describe(
            'Whether you write the values yourself, such as the address of a link. Then a rule can also have `contains` or `starts` with a part of it.',
          ),
      }),
    )
    .describe('Only for an `event`: what a rule can choose about it, such as which emails.'),
  periods: z.array(Operator).describe('Only for an `event`: what can be in `is` of `when`.'),
});

const byHand = z
  .enum(['add', 'remove', 'rules'])
  .describe(
    '`add` puts the contact in the segment and `remove` takes them out, whatever the rules say. `rules` leaves it to the rules again, from the next update on.',
  );

const example = {
  id: '0199f1d8-41c7-7b90-8f2e-6a5d4c3b2e19',
  ...{ name: 'Ceramics in Utrecht', description: 'For the open day.' },
  rules: {
    match: 'all' as const,
    rules: [
      { on: 'contact:city', is: 'is' as const, value: 'Utrecht' },
      { on: 'contact:favorite_course', is: 'any' as const, value: ['ceramics'] },
    ],
  },
  ...{ closed: false, people: 128, withEmail: 120, withPhone: 64 },
  categories: exampleCategories,
  createdAt: '2027-01-14T09:30:00.000Z',
  rulesChangedAt: '2027-01-14T09:30:00.000Z',
  updatedAt: '2027-01-14T09:45:00.000Z',
};

/** What other systems can do with segments. */
export const segmentRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'segments.list': apiRequest({
    ...{ method: 'GET', path: '/segments', permission: 'segments.view' },
    title: 'List segments',
    description: 'Gives all segments with their rules, with the oldest first.',
    query: Page.extend({ category }),
    answer: pageOf(Segment),
    example: { answer: { data: [example], next: null } },
    async run({ app, db, query: { after, category } }) {
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const rows = await readSegments(db)
        .$if(category !== undefined, (query) =>
          query.where(inCategory(app, 'segments', sure(category), 'segments.id')),
        )
        .$if(from !== undefined, (query) => query.where('id', '>', sure(from)))
        .orderBy('id')
        .limit(tools.pageSize + 1)
        .execute();
      const closed = await findClosed(db, app, tools.rules);
      const page = tools.page(
        rows,
        '/segments',
        { category },
        ({ id }) => [id],
        (row) => toSegment(row, closed),
      );
      return { ...page, data: await withCategories(db, app, 'segments', page.data) };
    },
  }),

  'segments.read': apiRequest({
    ...{ method: 'GET', path: '/segments/{id}', permission: 'segments.view' },
    title: 'Get a segment',
    description: 'Gives one segment, with its rules and how many people are in it.',
    params: Id,
    answer: Segment,
    example: { answer: example },
    run: async ({ app, db, params }) =>
      shownSegment(db, app, params.id, await findClosed(db, app, tools.rules)),
  }),

  'segments.add': apiRequest({
    ...{ method: 'POST', path: '/segments', permission: 'segments.edit' },
    title: 'Add a segment',
    description:
      'Adds a segment. Who fits the rules comes in with the next update, which the command `segment:update` does.',
    body: withRules(
      z.strictObject({ ...NewSegment.shape }),
      z.strictObject({ name, description, rules }),
    ),
    answer: Segment,
    example: {
      body: { name: example.name, description: example.description, rules: example.rules },
      answer: {
        ...example,
        categories: [],
        people: 0,
        withEmail: 0,
        withPhone: 0,
        updatedAt: null,
      },
    },
    async run({ app, db, address, body }) {
      const id = await addSegment(db, body, byApp(app, address), tools.rules);
      return shownSegment(db, app, id);
    },
  }),

  'segments.change': apiRequest({
    ...{ method: 'PATCH', path: '/segments/{id}', permission: 'segments.edit' },
    title: 'Change a segment',
    description:
      'Changes what you send, and leaves the rest. New rules come in the place of all the old ones, and count from the next update.',
    params: Id,
    body: withRules(
      z.strictObject({ ...ChangedSegment.shape }),
      z.strictObject({ name: name.optional(), description, rules }),
    ),
    answer: Segment,
    example: { body: { name: example.name }, answer: example },
    async run({ app, db, address, params, body }) {
      await changeSegment(db, params.id, body, byApp(app, address), tools.rules);
      return shownSegment(db, app, params.id);
    },
  }),

  'segments.delete': apiRequest({
    ...{ method: 'DELETE', path: '/segments/{id}', permission: 'segments.delete' },
    title: 'Delete a segment',
    description:
      'Deletes a segment, and no contacts. That does not work while another segment has a rule about it.',
    params: Id,
    run: ({ app, db, address, params }) =>
      deleteSegment(db, params.id, byApp(app, address), tools.rules),
  }),

  'segments.contacts': apiRequest({
    ...{ method: 'GET', path: '/segments/{id}/contacts' },
    permission: ['segments.view', 'contacts.view'],
    title: 'List the contacts in a segment',
    description:
      'Gives who is in the segment now. Or with `show`, who someone or an app added or removed by hand.',
    params: Id,
    query: Page.extend({
      show: z
        .enum(['in', 'added', 'removed'])
        .default('in')
        .describe('`in` is everyone who is in it. `added` and `removed` are the choices by hand.'),
    }),
    answer: pageOf(
      Contact.extend({
        joinedAt: Time.nullable().describe(
          'When they joined the segment. Empty for who is not in it.',
        ),
      }),
    ),
    example: {
      answer: { data: [{ ...contactExample, joinedAt: '2027-01-14T09:45:00.000Z' }], next: null },
    },
    async run({ app, db, params: { id }, query: { after, show } }) {
      await oneSegment(db, id, new Set());
      if ((await findClosed(db, app, tools.rules)).has(id)) {
        throw notAllowed();
      }
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const rows = await readContacts(db, app)
        .leftJoin('segmentMembers as member', (join) =>
          join.onRef('member.contactId', '=', 'contacts.id').on('member.segmentId', '=', id),
        )
        .select('member.joinedAt')
        .$if(show === 'in', (query) => query.where('member.contactId', 'is not', null))
        .$if(show !== 'in', (query) =>
          query.where(sql<boolean>`exists (
            select from segment_choices where segment_id = ${id}
              and contact_id = contacts.id and included = ${show === 'added'}
          )`),
        )
        .$if(from !== undefined, (query) => query.where('contacts.id', '>', sure(from)))
        .orderBy('contacts.id')
        .limit(tools.pageSize + 1)
        .execute();
      const toContact = await contactMaker(db, app);
      const query = { show: show === 'in' ? undefined : show };
      return tools.page(
        rows,
        `/segments/${id}/contacts`,
        query,
        ({ id }) => [id],
        (row) => ({
          ...toContact(row),
          joinedAt: row.joinedAt?.toISOString() ?? null,
        }),
      );
    },
  }),

  'segments.choose': apiRequest({
    ...{
      method: 'POST',
      path: '/segments/{id}/contacts',
      permission: 'segments.edit',
      status: 200,
    },
    title: 'Add or remove contacts by hand',
    description:
      'Adds 1 to 100 contacts to a segment or takes them out, as when someone does it by hand. It works right away. A contact that is not there does not stop the others, so look at the `status` of each. The results are in the same order.',
    params: Id,
    body: z.strictObject({
      contacts: z
        .array(z.strictObject({ id: z.uuid().describe('The ID of the contact.'), choice: byHand }))
        .min(1)
        .max(mostAtOnce),
    }),
    answer: z.object({
      results: z.array(
        z.object({
          status: z.enum(['done', 'refused']),
          id: z.uuid().describe('The ID of the contact now, which is another one after merging.'),
          problem: z.string().optional().describe('Why it was refused.'),
          detail: z.string().optional().describe('The problem in English.'),
        }),
      ),
    }),
    example: {
      body: { contacts: [{ id: contactExample.id, choice: 'add' }] },
      answer: { results: [{ status: 'done', id: contactExample.id }] },
    },
    async run({ app, db, address, params, body: { contacts } }) {
      const by = byApp(app, address);
      const segment = await openByHand(db, params.id, by, tools.rules);
      const results = [];
      for (const { id: given, choice } of contacts) {
        const id = await currentId(db, given);
        const contact = await db
          .selectFrom('contacts')
          .select('id')
          .where('id', '=', id)
          // An anonymous visitor is no contact yet, so they cannot be in a segment.
          .where('known', '=', true)
          .where(app.reach('contacts.view', 'contacts.ownerId'))
          .forKeyShare()
          .executeTakeFirst();
        if (!contact) {
          const { code: problem, message: detail } = refuse('no-contact');
          results.push({ status: 'refused' as const, id: given, problem, detail });
          continue;
        }
        await chooseByHand(db, segment, id, choices[choice], by);
        results.push({ status: 'done' as const, id });
      }
      return { results };
    },
  }),

  'segment-subjects.list': apiRequest({
    ...{ method: 'GET', path: '/segment-subjects', permission: 'segments.view' },
    title: 'List what rules can be about',
    description:
      'Gives everything that a rule of a segment can be about, and what it can say. Tags, owners and segments go by their ID. Sensitive fields are only in it for an app that may see them, and emails only with **View** for emails.',
    query: Page,
    answer: pageOf(Subject),
    example: {
      answer: {
        data: [
          {
            ...{ on: 'contact:city', title: 'City', kind: 'text' },
            operators: operatorsOf({ kind: 'text' }),
            ...{ options: [], sensitive: false, details: [], periods: [] },
          },
        ],
        next: null,
      },
    },
    async run({ app, db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([z.string()])) ?? [];
      const rows = (await readSubjects(db, tools.rules))
        .filter((subject) => (!subject.sensitive || maySeeSensitive(app)) && isOpen(subject, app))
        .filter(({ on }) => from === undefined || on > from)
        .toSorted((one, other) => (one.on < other.on ? -1 : 1));
      return tools.page(
        rows,
        '/segment-subjects',
        {},
        ({ on }) => [on],
        (subject) => ({
          ...{ on: subject.on, title: subject.title || null, kind: subject.kind },
          ...{
            operators: operatorsOf(subject),
            options: subject.options,
            sensitive: subject.sensitive,
          },
          details: (subject.details ?? []).map(({ key, title, options, free = false }) => ({
            ...{ key, title: title || null, free },
            options: options.map(({ label, value }) => ({ label, value })),
          })),
          periods: subject.kind === 'event' ? operatorsOf(moment) : [],
        }),
      );
    },
  }),
});

const choices = { add: 'in', remove: 'out', rules: null } as const;

const readSegments = (db: Kysely<Database>) =>
  db
    .selectFrom('segments')
    .select(['id', 'name', 'description', 'rules', 'people', 'withEmail', 'withPhone'])
    .select(['createdAt', 'rulesChangedAt', 'updatedAt'])
    .where('deletedAt', 'is', null);
type Row = Awaited<ReturnType<ReturnType<typeof readSegments>['execute']>>[number];

function toSegment(row: Row, closed: Set<string>): Omit<z.infer<typeof Segment>, 'categories'> {
  const { id, name, description, rules, people, withEmail, withPhone } = row;
  return {
    ...{ id, name, description, closed: closed.has(id), people, withEmail, withPhone },
    rules: closed.has(id) ? null : (rules as z.infer<typeof Shown>),
    createdAt: row.createdAt.toISOString(),
    rulesChangedAt: row.rulesChangedAt.toISOString(),
    updatedAt: row.updatedAt?.toISOString() ?? null,
  };
}

const shownSegment = async (
  db: Kysely<Database>,
  app: ApiApp,
  id: string,
  closed = new Set<string>(),
) => withItsCategories(db, app, 'segments', await oneSegment(db, id, closed));

async function oneSegment(db: Kysely<Database>, id: string, closed: Set<string>) {
  const row = await readSegments(db).where('id', '=', id).executeTakeFirst();
  if (!row) {
    throw noSegment();
  }
  return toSegment(row, closed);
}
