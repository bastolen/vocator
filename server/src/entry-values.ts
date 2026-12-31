import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import type { Person } from './email-content.ts';
import { sampleOf } from './field-samples.ts';
import { FieldName } from './field-types.ts';
import { answerType, hasOptions, questionsIn, type FormContent } from './form-content.ts';
import { openFields, showAnswers } from './form-entries.ts';
import type { MergeField, MergeSource } from './merge-sources.ts';
import { hidden, localeOf, writeValue } from './merge-values.ts';

/**
 * The answers of a form in an email, such as `{{entry:course}}`. The tag has the name of a question and
 * not of a form, so one email can be the reply to more than one form.
 */

const prefix = 'entry:';

/** The questions of every form. A name can be in it more than once, each time with another form. */
export async function readEntrySource(db: Kysely<Database>): Promise<MergeSource> {
  const forms = await db
    .selectFrom('forms')
    .select(['id', 'name', 'draft', 'published'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .orderBy('id')
    .execute();
  // Forms can have the same name, and then people see which one is which by a number.
  const counts = new Map<string, number>();
  const numbered = (name: string) => {
    const count = (counts.get(name) ?? 0) + 1;
    counts.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  };
  return {
    ...{ id: 'entry', title: 'Answers of a form', titles: { nl: 'Antwoorden van een formulier' } },
    fields: forms.flatMap(({ id, name, draft, published }) => {
      const form = { id, name: numbered(name) };
      return fieldsOfForm(draft, published).map((field) => ({ ...field, form }));
    }),
  };
}

/** Also of questions that are only in the draft or only on the website, because both can get answers. */
function fieldsOfForm(draft: FormContent, published: FormContent | null): MergeField[] {
  const questions = new Map(
    [published, draft].flatMap((content) =>
      questionsIn(content?.blocks ?? []).map((question) => [question.name, question] as const),
    ),
  );
  return [...questions.values()].flatMap((question): MergeField[] => {
    const { name } = question;
    if (!FieldName.safeParse(name).success) {
      return [];
    }
    const id = `${prefix}${name}`;
    const about = { title: question.title.trim() || name, titles: {} };
    if (hasOptions(question)) {
      const [first] = question.options;
      return [
        { id, ...about, sample: first?.label ?? '' },
        { id: `${id}.value`, ...about, sample: first?.value ?? '' },
      ];
    }
    if (question.type === 'country') {
      return [
        { id, ...about, sample: 'Netherlands' },
        { id: `${id}.value`, ...about, sample: 'NL' },
      ];
    }
    return [{ id, ...about, sample: sampleOf(answerType(question) ?? 'text') }];
  });
}

/** What someone answered, for the merge tags. Nothing when the entry is gone. */
export async function readEntryValues(
  db: Kysely<Database>,
  entryId: string,
  timeZone: string,
): Promise<Person | undefined> {
  const entry = await db
    .selectFrom('formEntries')
    .innerJoin('forms', 'forms.id', 'formId')
    .leftJoin('contacts', 'contacts.id', 'contactId')
    .select(['answers', 'labels', 'consents', 'formEntries.fields', 'notKept', 'published'])
    .select(sql<string | null>`contacts.fields ->> 'language'`.as('language'))
    .where('formEntries.id', '=', entryId)
    .where('forms.deletedAt', 'is', null)
    .where('spam', 'is', null)
    .executeTakeFirst();
  if (!entry) {
    return;
  }
  const to = { locale: localeOf(entry.language ?? undefined), timeZone };
  const person: Person = {};
  for (const { name, type, value, label, country } of showAnswers(entry, undefined)) {
    if (value === null) {
      continue;
    }
    const values = [value].flat();
    const labels = label === undefined ? [] : [label].flat();
    const options = values.map((value, at) => ({
      value: String(value),
      label: labels[at] ?? String(value),
    }));
    person[`${prefix}${name}`] = country
      ? (new Intl.DisplayNames(to.locale, { type: 'region' }).of(String(value)) ?? String(value))
      : writeValue({ type, options }, value, to);
    if (label !== undefined || country) {
      person[`${prefix}${name}.value`] = String(value);
    }
  }
  return person;
}

/** Hides the answers that a colleague may not see, also whether there is one. */
export async function hideAnswers(
  db: Kysely<Database>,
  person: Person,
  {
    entry: entryId,
    fields,
    used,
    user,
  }: {
    entry?: string;
    /** The contact field of each answer, when that is known without the entry. */
    fields?: Record<string, string>;
    used: string[];
    user: Pick<User, 'may'>;
  },
): Promise<Person> {
  const tags = used.filter((id) => id.startsWith(prefix));
  if (!tags.length) {
    return person;
  }
  const hide = (ids: string[]) => ({
    ...person,
    ...Object.fromEntries(ids.map((id) => [id, hidden])),
  });
  if (!user.may('entries.view')) {
    return hide(tags);
  }
  const open = await openFields(db, user);
  if (!open) {
    return person;
  }
  const entry =
    (fields && { fields }) ??
    (entryId &&
      (await db
        .selectFrom('formEntries')
        .select('fields')
        .where('id', '=', entryId)
        .executeTakeFirst()));
  // Without the entry, nobody knows any more which answers were sensitive.
  if (!entry) {
    return hide(tags);
  }
  return hide(
    tags.filter((id) => {
      const field = entry.fields[id.slice(prefix.length).replace(/\.value$/, '')];
      return field !== undefined && !open.includes(field);
    }),
  );
}

/** The email address that someone filled in, when the form asks for the one of the contact. */
export async function entryAddress(db: Kysely<Database>, entryId: string) {
  const entry = await db
    .selectFrom('formEntries')
    .select(['answers', 'fields'])
    .where('id', '=', entryId)
    .executeTakeFirst();
  const name = entry && Object.keys(entry.fields).find((name) => entry.fields[name] === 'email');
  const address = name && entry.answers[name];
  return typeof address === 'string' && address ? address : undefined;
}

/**
 * Whether an email about an entry may have the details of the contact. Anyone can fill in any form. With
 * someone else's external ID and their own address, a form gives the contact that address, and an email
 * with those details would go to the wrong person.
 */
export async function isTheirAddress(db: Kysely<Database>, contactId: string, address: string) {
  const { rows } = await sql`
    select from contacts where id = ${contactId} and lower(email) = lower(${address})
      and not exists (
        select from contact_events where contact_id = contacts.id and kind = 'form.sent'
          and lower(details #>> '{main,email,1}') = lower(${address})
      )`.execute(db);
  return rows.length > 0;
}
