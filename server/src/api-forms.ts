import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, Database } from '@vocator/plugin-kit/server';

import {
  category,
  exampleCategories,
  inCategory,
  ownCategories,
  withCategories,
  withItsCategories,
} from './api-category-filter.ts';
import { refuse, type FieldError } from './api-errors.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { mostCharacters, readAnswers, type ReadAnswers, type Sent } from './form-answers.ts';
import { createChecks } from './form-conditions.ts';
import {
  formTextKeys,
  hasOptions,
  isQuestion,
  languageOf,
  questionsIn,
  type FormBlock,
  type FormContent,
  type Question,
} from './form-content.ts';
import { openFields, showAnswers } from './form-entries.ts';
import type { PluginQuestions } from './form-questions.ts';
import { picturesOf } from './form-routes.ts';
import { pageOf as pageOfVisit } from './form-visits.ts';
import { sure } from './sure.ts';

const Time = z.iso.datetime();
const Id = z.object({ id: z.uuid().describe('The ID of the form.') });
const OneEntry = Id.extend({ entry: z.uuid().describe('The ID of the entry.') });

const not = z.literal(true).optional().describe('Turns it around, for "and not".');
const Rule = z.object({
  name: z.string().describe('The name of an earlier question.'),
  kind: z.string().describe('How its answer is compared, such as `text`, `number` or `choice`.'),
  is: z.string().describe('Such as `any`, `is`, `contains`, `more` or `filled`.'),
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))])
    .optional()
    .describe('Some rules have none, such as `filled`.'),
  not,
});
const showIf = z
  .object({
    match: z.enum(['all', 'any']).describe('`all` is "and", and `any` is "or".'),
    rules: z.array(
      z.union([
        Rule,
        z
          .looseObject({ match: z.enum(['all', 'any']), rules: z.array(z.looseObject({})), not })
          .describe('A group with rules of its own.'),
      ]),
    ),
  })
  .optional()
  .describe('When it is there. Without this, it always is.');

const ShownQuestion = z.object({
  type: z.enum([
    ...(['text', 'long-text', 'email', 'phone', 'number', 'url', 'date', 'country'] as const),
    ...(['dropdown', 'radio', 'checkboxes', 'checkbox', 'consent', 'rating', 'slider'] as const),
    ...(['hidden', 'plugin'] as const),
  ]),
  name: z.string().describe('What the answer is called when you send it. It never changes.'),
  title: z
    .string()
    .describe('The question itself. Visitors never see the one of a `hidden` question.'),
  answer: z
    .enum(['text', 'number', 'boolean', 'list'])
    .describe('What to send: a text, a number, `true` or `false`, or a list of texts.'),
  required: z.boolean(),
  help: z.string().optional().describe('An explanation below the question.'),
  error: z.string().optional().describe('What visitors read when the answer is not right.'),
  placeholder: z.string().optional(),
  default: z
    .union([z.string(), z.number(), z.array(z.string())])
    .optional()
    .describe('The answer to start with.'),
  checked: z.boolean().optional().describe('Whether a box is ticked at the start.'),
  options: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .optional()
    .describe('Show the `label`, and send the `value`.'),
  maxLength: z.int().optional().describe('The most characters.'),
  least: z.number().optional(),
  most: z.number().optional().describe('The highest number, or how many stars a rating has.'),
  step: z.number().optional().describe('How far a slider moves at once.'),
  linkText: z.string().optional().describe('Comes behind the text of a `consent`.'),
  link: z.string().optional(),
  showIf,
});
const Heading = z.object({
  ...{ type: z.literal('heading'), level: z.int().min(1).max(6), text: z.string(), showIf },
});
const Paragraph = z.object({
  type: z.literal('paragraph'),
  lines: z.array(
    z.object({
      text: z.array(
        z.object({
          text: z.string(),
          ...{ bold: z.boolean().optional(), italic: z.boolean().optional() },
          ...{ underline: z.boolean().optional(), strike: z.boolean().optional() },
          link: z.string().optional(),
        }),
      ),
    }),
  ),
  showIf,
});
const Image = z.object({
  type: z.literal('image'),
  url: z.string(),
  alt: z.string().describe('The alt text of the picture. Empty when it has none.'),
  ...{ width: z.int(), height: z.int(), showIf },
});
const leaves = [ShownQuestion, Heading, Paragraph, Image] as const;
const Columns = z.object({
  type: z.literal('columns'),
  columns: z.array(
    z.object({
      width: z.number().describe('Its share of the width.'),
      blocks: z.array(z.discriminatedUnion('type', leaves)),
    }),
  ),
  showIf,
});
const Group = z.object({
  type: z.literal('group'),
  blocks: z.array(z.discriminatedUnion('type', [...leaves, Columns])),
  showIf,
});
type ShowIf = z.input<typeof showIf>;
type Block = z.input<typeof Group> | z.input<typeof Group>['blocks'][number];

