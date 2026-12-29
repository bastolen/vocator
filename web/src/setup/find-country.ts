/**
 * The country of someone's browser, or nothing. The time zone says more than the language, because
 * many people outside the United States have a browser in American English.
 */
export function findCountry(timeZone: string, language: string, countries: string[]): string {
  const { region = '' } = new Intl.Locale(language);
  const isThere = (country: string) => {
    // Not every browser knows the time zones of a country.
    const locale: Partial<Intl.Locale> = new Intl.Locale('und', { region: country });
    return Boolean(locale.getTimeZones?.()?.includes(timeZone));
  };
  const known = countries.includes(region) ? region : '';
  return known && isThere(known) ? known : (countries.find(isThere) ?? known);
}
