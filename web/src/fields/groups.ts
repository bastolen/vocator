import { useWords } from '@vocator/ui-kit';

import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import type { FieldType } from '../../../server/src/field-types.ts';
import { contactWords } from '../contacts/words.ts';
import { words } from '../words.ts';
import type { ContactField } from './use-fields.ts';
import { fieldWords } from './words.ts';

/** The fields that every contact has, by their name in groups and merge tags. */
export const standardFields = {
  first_name: { key: 'firstName', type: 'text' },
  last_name: { key: 'lastName', type: 'text' },
  email: { key: 'email', type: 'email' },
  phone: { key: 'phone', type: 'phone' },
  external_id: { key: 'externalId', type: 'text' },
} as const satisfies Record<string, { key: string; type: FieldType }>;

export type StandardName = keyof typeof standardFields;
export const isStandard = (name: string): name is StandardName => name in standardFields;

export function useStandardTitle() {
  const text = useWords(contactWords);
  const own = useWords(words);
  return (name: StandardName) => {
    const { key } = standardFields[name];
    return key === 'email' ? own.email : text[key];
  };
}

/** The first group has no title until someone gives it one. */
export function useGroupTitle() {
  const text = useWords(fieldWords);
  return ({ title }: { title: string }) => title || text.firstGroup;
}

export type ShownField =
  { name: StandardName; custom?: undefined } | { name: string; custom: ContactField };

/** What is in each group, without the fields that are not in `fields`. */
export const fillGroups = (groups: FieldGroup[], fields: ContactField[]) =>
  groups.map(({ fields: names, ...group }) => ({
    ...group,
    fields: names.flatMap((name): ShownField[] => {
      if (isStandard(name)) {
        return [{ name }];
      }
      const custom = fields.find((field) => field.name === name);
      return custom ? [{ name, custom }] : [];
    }),
  }));
