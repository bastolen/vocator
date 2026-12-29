import { useMemo } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { useLanguage } from '@vocator/ui-kit';

import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import type { FieldRules, Option } from '../../../server/src/field-types.ts';
import { readyFields } from '../../../server/src/ready-fields.ts';
import { sure } from '../sure.ts';

/** A field that people added themselves. */
export interface ContactField extends FieldRules {
  id: string;
  name: string;
  title: string;
  description: string;
  /** The tab on the contact page. */
  groupId: string;
  required: boolean;
  isUnique: boolean;
  searchable: boolean;
  sensitive: boolean;
  options: Option[];
  /** The type of a plugin on top of `type`, such as `hello:stars`. */
  pluginType: string | null;
  /** The title of the plugin that added it. */
  pluginTitle: string | null;
}

export interface DeletedField {
  id: string;
  name: string;
  title: string;
  deletedAt: string;
}

export function useFields() {
  const { data, ...answer } = useApi<{
    fields: ContactField[];
    groups: FieldGroup[];
    deleted: DeletedField[];
    daysToRestore: number;
  }>('/contact-fields');
  const fields = useTranslated(data?.fields);
  const deleted = useTranslated(data?.deleted);
  // The same object until something changes, so a screen can tell new data from old.
  const translated = useMemo(
    () => data && { ...data, fields: sure(fields), deleted: sure(deleted) },
    [data, fields, deleted],
  );
  return { ...answer, data: translated };
}

/** The titles of the fields that Vocator starts with, by their name. */
export const dutch: Record<string, string> = {
  ...{ city: 'Woonplaats', country: 'Land', language: 'Taal', birthdate: 'Geboortedatum' },
  time_zone: 'Tijdzone',
};

/** Added later than the others. */
const timeZone = { name: 'time_zone', title: 'Time zone', options: [] as Option[] };

/** Shows the fields that Vocator starts with in the language of whoever looks. */
export function useTranslated<Field extends { name: string; title: string; options?: Option[] }>(
  fields?: Field[],
) {
  const { language, locale } = useLanguage();
  return useMemo(
    () => fields?.map((field) => translate(field, language, locale)),
    [fields, language, locale],
  );
}

function translate<Field extends { name: string; title: string; options?: Option[] }>(
  field: Field,
  language: string,
  locale: string,
): Field {
  const ready = [...readyFields, timeZone].find(({ name }) => name === field.name);
  if (!ready || language === 'en') {
    return field;
  }
  const isSame = language === 'nl' && field.title === ready.title;
  const title = (isSame && dutch[field.name]) || field.title;
  if (!field.options?.length) {
    return { ...field, title };
  }
  const type = field.name === 'country' ? 'region' : 'language';
  const names = new Intl.DisplayNames(locale, { type });
  const labels = new Map(ready.options.map(({ value, label }) => [value, label]));
  const options = field.options.map(({ value, label }) => ({
    value,
    label: labels.get(value) === label ? (names.of(value) ?? label) : label,
  }));
  // From A to Z in this language too, unless people chose an order.
  const usual = ready.options.map(({ value }) => value);
  const places = field.options.map(({ value }) => usual.indexOf(value));
  const isUntouched = places.every((place, index) => place > (places[index - 1] ?? -1));
  if (isUntouched) {
    options.sort((one, other) => one.label.localeCompare(other.label, locale));
  }
  return { ...field, title, options };
}
