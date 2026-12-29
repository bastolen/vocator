import { useState } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { ChoiceField, Field, SelectField, useLanguage, useWords } from '@vocator/ui-kit';

import type { PatternRow } from './use-patterns.ts';
import { patternWords } from './words.ts';

// No category has these as its name, because spaces around a name go away.
const none = ' ';
const another = ' new';

/** One of the categories that patterns have already, or a new one. */
export function CategoryField({
  value,
  onChange,
}: {
  value: string;
  onChange: (category: string) => void;
}) {
  const text = useWords(patternWords);
  const { language } = useLanguage();
  const patterns = useApi<PatternRow[]>('/patterns').data;
  const [isNew, setIsNew] = useState(false);
  const known = [...new Set([value, ...(patterns ?? []).map(({ category }) => category)])]
    .filter((category) => category && !(isNew && category === value))
    .toSorted((a, b) => a.localeCompare(b, language));
  const write = (label: string) => (
    <Field
      label={label}
      hint={text.categoryHint}
      autoComplete="off"
      height={44}
      maxLength={60}
      autoFocus={isNew}
      value={value}
      onChange={(event) => {
        setIsNew(true);
        onChange(event.target.value);
      }}
    />
  );
  // Without any, there is nothing to choose from.
  if (!known.length) {
    return write(text.category);
  }
  const options = [
    { value: none, label: text.noCategory },
    ...known.map((category) => ({ value: category, label: category })),
    { value: another, label: text.newCategory },
  ];
  const Choice = options.length > 7 ? ChoiceField : SelectField;
  return (
    <>
      <Choice
        label={text.category}
        height={44}
        options={options}
        value={isNew ? another : value || none}
        onChange={(chosen) => {
          setIsNew(chosen === another);
          onChange(chosen === another || chosen === none ? '' : chosen);
        }}
      />
      {isNew && write(text.newCategory)}
    </>
  );
}