const After = z
  .object({
    type: z.enum(['message', 'page']),
    text: z.string().nullable().describe('The message to show, for `message`.'),
    link: z.string().nullable().describe('Where the visitor goes, for `page`.'),
  })
  .describe('What visitors get after sending.');

const Form = z.object({
  id: z.uuid(),
  name: z.string().describe('What people call it in Vocator. Visitors do not see it.'),
  publishedAt: Time.nullable(),
  language: z
    .enum(['en', 'nl'])
    .nullable()
    .describe('The language of most texts. Empty when Vocator cannot tell.'),
  categories: ownCategories,
});
const PublishedForm = Form.extend({
  steps: z
    .array(
      z.object({
        showIf,
        blocks: z.array(z.discriminatedUnion('type', [...leaves, Columns, Group])),
      }),
    )
    .describe('A form without steps has one.'),
  texts: z
    .record(z.enum(formTextKeys), z.string())
    .describe(
      'The texts of buttons and messages. A word such as `{most}` is a place for a number.',
    ),
  sending: z
    .object({
      text: z.string().optional(),
      picture: z.object({ url: z.url(), width: z.number(), height: z.number() }).optional(),
    })
    .optional()
    .describe('What Vocator shows over the form while it is being sent, with the picture on top.'),
  after: After,
});

const Value = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
const NewEntry = z.strictObject({
  answers: z
    .record(z.string(), Value.nullable())
    .describe('The answers by the `name` of the question. Leave out what is not filled in.'),
  address: z
    .union([z.ipv4(), z.ipv6()])
    .optional()
    .describe('The IP address of the visitor. Without it, the entry gets the one of your server.'),
  page: z
    .url({ protocol: /^https?$/ })
    .max(4000)
    .optional()
    .describe('The page with the form. Vocator takes the UTM tags out of it.'),
});
const SavedEntry = z.object({
  id: z.uuid().describe('The ID of the entry.'),
  contactId: z
    .uuid()
    .nullable()
    .describe(
      'The Vocator ID of the contact that it went to, also when that is an anonymous one. Send it along in a question for the Vocator ID, and the next entry goes to the same contact. `null` when something went wrong, and then Vocator tries again.',
    ),
  after: After,
});

const texts = z.record(z.string(), z.string());
const Entry = z.object({
  id: z.uuid(),
  createdAt: Time,
  answers: z
    .record(z.string(), Value)
    .describe('By the name of the question. An empty one is not in it.'),
  labels: z
    .record(z.string(), z.union([z.string(), z.array(z.string())]))
    .describe('What people read for the options that they chose.'),
  consents: z
    .record(
      z.string(),
      z.object({
        text: z.string(),
        ...{ linkText: z.string().optional(), link: z.string().optional() },
        checked: z.boolean().describe('Whether the box was ticked at the start.'),
        marketing: z.literal(true).optional().describe('It was about marketing emails.'),
      }),
    )
    .describe('What people agreed to, in the words of that time.'),
  hiddenAnswers: z
    .array(z.string())
    .describe('The names of questions for sensitive contact fields that the app may not see.'),
  contactId: z
    .uuid()
    .nullable()
    .describe(
      'The contact that it went to, also when the app may not see that contact. Suspected spam has none.',
    ),
  app: z.object({ id: z.uuid(), name: z.string() }).nullable().describe('The app that sent it.'),
  spam: z.boolean().describe('Whether it looks like spam. Then nothing happened with it.'),
  address: z.string().nullable().describe('The IP address of the visitor.'),
  page: z.string().nullable().describe('The page with the form.'),
  utm: texts.describe('The UTM tags of that page, such as `utm_source`.'),
});

