import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { readFields } from './contact-fields.ts';
import { standardFields, type FormField } from './form-content.ts';

/** The contact fields that an answer can go to: those of Vocator itself, and then the custom ones. */
export async function readFormFields(db: Kysely<Database>): Promise<FormField[]> {
  const fields = await readFields(db);
  return [
    ...standardFields,
    ...fields.map(({ name, title, type, options, sensitive, least, most, maxLength }) => ({
      ...{ name, title, type, options, sensitive, least, most, maxLength },
    })),
  ];
}
