import { createContext, useContext } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';

import type { FormField } from '../../../server/src/form-content.ts';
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
  return {
    countries,
    fields: fields.map((field) => ({
      ...field,
      title: isStandard(field.name) ? standardTitle(field.name) : (field.title ?? field.name),
      isStandard: isStandard(field.name),
    })),
  };
}

export type ShownField = ReturnType<typeof useFormFields>['fields'][number];
