import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiRequest, Database } from '@vocator/plugin-kit/server';

import {
  category,
  exampleCategories,
  inCategory,
  ownCategories,
  withCategories,
  withItsCategories,
} from './api-category-filter.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { exampleTotals, Totals } from './api-totals.ts';
import { fill, fillHtml, fillSubject } from './email-render.ts';
import { countTotals } from './email-results.ts';
import { Theme } from './email-style.ts';
import { findEmail, noEmail } from './emails.ts';
import { finish } from './finished-html.ts';
import { readContent } from './pattern-blocks.ts';
import { noPattern } from './patterns.ts';
import { sure } from './sure.ts';
import { noTheme, startContent, themeOf } from './themes.ts';

const Time = z.iso.datetime();
const by = z.string().nullable().describe('Who changed it last. Empty when that person is gone.');

const Email = z.object({
  id: z.uuid(),
  name: z.string().describe('What people call it in Vocator. The subject is in the content.'),
  version: z.int().nullable().describe('The number of the last version, if it was ever published.'),
  changed: z.boolean().describe('Whether the draft is different from the last version.'),
  changedAt: Time,
  changedBy: by,
  categories: ownCategories,
});
const Version = z.object({
  id: z.uuid(),
  number: z.int(),
  note: z.string(),
  publishedAt: Time,
  publishedBy: z.string(),
});
const Data = z.object({
  name: z.string(),
  example: z.string().describe('What people filled in, to show what they expect.'),
});
const EmailContent = z.object({
  version: z.int().nullable().describe('Empty for the draft.'),
  subject: z.string(),
  html: z.string(),
  text: z.string().describe('The same email as plain text.'),
});

const Pattern = z.object({
  id: z.uuid(),
  name: z.string(),
  category: z.string().describe('Empty for one without a category.'),
  synced: z
    .boolean()
    .describe('Whether emails keep following it. Of the others, emails have a copy.'),
  published: z.boolean().describe('Whether there is a version that emails can use.'),
  changed: z.boolean().describe('Whether the draft is different from the published version.'),
  changedAt: Time,
  changedBy: by,
});

const AnyTheme = z.object({
  id: z.uuid(),
  name: z.string(),
  isDefault: z
    .boolean()
    .describe('Whether new emails get it. When no theme has this, they get the look of Vocator.'),
  changedAt: Time,
  changedBy: by,
});

const EmailId = z.object({ id: z.uuid().describe('The ID of the email.') });
const PatternId = z.object({ id: z.uuid().describe('The ID of the pattern.') });
const ThemeId = z.object({ id: z.uuid().describe('The ID of the theme.') });

const changedAt = '2027-01-14T09:30:00.000Z';
const example = {
  email: {
    id: '0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f',
    ...{ name: 'Open day', version: 2, changed: false, changedAt, changedBy: 'Noor Bakker' },
    categories: exampleCategories,
  },
  version: {
    id: '0199f201-7b1c-7d2e-9f30-1a2b3c4d5e6f',
    ...{ number: 2, note: 'New date', publishedAt: changedAt, publishedBy: 'Noor Bakker' },
  },
  pattern: {
    id: '0199f202-3c4d-7e5f-8a6b-7c8d9e0f1a2b',
    ...{ name: 'Footer', category: 'Footers', synced: true, published: true, changed: false },
    ...{ changedAt, changedBy: 'Noor Bakker' },
  },
  theme: {
    id: '0199f203-5e6f-7a8b-9c0d-1e2f3a4b5c6d',
    ...{ name: 'Autumn', isDefault: true, changedAt, changedBy: null },
  },
};

/** The extra data of the last version, which is the one that goes out. */
export async function readData(db: Kysely<Database>, emailId: string) {
  const version = await db
    .selectFrom('emailVersions')
    .select('content')
    .where('emailId', '=', emailId)
    .orderBy('number', 'desc')
    .limit(1)
    .executeTakeFirst();
  return version?.content.data ?? [];
}

