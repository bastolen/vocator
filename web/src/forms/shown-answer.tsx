import { useWords } from '@vocator/ui-kit';

import type { ShownAnswer as Answer } from '../../../server/src/form-entries.ts';
import { ShownValue } from '../fields/field-value.tsx';
import type { ContactField } from '../fields/use-fields.ts';
import { entryWords } from './entry-words.ts';
import { useCountryName } from './use-country-name.ts';

/** The title of the question, or its name when it is not in the form any more. */
export function useTitleOf() {
  const { goneQuestion } = useWords(entryWords);
  return ({ title, name }: Pick<Answer, 'title' | 'name'>) => title ?? goneQuestion(name);
}

/**
 * An answer as people read it. Everyone can send a form, so it is always plain text: also an address
 * is no link.
 */
export function ShownAnswer({ answer: { name, type, value, label, country } }: { answer: Answer }) {
  const text = useWords(entryWords);
  const countryName = useCountryName();
  if (value === null) {
    return <span className="text-text-muted">{text.hidden}</span>;
  }
  if (country) {
    return <bdi>{countryName(String(value))}</bdi>;
  }
  const values = [value].flat().map(String);
  const labels = label === undefined ? values : [label].flat();
  const field: ContactField = {
    ...{ id: name, name, title: '', description: '', groupId: '', pluginType: null },
    ...{ pluginTitle: null, required: false, isUnique: false, searchable: false, sensitive: false },
    ...{ least: null, most: null, maxLength: null },
    type: type === 'url' ? 'email' : label !== undefined && type !== 'choices' ? 'choice' : type,
    // The label as it was when someone chose it.
    options: values.map((value, index) => ({ value, label: labels[index] ?? value })),
  };
  return <ShownValue field={field} value={value} />;
}
