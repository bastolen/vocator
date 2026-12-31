import { createContext, useContext } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { useWords } from '@vocator/ui-kit';

import type { FormField } from '../../../server/src/form-content.ts';
import { contactWords } from '../contacts/words.ts';
import { isStandard, useStandardTitle } from '../fields/groups.ts';

interface Fields {
  fields: FormField[];
  /** The codes of all countries. */
  countries: string[];
}

export const FormFieldsContext = createContext<Fields>({ fields: [], countries: [] });

export const useLoadFields = () => useApi<Fields>('/forms/fields');

/** The contact fields that an answer can go to, with a title in the language of this person. */
export function useFormFields() {
  const { fields, countries } = useContext(FormFieldsContext);
  const standardTitle = useStandardTitle();
  const { vocatorId } = useWords(contactWords);
  const titleOf = ({ name, title }: FormField) =>
    name === 'vocatorId' ? vocatorId : isStandard(name) ? standardTitle(name) : (title ?? name);
  return {
    countries,
    fields: fields.map((field) => ({
      ...field,
      title: titleOf(field),
      isStandard: field.name === 'vocatorId' || isStandard(field.name),
    })),
  };
}

export type ShownField = ReturnType<typeof useFormFields>['fields'][number];