const formId = '0199f206-3c10-7a4e-8b2d-5e6f7a8b9c0d';
const thanks = {
  type: 'message' as const,
  text: 'Thank you. We received your answers.',
  link: null,
};
const example = {
  form: {
    categories: exampleCategories,
    ...{ id: formId, name: 'Brochure', publishedAt: '2027-01-14T09:30:00.000Z' },
    language: 'en' as const,
  },
  question: {
    ...{
      type: 'email' as const,
      name: 'email',
      title: 'Your email address',
      answer: 'text' as const,
    },
    required: true,
  },
  choice: {
    ...{ type: 'radio' as const, name: 'course', title: 'Which course?', answer: 'text' as const },
    required: false,
    options: [
      { label: 'Pottery', value: 'pottery' },
      { label: 'Painting', value: 'painting' },
    ],
  },
  entry: {
    id: '0199f207-51e2-7d3f-9a4b-6c7d8e9f0a1b',
    createdAt: '2027-01-15T13:05:12.000Z',
    answers: { email: 'eva@example.com', course: 'pottery' },
    ...{ labels: { course: 'Pottery' }, consents: {}, hiddenAnswers: [] },
    contactId: '0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10',
    app: { id: '0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b11', name: 'Website' },
    ...{ spam: false, address: '203.0.113.7', page: 'https://www.example.com/courses' },
    utm: { utm_source: 'newsletter' },
  },
};