/** What other systems can read of emails, patterns and themes. */
export const emailRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'emails.list': apiRequest({
    ...{ method: 'GET', path: '/emails', permission: 'emails.view' },
    title: 'List emails',
    description: 'Gives the emails that people made in Vocator, with the oldest first.',
    query: Page.extend({ category }),
    answer: pageOf(Email),
    example: { answer: { data: [example.email], next: null } },
    async run({ app, db, query: { after, category } }) {
      const rows = await readEmails(db)
        .$if(category !== undefined, (query) =>
          query.where(inCategory(app, 'emails', sure(category), 'emails.id')),
        )
        .$if(after !== undefined, (query) => query.where('emails.id', '>', idIn(after)))
        .limit(tools.pageSize + 1)
        .execute();
      const page = tools.page(rows, '/emails', { category }, ({ id }) => [id], withTime);
      return { ...page, data: await withCategories(db, app, 'emails', page.data) };
    },
  }),

  'emails.read': apiRequest({
    ...{ method: 'GET', path: '/emails/{id}', permission: 'emails.view' },
    title: 'Get an email',
    description:
      'Gives one email with its published versions, the newest first, the extra data that you can send with it, and what people did with it. Those are the numbers under **Results**.',
    params: EmailId,
    answer: Email.extend({
      versions: z.array(Version),
      data: z
        .array(Data)
        .describe('The names for `data` when you send the last version to someone.'),
      totals: Totals.describe('What people did with all emails that went out.'),
    }),
    example: {
      answer: {
        ...{ ...example.email, versions: [example.version] },
        data: [{ name: 'order_number', example: '1042' }],
        totals: exampleTotals,
      },
    },
    async run({ app, db, params: { id } }) {
      const email = await readEmails(db).where('emails.id', '=', id).executeTakeFirst();
      if (!email) {
        throw noEmail();
      }
      const versions = await db
        .selectFrom('emailVersions')
        .select(['id', 'number', 'note', 'createdAt', 'makerName as publishedBy'])
        .where('emailId', '=', id)
        .orderBy('number', 'desc')
        .execute();
      return {
        ...(await withItsCategories(db, app, 'emails', withTime(email))),
        data: await readData(db, id),
        totals: await countTotals(db, { email: id }),
        versions: versions.map(({ createdAt, ...version }) => ({
          ...version,
          publishedAt: createdAt.toISOString(),
        })),
      };
    },
  }),

  'emails.content': apiRequest({
    ...{ method: 'GET', path: '/emails/{id}/content', permission: 'emails.view' },
    title: 'Get the content of an email',
    description:
      'Gives the finished email as HTML and as plain text. Without `version`, that is the draft as it is saved now. In the places for a contact field is what people chose for when it is empty.',
    params: EmailId,
    query: z.object({ version: z.uuid().optional().describe('The ID of a published version.') }),
    answer: EmailContent,
    example: {
      answer: {
        ...{ version: 2, subject: 'Come to our open day' },
        ...{ html: '<!doctype html>…', text: 'Come to our open day…' },
      },
    },
    async run({ db, params: { id }, query: { version } }) {
      const { number, subject, html, plain } = await findEmail(db, tools.maker, id, version);
      return {
        ...{ version: number ?? null, subject: fillSubject(subject, {}) },
        ...{ html: fillHtml(html, {}), text: fill(plain, {}) },
      };
    },
  }),

  'patterns.list': apiRequest({
    ...{ method: 'GET', path: '/patterns', permission: 'patterns.view' },
    title: 'List patterns',
    description:
      'Gives the patterns that people made, with the oldest first. The ones that came with a theme or a plugin are not in it.',
    query: Page,
    answer: pageOf(Pattern),
    example: { answer: { data: [example.pattern], next: null } },
    async run({ db, query: { after } }) {
      const rows = await readPatterns(db)
        .$if(after !== undefined, (query) => query.where('patterns.id', '>', idIn(after)))
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(rows, '/patterns', {}, ({ id }) => [id], withTime);
    },
  }),

  'patterns.read': apiRequest({
    ...{ method: 'GET', path: '/patterns/{id}', permission: 'patterns.view' },
    title: 'Get a pattern',
    description:
      'Gives one pattern, with the HTML of a new email that has only this pattern in it. That is the published version, or the draft when there is none.',
    params: PatternId,
    answer: Pattern.extend({ html: z.string() }),
    example: { answer: { ...example.pattern, html: '<!doctype html>…' } },
    async run({ db, params: { id } }) {
      const pattern = await readPatterns(db)
        .select((row) => row.fn.coalesce('patterns.published', 'draft').as('content'))
        .where('patterns.id', '=', id)
        .executeTakeFirst();
      if (!pattern) {
        throw noPattern();
      }
      const { content, ...about } = pattern;
      const { blocks } = await readContent(db, content);
      const email = { ...(await startContent(db)).content, blocks };
      const { html } = await finish(db, email, await themeOf(db, email), tools.maker);
      return { ...withTime(about), html: fillHtml(html, {}) };
    },
  }),

  'themes.list': apiRequest({
    ...{ method: 'GET', path: '/themes', permission: 'emails.view' },
    title: 'List themes',
    description: 'Gives the themes that people uploaded for emails, with the oldest first.',
    query: Page,
    answer: pageOf(AnyTheme),
    example: { answer: { data: [example.theme], next: null } },
    async run({ db, query: { after } }) {
      const rows = await readThemes(db)
        .$if(after !== undefined, (query) => query.where('themes.id', '>', idIn(after)))
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(rows, '/themes', {}, ({ id }) => [id], withTime);
    },
  }),

  'themes.read': apiRequest({
    ...{ method: 'GET', path: '/themes/{id}', permission: 'emails.view' },
    title: 'Get a theme',
    description: 'Gives one theme, with its colors, fonts and sizes.',
    params: ThemeId,
    answer: AnyTheme.extend({
      colors: z
        .array(z.object({ key: z.string(), name: z.string(), value: z.string() }))
        .describe('Such as `main` with the value `#1f1f1f`.'),
      fonts: z.array(z.object({ key: z.string(), name: z.string() })),
      sizes: z.record(z.string(), z.number()).describe('The font sizes in pixels.'),
    }),
    example: {
      answer: {
        ...example.theme,
        colors: [{ key: 'main', name: 'Main color', value: '#7a1c3f' }],
        ...{ fonts: [], sizes: { s: 14, m: 16, l: 20, xl: 28 } },
      },
    },
    async run({ db, params: { id } }) {
      const found = await readThemes(db)
        .select('theme')
        .where('themes.id', '=', id)
        .executeTakeFirst();
      if (!found) {
        throw noTheme();
      }
      const { theme, ...about } = found;
      const { colors, fonts, sizes } = theme satisfies z.infer<typeof Theme>;
      return { ...withTime(about), colors, fonts, sizes };
    },
  }),
});

