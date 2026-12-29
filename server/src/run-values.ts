import type { Kysely } from 'kysely';

import type { Database, MergeValues } from '@vocator/plugin-kit/server';

import type { Given } from './campaign-plugin-starts.ts';
import type { Context } from './campaign-runs.ts';
import { localeOf, writeValue } from './merge-values.ts';
import type { EmailSource } from './sending.ts';

/** For an email from a campaign, the merge tags of what started the run, such as `entry:course`. */
export function withRun(
  values: Map<string, MergeValues>,
  source: EmailSource,
  timeZone: () => Promise<string>,
): Map<string, MergeValues> {
  return source.type === 'campaign'
    ? withContext(values, (db) => contextOf(db, source.run), timeZone)
    : values;
}

/** The same for what started a run, wherever that comes from. */
export function withContext(
  values: Map<string, MergeValues>,
  read: (db: Kysely<Database>) => Promise<Context | undefined>,
  timeZone: () => Promise<string>,
): Map<string, MergeValues> {
  const writeGiven = async (db: Kysely<Database>, contactId: string, given: Given) => {
    const to = { locale: await localeFor(db, contactId), timeZone: await timeZone() };
    return Object.fromEntries(
      Object.entries(given.values).map(([name, value]) => [
        name,
        writeValue({ type: given.types[name] ?? 'text', options: [] }, value, to),
      ]),
    );
  };
  return new Map([
    ...values,
    [
      'segment',
      async (db, contactId) => {
        const segment = (await read(db))?.segment;
        if (!segment) {
          return {};
        }
        const to = { locale: await localeFor(db, contactId), timeZone: await timeZone() };
        const joined = writeValue({ type: 'date-time', options: [] }, segment.joined, to);
        return { name: segment.name, joined };
      },
    ],
    [
      'start',
      async (db, contactId) => {
        const given = (await read(db))?.given;
        return given && given.start !== 'event' ? writeGiven(db, contactId, given) : {};
      },
    ],
    [
      'event',
      async (db, contactId) => {
        const given = (await read(db))?.given;
        return given?.start === 'event' ? writeGiven(db, contactId, given) : {};
      },
    ],
    [
      'entry',
      async (db, contactId) => {
        const entry = (await read(db))?.entry;
        if (!entry) {
          return {};
        }
        const to = { locale: await localeFor(db, contactId), timeZone: await timeZone() };
        return Object.fromEntries(
          Object.entries(entry.answers).map(([name, value]) => {
            const label = entry.labels[name] ?? value;
            if (entry.types[name]?.country) {
              return [name, countryName(String(value), to.locale)];
            }
            const type = entry.types[name]?.type ?? 'text';
            return [name, writeValue({ type, options: [] }, label, to)];
          }),
        );
      },
    ],
  ]);
}

async function localeFor(db: Kysely<Database>, contactId: string) {
  if (!contactId) {
    return localeOf(undefined);
  }
  const { fields } = await db
    .selectFrom('contacts')
    .select('fields')
    .where('id', '=', contactId)
    .executeTakeFirstOrThrow();
  return localeOf(fields.language);
}

/** The contact fields that the answers went to, because one of them can be sensitive. */
export const fieldsOfRun = async (db: Kysely<Database>, source: EmailSource) =>
  source.type === 'campaign' ? (await contextOf(db, source.run))?.entry?.fields : undefined;

const countryName = (code: string, locale: string) =>
  new Intl.DisplayNames(locale, { type: 'region' }).of(code) ?? code;

const contextOf = async (db: Kysely<Database>, run: string): Promise<Context | undefined> =>
  (await db.selectFrom('campaignRuns').select('context').where('id', '=', run).executeTakeFirst())
    ?.context;
