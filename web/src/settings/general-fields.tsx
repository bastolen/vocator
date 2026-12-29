import { ChoiceField, useLanguage, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';

export interface Setting {
  value: string;
  version: number;
  /** Whether it comes from .env. */
  inEnv: boolean;
}

export const zoneName = (timeZone: string) => timeZone.replaceAll('_', ' ');

/** The name of a country in the language of whoever looks. */
export function useCountryName() {
  const text = useWords(words);
  const { locale } = useLanguage();
  const names = new Intl.DisplayNames(locale, { type: 'region' });
  return (code: string) => (code ? (names.of(code) ?? code) : text.noCountry);
}

interface Props {
  /** What is saved now. */
  saved: string;
  value: string;
  /** Before the usual hint. */
  hint?: string;
  onChange: (value: string) => void;
}

export function TimeZoneField({ saved, value, hint, onChange }: Props) {
  const text = useWords(words);
  // The list of a browser has no UTC. Another name for a zone can be saved too.
  const zones = new Set(['UTC', saved, value, ...Intl.supportedValuesOf('timeZone')]);
  return (
    <ChoiceField
      label={text.timeZone}
      hint={[hint, text.timeZoneHint].filter(Boolean).join(' ')}
      value={value}
      options={[...zones].map((zone) => ({ value: zone, label: zoneName(zone) }))}
      onChange={onChange}
    />
  );
}

export function CountryField({
  countries,
  value,
  onChange,
}: Pick<Props, 'value' | 'onChange'> & {
  /** The codes of the countries with phone numbers. */
  countries: string[];
}) {
  const text = useWords(words);
  const { locale } = useLanguage();
  const countryName = useCountryName();
  const options = countries
    .map((code) => ({ value: code, label: countryName(code) }))
    .toSorted((one, other) => one.label.localeCompare(other.label, locale));
  return (
    <ChoiceField
      label={text.defaultCountry}
      hint={text.defaultCountryHint}
      value={value}
      options={[{ value: '', label: text.noCountry }, ...options]}
      onChange={onChange}
    />
  );
}
