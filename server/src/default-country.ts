import { z } from 'zod'
import { isCountry } from './fuzzy.ts'
import type { Settings } from './settings.ts'

const Country = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isCountry, 'has to be the code of a country, such as NL')

/** The country for phone numbers without a country code, of contacts without a country. */
export function openCountry(settings: Settings) {
  const group = settings({
    name: 'default-country',
    settings: { country: { env: 'DEFAULT_COUNTRY', rule: Country } },
  })
  return { ...group, current: async () => (await group.read())?.country as string | undefined }
}