/** Everything for a form that someone builds themselves: what is in it, sending it, and the entries. */
export const formRequests = (tools: ApiTools): Record<string, ApiRequest> => {
  const { questions, entries } = tools;
  const { publicUrl } = tools.maker;
  return {
    'forms.list': apiRequest({
      ...{ method: 'GET', path: '/forms', permission: 'forms.view' },
      title: 'List forms',
      description: 'Gives the published forms, with the oldest first.',
      query: Page.extend({ category }),
      answer: pageOf(Form),
      example: { answer: { data: [example.form], next: null } },
      async run({ app, db, query: { after, category } }) {
        const from = readCursor(after, z.tuple([z.uuid()]));
        const rows = await readForms(db)
          .$if(category !== undefined, (query) =>
            query.where(inCategory(app, 'forms', sure(category), 'forms.id')),
          )
          .$if(from !== undefined, (query) => query.where('id', '>', sure(from)[0]))
          .orderBy('id')
          .limit(tools.pageSize + 1)
          .execute();
        const page = tools.page(rows, '/forms', { category }, ({ id }) => [id], shownForm);
        return { ...page, data: await withCategories(db, app, 'forms', page.data) };
      },
    }),

    'forms.read': apiRequest({
      ...{ method: 'GET', path: '/forms/{id}', permission: 'forms.view' },
      title: 'Get a form',
      description:
        'Gives the published form with everything that you need to show it: the questions with their options, the steps, the conditions and the texts.',
      params: Id,
      answer: PublishedForm,
      example: {
        answer: {
          ...example.form,
          steps: [{ blocks: [example.question, example.choice] }],
          texts: { submit: 'Send', required: 'Fill in this question.' },
          after: thanks,
        },
      },
      async run({ app, db, params: { id } }) {
        const form = await findForm(db, id);
        const { blocks, texts, after, sending } = form.published;
        const pictures = await picturesOf(db, form.published);
        const picture = pictures.get(sending?.picture ?? '');
        return {
          ...(await withItsCategories(db, app, 'forms', shownForm(form))),
          steps: stepsOf(blocks, questions, pictures, publicUrl),
          texts,
          ...(sending && {
            sending: {
              ...(sending.text && { text: sending.text }),
              ...(picture && {
                picture: {
                  url: publicUrl + picture.path,
                  ...{ width: picture.width, height: picture.height },
                },
              }),
            },
          }),
          after: shownAfter(after),
        };
      },
    }),

    'entries.send': apiRequest({
      ...{ method: 'POST', path: '/forms/{id}/entries', permission: 'entries.send' },
      title: 'Send an entry',
      description:
        'Sends what someone filled in. The same happens as with a form of Vocator: it checks the answers, adds or updates the contact, and does what the form does after sending. There are no spam checks. The list `errors` says which question an error is about, such as `answers.email`.',
      unlimited: true,
      params: Id,
      body: NewEntry,
      answer: SavedEntry,
      example: {
        body: {
          answers: example.entry.answers,
          address: '203.0.113.7',
          page: 'https://www.example.com/courses?utm_source=newsletter',
        },
        answer: { id: example.entry.id, contactId: example.entry.contactId, after: thanks },
      },
      async run({ app, db, params: { id }, body, address, afterwards }) {
        const form = await findForm(db, id);
        const read = readGiven(form.published, body.answers, questions);
        const visit = { form: id, id: crypto.randomUUID(), ...pageOfVisit(body.page) };
        const work = sure(entries);
        const entry = sure(
          await work.keep(db, form, visit, read, {
            ...{ address: body.address ?? address, spam: [] },
            app: { id: app.id, name: app.name },
          }),
        );
        const contactId = (await work.giveNow(db, entry.id)) ?? null;
        afterwards(() => work.follow(id, entry.id, visit, [], true));
        return { id: entry.id, contactId, after: shownAfter(form.published.after) };
      },
    }),

    'entries.list': apiRequest({
      ...{ method: 'GET', path: '/forms/{id}/entries', permission: 'entries.view' },
      title: 'List entries',
      description:
        'Gives what people sent with a form, with the oldest first. Suspected spam is only there when you ask for it.',
      params: Id,
      query: Page.extend({
        since: Time.optional().describe('Only the entries from this time on.'),
        spam: z
          .enum(['true', 'false'])
          .optional()
          .describe('With `true`, only the entries that look like spam.'),
      }),
      answer: pageOf(Entry),
      example: { answer: { data: [example.entry], next: null } },
      async run({ app, db, params: { id }, query: { after, since, spam } }) {
        const from = readCursor(after, z.tuple([z.uuid()]));
        const form = await db
          .selectFrom('forms')
          .select('id')
          .where('id', '=', id)
          .where('deletedAt', 'is', null)
          .executeTakeFirst();
        if (!form) {
          throw refuse('no-form');
        }
        const rows = await readEntries(db, id)
          .where('spam', spam === 'true' ? 'is not' : 'is', null)
          .$if(from !== undefined, (query) => query.where('formEntries.id', '>', sure(from)[0]))
          .$if(since !== undefined, (query) =>
            query.where('formEntries.createdAt', '>=', new Date(sure(since))),
          )
          .orderBy('formEntries.id')
          .limit(tools.pageSize + 1)
          .execute();
        const show = await shownEntries(db, app);
        return tools.page(rows, `/forms/${id}/entries`, { since, spam }, (row) => [row.id], show);
      },
    }),

    'entries.read': apiRequest({
      ...{ method: 'GET', path: '/forms/{id}/entries/{entry}', permission: 'entries.view' },
      title: 'Get an entry',
      description: 'Gives one entry of a form.',
      params: OneEntry,
      answer: Entry,
      example: { answer: example.entry },
      async run({ app, db, params: { id, entry } }) {
        const rows = await readEntries(db, id).where('formEntries.id', '=', entry).execute();
        if (!rows[0]) {
          throw refuse('no-entry');
        }
        return (await shownEntries(db, app))(rows[0]);
      },
    }),
  };
};

