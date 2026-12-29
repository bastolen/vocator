import { useCallback, useMemo } from 'react';

import { useLanguage } from '@vocator/ui-kit';

/** The name of a country in the language of whoever looks. */
export function useCountryName() {
  const { locale } = useLanguage();
  const names = useMemo(() => new Intl.DisplayNames(locale, { type: 'region' }), [locale]);
  return useCallback(
    (code: string) => {
      try {
        return names.of(code) ?? code;
      } catch {
        return code;
      }
    },
    [names],
  );
}
