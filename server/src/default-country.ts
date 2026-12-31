import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { isCountry } from './fuzzy.ts';
import type { Settings } from './settings.ts';

export const Country = z
  .string()
  .trim()
  .toUpperCase()
  .refine(
    (country) => !country || isCountry(country),
    'has to be the code of a country, such as NL',
  );

/**
 * The country for phone numbers without a country code, of contacts without a country. An empty text is
 * for none. After a change, `checkSomeContacts` goes through all contacts again.
 */
export function openCountry(settings: Settings) {
  const group = settings({
    name: 'default-country',
    settings: { country: { env: 'DEFAULT_COUNTRY', rule: Country } },
  });
  return {
    ...group,
    current: async (from?: Kysely<Database>) => (await group.read(from))?.country || undefined,
  };
}