const readForms = (db: Kysely<Database>) =>
  db
    .selectFrom('forms')
    .select(['id', 'name', 'publishedAt'])
    .select(sql<FormContent>`published`.as('published'))
    .where('deletedAt', 'is', null)
    .where('published', 'is not', null);

async function findForm(db: Kysely<Database>, id: string) {
  const form = await readForms(db).where('id', '=', id).executeTakeFirst();
  if (!form) {
    throw refuse('no-form');
  }
  return form;
}

const shownForm = ({ id, name, publishedAt, published }: Awaited<ReturnType<typeof findForm>>) => ({
  ...{ id, name, publishedAt: publishedAt?.toISOString() ?? null },
  language: languageOf(published) ?? null,
});

const shownAfter = ({ type, text, link }: FormContent['after']) => ({
  type,
  text: type === 'message' ? text : null,
  link: type === 'page' ? link.trim() : null,
});

/** What an answer is in JSON. The type of a question of a plugin says it for that one. */
function answerOf(
  block: Question,
  plugins: PluginQuestions,
): 'text' | 'number' | 'boolean' | 'list' {
  const type = block.type === 'plugin' ? plugins.baseOf(block) : block.type;
  if (type === 'checkboxes' || type === 'choices') {
    return 'list';
  }
  if (type === 'checkbox' || type === 'consent' || type === 'yes-no') {
    return 'boolean';
  }
  return type === 'number' || type === 'rating' || type === 'slider' ? 'number' : 'text';
}

/** The form for someone else's code. The schema leaves out what is only for colleagues. */
function stepsOf(
  blocks: FormBlock[],
  plugins: PluginQuestions,
  pictures: Awaited<ReturnType<typeof picturesOf>>,
  publicUrl: string,
) {
  const checks = createChecks(blocks, plugins.baseOf);
  const checksOf = (block: FormBlock) => checks(block) as ShowIf;
  function show<Shown extends Block>(blocks: FormBlock[]) {
    return blocks.flatMap((block) => (showOne(block) as Shown | undefined) ?? []);
  }
  /** One block as the API gives it. Nothing for what someone who fills in the form does not get. */
  function showOne(block: FormBlock): Block | undefined {
    const showIf = checksOf(block);
    if (block.type === 'step') {
      return;
    }
    if (block.type === 'section') {
      return { type: 'group', blocks: show(block.blocks), showIf };
    }
    if (block.type === 'columns') {
      const columns = block.columns.map(({ width, blocks }) => ({
        width,
        blocks: show<z.input<typeof Columns>['columns'][number]['blocks'][number]>(blocks),
      }));
      return { type: 'columns', columns, showIf };
    }
    if (block.type === 'image') {
      const picture = pictures.get(block.picture ?? '');
      if (!picture) {
        return;
      }
      const { path, width, height } = picture;
      return {
        ...{ type: 'image', url: publicUrl + path, alt: block.alt ?? '' },
        width,
        height,
        showIf,
      };
    }
    if (!isQuestion(block)) {
      return { ...block, showIf };
    }
    // Without its plugin, nobody can answer it.
    if (block.type === 'plugin' && !plugins.baseOf(block)) {
      return;
    }
    return {
      ...block,
      ...{ answer: answerOf(block, plugins), showIf },
      required: block.type !== 'hidden' && Boolean(block.required),
      ...((block.type === 'text' || block.type === 'long-text') && {
        maxLength: mostCharacters(block),
      }),
    };
  }
  const steps: { showIf?: ShowIf; blocks: FormBlock[] }[] = [{ blocks: [] }];
  for (const block of blocks) {
    if (block.type === 'step') {
      steps.push({ showIf: checksOf(block), blocks: [] });
    } else {
      sure(steps.at(-1)).blocks.push(block);
    }
  }
  return steps.map(({ showIf, blocks }) => ({ showIf, blocks: show<Block>(blocks) }));
}

