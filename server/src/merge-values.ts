import type { Kysely } from 'kysely';

import type { Database, MergeValues, User } from '@vocator/plugin-kit/server';

import { maySeeSensitive, readFields, type ContactField } from './contact-fields.ts';
import { currentId, noContact } from './contacts.ts';
import type { Person } from './email-content.ts';
import type { FieldValue } from './field-types.ts';
import { sure } from './sure.ts';
import { within } from './within.ts';

interface Tools {
  /** What fills in the fields of plugins, by the id of the source. */
  values: Map<string, MergeValues>;
  timeZone: () => Promise<string>;
  /**
   * How long to wait for a plugin, in milliseconds. With this, one that is late or has a mistake
   * gives nothing. Without it, the whole email waits.
   */
  patience?: number;
}

/** The languages that a yes or a no can be in. For another one, it is English. */
const yesNo: Record<string, [yes: string, no: string]> = {
  en: ['Yes', 'No'],
  nl: ['Ja', 'Nee'],
  de: ['Ja', 'Nein'],
  fr: ['Oui', 'Non'],
  es: ['Sí', 'No'],
  it: ['Sì', 'No'],
};

/** The language of someone, from the field that Vocator starts with. */
export function localeOf(language: unknown) {
  // Dates in English are written with the day first, because that is clear to everyone.
  if (typeof language !== 'string' || /^en$/i.test(language)) {
    return 'en-GB';
  }
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(language)[0] ?? 'en-GB';
  } catch {
    return 'en-GB';
  }
}

/** A value as it is in an email, in the language of who gets it. */
export function writeValue(
  { type, options }: Pick<ContactField, 'type' | 'options'>,
  value: FieldValue,
  to: Reader,
) {
  const labelOf = (value: unknown) =>
    options.find((option) => option.value === value)?.label ?? String(value);
  switch (type) {
    case 'yes-no':
      return (yesNo[to.locale.slice(0, 2)] ?? sure(yesNo.en))[value ? 0 : 1];
    case 'date':
      // A day is the same everywhere, so no time zone may move it.
      return new Intl.DateTimeFormat(to.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
        new Date(`${value as string}T00:00:00Z`),
      );
    case 'date-time':
      return new Intl.DateTimeFormat(to.locale, {
        ...{ day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' },
        timeZone: to.timeZone,
      }).format(new Date(value as string));
    case 'choice':
      return labelOf(value);
    case 'choices':
      return new Intl.ListFormat(to.locale).format((value as string[]).map(labelOf));
    default:
      return String(value);
  }
}

interface Reader {
  locale: string;
  timeZone: string;
}

/**
 * What an email fills in for a contact, for the fields in `used`. It has the values of sensitive fields
 * too, so use `hideSensitive` before a colleague sees it.
 */
export async function readPerson(
  db: Kysely<Database>,
  contactId: string,
  used: string[],
  { values, timeZone, patience }: Tools,
  /** What is about to change, by the name of the field. */
  changed: Record<string, FieldValue | null> = {},
): Promise<Person> {
  // Suspected spam has no contact.
  const contact = contactId
    ? await db
        .selectFrom('contacts')
        .select(['id', 'firstName', 'lastName', 'email', 'phone', 'externalId', 'fields'])
        .where('id', '=', contactId)
        .executeTakeFirstOrThrow()
    : {
        id: null,
        firstName: '',
        lastName: '',
        email: null,
        phone: null,
        externalId: null,
        fields: {} as Record<string, unknown>,
      };
  const all: Record<string, string | null | undefined> = {
    'contact:first_name': contact.firstName,
    'contact:last_name': contact.lastName,
    'contact:email': contact.email,
    'contact:phone': contact.phone,
    'contact:external_id': contact.externalId,
    'contact:vocatorId': contact.id,
  };
  for (const name of ['first_name', 'last_name', 'phone']) {
    if (name in changed) {
      all[`contact:${name}`] = changed[name] as string | null;
    }
  }
  const fields = { ...contact.fields, ...changed };
  const to = { locale: localeOf(fields.language), timeZone: await timeZone() };
  for (const field of await readFields(db)) {
    const value = fields[field.name] as FieldValue | null | undefined;
    if (value === undefined || value === null) {
      continue;
    }
    all[`contact:${field.name}`] = writeValue(field, value, to);
    if (field.type === 'choice' || field.type === 'choices') {
      all[`contact:${field.name}.value`] = String(value);
    }
  }
  const sources = new Set(used.map((id) => sure(id.split(':')[0])));
  for (const source of sources) {
    const read = values.get(source);
    // The others are about a contact.
    if (!read || (!contactId && source !== 'entry')) {
      continue;
    }
    const found = await within(patience ?? 10_000, read(db, contactId)).catch((error) => {
      if (!patience) {
        throw error;
      }
      console.error(`The merge tags of "${source}" could not be filled in.`, error);
      return {};
    });
    for (const [name, value] of Object.entries(found)) {
      all[`${source}:${name}`] = value;
    }
  }
  return Object.fromEntries(
    used.flatMap((id) => (typeof all[id] === 'string' && all[id] ? [[id, all[id]]] : [])),
  );
}

/** The id of a contact now, when this colleague may see them. */
export async function visibleContact(db: Kysely<Database>, id: string, user: User) {
  const contact = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', '=', await currentId(db, id))
    .where(user.reach('contacts.view', 'contacts.ownerId'))
    .executeTakeFirst();
  if (!contact) {
    throw noContact();
  }
  return contact.id;
}

/** What every contact has, by the name in a merge tag. These are never sensitive. */
export const standardNames = [
  'first_name',
  'last_name',
  'email',
  'phone',
  'external_id',
  'vocatorId',
];

/** Stands where a value is that someone may not see. */
export const hidden = '••••';

/**
 * For a colleague who looks at the email of a contact. A field that was deleted can have been
 * sensitive. It also hides whether a field is empty.
 */
export async function hideSensitive(
  db: Kysely<Database>,
  person: Person,
  used: string[],
  user: Pick<User, 'may'>,
  /** The contact field of each answer in the entry that started a campaign. */
  answers: Record<string, string> = {},
): Promise<Person> {
  if (maySeeSensitive(user)) {
    return person;
  }
  const open = new Set(
    (await readFields(db)).filter(({ sensitive }) => !sensitive).map(({ name }) => name),
  );
  const isHidden = (id: string) => {
    const [, source, own = ''] = id.match(/^(contact|entry):(\w+)/) ?? [];
    const name = source === 'entry' ? answers[own] : source && own;
    return name !== undefined && !standardNames.includes(name) && !open.has(name);
  };
  return {
    ...person,
    ...Object.fromEntries(used.filter(isHidden).map((id) => [id, hidden])),
  };
}
