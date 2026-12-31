import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiRequest, Database } from '@vocator/plugin-kit/server';

import { refuse } from './api-errors.ts';
import type { Auth } from './auth.ts';
import type { Broadcasts } from './broadcasts.ts';
import type { CampaignRuns } from './campaign-runs.ts';
import { createCategoryKinds, type CategoryKinds } from './category-kinds.ts';
import type { FieldTypes } from './contact-fields.ts';
import type { PluginWays } from './duplicates.ts';
import type { EntryWork } from './form-entries.ts';
import { createPluginQuestions, type PluginQuestions } from './form-questions.ts';
import type { Mail } from './mail.ts';
import type { PageSite } from './page-site.ts';
import { createPluginBlocks, type PluginBlocks } from './plugin-blocks.ts';
import type { ScoreRules } from './point-rules.ts';
import type { PluginRules } from './rule-query.ts';
import type { Sending } from './sending.ts';
import { sure } from './sure.ts';
import type { TestMode } from './test-mode.ts';

/** Only to let TypeScript find the types of a request in its schemas. */
export const apiRequest = <Params, Query, Body, Answer>(
  request: ApiRequest<Params, Query, Body, Answer>,
): ApiRequest => request;

/** How many items are in one page of a list. */
const pageSize = 100;

/** What every list can have in its address. */
export const Page = z.object({
  after: z
    .string()
    .max(1000)
    .optional()
    .describe('Where the page starts. Use the address in `next` instead of making one up.'),
});

export const pageOf = <Item extends z.ZodType>(item: Item) =>
  z.object({
    data: z.array(item).describe(`At most ${pageSize}.`),
    next: z.url().nullable().describe('The address of the next page, or `null` on the last one.'),
  });

/** Where the last page stopped. It never has personal data in it, because it is in an address. */
export function readCursor<Place>(after: string | undefined, schema: z.ZodType<Place>) {
  if (after === undefined) {
    return undefined;
  }
  try {
    return schema.parse(JSON.parse(Buffer.from(after, 'base64url').toString()));
  } catch {
    throw refuse('check-input', {
      errors: [{ field: 'after', message: 'This is not from an address in "next".' }],
    });
  }
}

const mainNames: Record<string, string> = {
  ...{ first_name: 'firstName', last_name: 'lastName', external_id: 'externalId' },
  ...{ email: 'email', phone: 'phone' },
};

/** How the API calls a field of a contact, such as `firstName` or `fields.favorite_course`. */
export const fieldToApi = (name: string) => mainNames[name] ?? `fields.${name}`;

/** The name in Vocator, or nothing when this cannot be a field. It can still be one that is not there. */
export const fieldFromApi = (path: string) =>
  path.startsWith('fields.')
    ? path.slice('fields.'.length)
    : Object.keys(mainNames).find((name) => mainNames[name] === path);

export type ApiTools = ReturnType<typeof apiTools>;

/** What the requests of Vocator itself need. The documentation makes these without a database. */
export const apiTools = ({
  publicUrl = '',
  fieldTypes = new Map(),
  ways = new Map(),
  rules = new Map(),
  country = async () => undefined,
  timeZone = async (_db) => 'UTC',
  checkFew = async () => {},
  plugins = createPluginBlocks(),
  questions = createPluginQuestions(),
  entries,
  campaigns,
  activityDays = 31,
  auth,
  mail,
  sending,
  broadcasts,
  testMode,
  pageSite,
  categoryKinds = createCategoryKinds(),
  scores,
}: {
  publicUrl?: string;
  /** Where visitors find the landing pages. Without it, that is `publicUrl`. */
  pageSite?: PageSite;
  fieldTypes?: FieldTypes;
  ways?: PluginWays;
  rules?: PluginRules;
  /** Of phone numbers without a country code, when the contact has no country. */
  country?: () => Promise<string | undefined>;
  /** For the day on which a score changed. */
  timeZone?: (db: Kysely<Database>) => Promise<string>;
  /** Looks for duplicates right away, when that is little work. */
  checkFew?: () => Promise<void>;
  /** What plugins add to emails. */
  plugins?: PluginBlocks;
  /** What plugins add to forms. */
  questions?: PluginQuestions;
  /** The rules that give points. */
  scores?: ScoreRules;
  /** For what people send with a form. */
  entries?: EntryWork;
  /** For starting campaigns, and for what comes next in them. */
  campaigns?: Pick<CampaignRuns, 'startWithApp' | 'readPlanned'>;
  /** After how many days an entry of the activity log is not shown any more. */
  activityDays?: number;
  /** For the emails to users. */
  auth?: Auth;
  mail?: Mail;
  sending?: Sending;
  broadcasts?: Broadcasts;
  /** Everything that can be in a category. */
  categoryKinds?: CategoryKinds;
  testMode?: Pick<TestMode, 'current'>;
}) => ({
  ...{
    fieldTypes,
    ways,
    rules,
    country,
    timeZone,
    checkFew,
    activityDays,
    pageSize,
    auth,
    mail,
    sending,
    broadcasts,
    testMode,
  },
  ...{ questions, entries, campaigns, categoryKinds, scores },
  maker: { publicUrl, plugins },
  /** Where visitors find the landing pages. */
  pagesAddress: async () => (await pageSite?.current())?.address ?? publicUrl,
  /** Makes an answer of rows, of which there is one more than fits when there is a next page. */
  page<Row, Item>(
    rows: Row[],
    path: string,
    query: Record<string, string | undefined>,
    placeOf: (row: Row) => unknown[],
    toItem: (row: Row) => Item,
  ) {
    const shown = rows.slice(0, pageSize);
    const values = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (value) {
        values.set(name, value);
      }
    }
    if (rows.length > pageSize) {
      values.set(
        'after',
        Buffer.from(JSON.stringify(placeOf(sure(shown.at(-1))))).toString('base64url'),
      );
    }
    return {
      data: shown.map(toItem),
      next: rows.length > pageSize ? `${publicUrl}/api/v1${path}?${values}` : null,
    };
  },
});