const idIn = (after: string | undefined) => sure(readCursor(after, z.tuple([z.uuid()])))[0];

const withTime = <Row extends { changedAt: Date }>({ changedAt, ...row }: Row) => ({
  ...row,
  changedAt: changedAt.toISOString(),
});

const readEmails = (db: Kysely<Database>) =>
  db
    .selectFrom('emails')
    .leftJoin('users', 'users.id', 'emails.changedBy')
    .where('emails.deletedAt', 'is', null)
    .select(['emails.id', 'emails.name', 'emails.changedAt', 'users.name as changedBy'])
    .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
    .select((row) =>
      row
        .selectFrom('emailVersions')
        .select((version) => version.fn.max('number').as('number'))
        .whereRef('emailId', '=', 'emails.id')
        .as('version'),
    )
    .orderBy('emails.id');

const readPatterns = (db: Kysely<Database>) =>
  db
    .selectFrom('patterns')
    .leftJoin('users', 'users.id', 'patterns.changedBy')
    .select(['patterns.id', 'patterns.name', 'category', 'synced', 'patterns.changedAt'])
    .select('users.name as changedBy')
    .select(sql<boolean>`published is not null`.as('published'))
    .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
    .where('deletedAt', 'is', null)
    .orderBy('patterns.id');

const readThemes = (db: Kysely<Database>) =>
  db
    .selectFrom('themes')
    .leftJoin('users', 'users.id', 'themes.changedBy')
    .select(['themes.id', 'themes.name', 'isDefault', 'themes.changedAt'])
    .select('users.name as changedBy')
    .where('deletedAt', 'is', null)
    .orderBy('themes.id');
