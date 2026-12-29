import type { FieldInputProps, FieldTypes } from '@vocator/plugin-kit/screen';
import { ChoiceField, plural, useWords } from '@vocator/ui-kit';

const words = {
  en: {
    none: 'No stars yet',
    stars: (count: number) => plural('en', count, { one: '1 star', other: `${count} stars` }),
  },
  nl: {
    none: 'Nog geen sterren',
    stars: (count: number) => plural('nl', count, { one: '1 ster', other: `${count} sterren` }),
  },
};

/** A screen reader says how many there are, and does not read each star. */
function Stars({ value }: { value: number }) {
  const text = useWords(words);
  return (
    <span role="img" aria-label={text.stars(value)}>
      {'★'.repeat(value)}
      {'☆'.repeat(Math.max(0, 5 - value))}
    </span>
  );
}

function StarsField({ label, hint, error, value, onChange }: FieldInputProps<number>) {
  const text = useWords(words);
  return (
    <ChoiceField
      {...{ label, hint, error }}
      value={String(value ?? '')}
      options={[
        { value: '', label: text.none },
        ...[1, 2, 3, 4, 5].map((count) => ({ value: String(count), label: text.stars(count) })),
      ]}
      onChange={(chosen) => onChange(chosen ? Number(chosen) : null)}
    />
  );
}

/** Has the types of contact fields of this plugin, by their key in the package.json. */
export const fieldTypes: FieldTypes = {
  stars: { Value: Stars, Input: StarsField },
};
