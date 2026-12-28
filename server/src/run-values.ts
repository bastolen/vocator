import type { Database, MergeValues } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import type { Context } from './campaign-runs.ts'
import { localeOf, writeValue } from './merge-values.ts'
import type { EmailSource } from './sending.ts'

/** For an email from a campaign, the merge tags of what started the run, such as `entry:course`. */
export function withRun(
  values: Map<string, MergeValues>,
  source: EmailSource,
  timeZone: () => Promise<string>,
): Map<string, MergeValues> {
  if (source.type !== 'campaign') return values
  return new Map([
    ...values,
    [
      'entry',
      async (db, contactId) => {
        const entry = (await contextOf(db, source.run))?.entry
        if (!entry) return {}
        const { fields } = await db
          .selectFrom('contacts')
          .select('fields')
          .where('id', '=', contactId)
          .executeTakeFirstOrThrow()
        const to = { locale: localeOf(fields.language), timeZone: await timeZone() }
        return Object.fromEntries(
          Object.entries(entry.answers).map(([name, value]) => {
            const label = entry.labels[name] ?? value
            if (entry.types[name]?.country) return [name, countryName(String(value), to.locale)]
            const type = entry.types[name]?.type ?? 'text'
            return [name, writeValue({ type, options: [] }, label, to)]
          }),
        )
      },
    ],
  ])
}

/** The contact fields that the answers went to, because one of them can be sensitive. */
export const fieldsOfRun = async (db: Kysely<Database>, source: EmailSource) =>
  source.type === 'campaign' ? (await contextOf(db, source.run))?.entry?.fields : undefined

const countryName = (code: string, locale: string) =>
  new Intl.DisplayNames(locale, { type: 'region' }).of(code) ?? code

const contextOf = async (db: Kysely<Database>, run: string): Promise<Context | undefined> =>
  (await db.selectFrom('campaignRuns').select('context').where('id', '=', run).executeTakeFirst())
    ?.context