/**
 * Reads the answers in the same way as those of a visitor. Someone's code can also send what a browser
 * never does, such as a text for a box, and that is an error here.
 */
function readGiven(
  published: FormContent,
  answers: z.infer<typeof NewEntry>['answers'],
  plugins: PluginQuestions,
): ReadAnswers {
  const known = new Map(questionsIn(published.blocks).map((block) => [block.name, block]));
  const errors = new Map<string, string>();
  const sent: Sent = Object.create(null);
  for (const [name, value] of Object.entries(answers)) {
    const block = known.get(name);
    if (!block) {
      errors.set(name, 'The published form has no question with this name.');
      continue;
    }
    if (value === null) {
      continue;
    }
    const wanted = answerOf(block, plugins);
    const isRight = {
      text: typeof value === 'string' || typeof value === 'number',
      number: typeof value === 'number' || typeof value === 'string',
      boolean: typeof value === 'boolean',
      list: Array.isArray(value),
    }[wanted];
    if (!isRight) {
      errors.set(name, wrongType[wanted]);
    }
    // A browser only sends a box when it is ticked.
    else {
      sent[name] = Array.isArray(value) ? value : value === false ? [] : [String(value)];
    }
  }
  const read = readAnswers(published, sent, plugins, { hasScript: true });
  for (const block of known.values()) {
    const error = read.errors.get(block.id);
    if (error === undefined || errors.has(block.name)) {
      continue;
    }
    const isFilled = sent[block.name]?.some(Boolean);
    // Visitors can only choose what is there, so the form has no message for this.
    const isUnknown = isFilled && (hasOptions(block) || block.type === 'country');
    errors.set(block.name, isUnknown ? 'This is not one of the options.' : error);
  }
  if (errors.size) {
    throw refuse('check-input', {
      errors: [...errors].map(([name, message]): FieldError => ({
        field: `answers.${name}`,
        message,
      })),
    });
  }
  return read;
}

const wrongType = {
  text: 'Send a text.',
  number: 'Send a number.',
  boolean: 'Send true or false.',
  list: 'Send a list of texts.',
};

const readEntries = (db: Kysely<Database>, formId: string) =>
  db
    .selectFrom('formEntries')
    .innerJoin('forms', 'forms.id', 'formId')
    .select(['formEntries.id', 'formEntries.createdAt', 'answers', 'labels', 'consents', 'fields'])
    .select(['notKept', 'contactId', 'app', 'spam', 'address', 'page', 'utm', 'published'])
    .where('forms.deletedAt', 'is', null)
    .where('formId', '=', formId);

type EntryRow = Awaited<ReturnType<ReturnType<typeof readEntries>['execute']>>[number];

/** Gives what shows an entry, without what this app may not see. */
async function shownEntries(db: Kysely<Database>, app: ApiApp) {
  const open = await openFields(db, app);
  return (entry: EntryRow): z.input<typeof Entry> => {
    const { id, createdAt, contactId, app, spam, address, page, utm } = entry;
    const answers = showAnswers(entry, open);
    const seen = answers.filter(({ value }) => value !== null);
    return {
      ...{ id, createdAt: createdAt.toISOString(), app, spam: spam !== null, address, page, utm },
      answers: Object.fromEntries(seen.map(({ name, value }) => [name, sure(value)])),
      labels: Object.fromEntries(seen.flatMap(({ name, label }) => (label ? [[name, label]] : []))),
      consents: Object.fromEntries(
        seen.flatMap(({ name, consent }) => (consent ? [[name, consent]] : [])),
      ),
      hiddenAnswers: answers.filter(({ value }) => value === null).map(({ name }) => name),
      contactId,
    };
  };
}
