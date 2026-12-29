import { createHmac, timingSafeEqual } from 'node:crypto';

import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { readValues, type FieldTypes } from './contact-fields.ts';
import { readRules, type PluginWays } from './duplicates.ts';
import { findIn } from './save-contact.ts';

/**
 * Who a customer is that signed in on a website. The server of the website signs it with the key from
 * the settings, because anyone can type the email address of someone else in their browser.
 */

/** What the website signs, as JSON. The signature is about exactly this text. */
const Person = z.object({
  id: z.uuid().optional(),
  externalId: z.string().trim().min(1).max(200).optional(),
  /** Fields that are unique, by their name. */
  fields: z.record(z.string(), z.unknown()).default({}),
  email: z.string().trim().toLowerCase().max(320).optional(),
});
export type SignedPerson = z.infer<typeof Person>;

/** Nothing when the signature is not from this key, or when it is not about a person. */
export function readSigned(key: string, text: string, signature: string) {
  const right = createHmac('sha256', key).update(text).digest();
  const given = Buffer.from(signature, 'hex');
  if (given.length !== right.length || !timingSafeEqual(given, right)) {
    return;
  }
  try {
    return Person.parse(JSON.parse(text));
  } catch {
    // Then it is nobody.
  }
}

/** What finding a contact needs of the plugins. */
export interface FindTools {
  fieldTypes: FieldTypes;
  ways: PluginWays;
}

/**
 * The contact, in the same order as when an app saves one: the ID of Vocator, the external ID, a unique
 * field and then the email address. What two contacts share does not say who it is.
 */
export async function findSigned(
  db: Kysely<Database>,
  { id, externalId, fields, email }: SignedPerson,
  { fieldTypes, ways }: FindTools,
): Promise<string | undefined> {
  const finder = findIn(db);
  const only = (found: { id: string }[]) => (found.length === 1 ? found[0]?.id : undefined);
  const byId = id && (await findKnown(db, (await finder.byId(id))?.id));
  if (byId) {
    return byId;
  }
  const byExternalId = externalId && only(await finder.byExternalId(externalId));
  if (byExternalId) {
    return byExternalId;
  }
  const { unique } = await readRules(db, ways);
  for (const field of unique) {
    if (Object.hasOwn(fields, field.name)) {
      const value = readOne(field, fields[field.name], fieldTypes);
      const found =
        value === undefined ? undefined : only(await finder.byUnique(field.name, value));
      if (found) {
        return found;
      }
    }
  }
  return email ? only(await finder.byEmail(email)) : undefined;
}

/** An anonymous visitor also has an ID, but is nobody yet. */
const findKnown = async (db: Kysely<Database>, id = '') =>
  id
    ? (
        await db
          .selectFrom('contacts')
          .select('id')
          .where('id', '=', id)
          .where('known', '=', true)
          .executeTakeFirst()
      )?.id
    : undefined;

type Field = Awaited<ReturnType<typeof readRules>>['unique'][number];
/** The value as Vocator saves it. Nothing when it does not fit the field. */
function readOne(field: Field, value: unknown, types: FieldTypes) {
  try {
    const everything = { may: () => true };
    return (
      readValues([field], { [field.name]: value }, everything, false, types)[field.name] ??
      undefined
    );
  } catch {
    // Then it is nobody.
  }
}
