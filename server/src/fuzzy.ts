import parsePhoneNumber, {
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  Metadata,
  type CountryCode,
} from 'libphonenumber-js/max';

import type { FuzzyKind } from './match-kinds.ts';
import { phoneDigits, plainText } from './search-text.ts';

/** Spaces, hyphens, dots, apostrophes and the like. A + stays, so C++ is not C. */
const punctuation = /[\p{P}\p{Z}\p{Sk}\p{Cc}\p{Cf}\u02b9-\u02bf]/gu;

/** Without capitals, accents, spaces and punctuation, so "José-María" and "jose maria" are the same. */
export function simpleText(text: string) {
  const plain = plainText(text);
  // What is only punctuation, such as "?", would be the same as every other one.
  return plain.replace(punctuation, '') || plain.trim();
}

/** The @ stays, so what is before it never ends up in the domain. */
const simpleEmail = (email: string) => email.split('@').map(simpleText).join('@');

/**
 * The number as people call it from another country, such as +31655501234. One without a country code
 * needs the country. What is not a real number stays as someone wrote it.
 */
export function internationalPhone(phone: string, country?: string) {
  const defaultCountry = isCountry(country) ? country : undefined;
  // People write +31 (0)6, but nobody dials that 0.
  const text = phone.trim().replace(/^((?:\+|00).*?)\(0\)/, '$1');
  for (const one of [text, text.replace(/^00/, '+')]) {
    const number = parsePhoneNumber(one, { defaultCountry, extract: false });
    if (number?.isValid()) {
      return number.ext ? `${number.number}x${number.ext}` : number.number;
    }
  }
  return `=${phone}`;
}

/**
 * The ways to write the digits of a part of a phone number that someone searches for: 06 12 is also in
 * +31 6 12 when the Netherlands is the default country, and the other way round.
 */
export function phoneWays(typed: string, country?: string) {
  const digits = phoneDigits(typed);
  if (!digits) {
    return [];
  }
  if (!isCountry(country)) {
    return [digits];
  }
  const code = getCountryCallingCode(country);
  const metadata = new Metadata();
  metadata.selectNumberingPlan(country);
  const { numberingPlan } = metadata as unknown as {
    numberingPlan?: { nationalPrefix(): string | undefined };
  };
  const prefix = numberingPlan?.nationalPrefix() ?? '';
  // People write +31 (0)6, but nobody dials that 0.
  const international = /^\s*(?:\+|00)([^(]*)(?:\(0\))?(.*)$/.exec(typed);
  if (international) {
    const all = `${international[1]}${international[2]}`.replace(/\D/g, '');
    const national = all.startsWith(code) ? `${prefix}${all.slice(code.length)}` : '';
    return [digits, all, national].filter((way) => way.length > 2);
  }
  return prefix && digits.startsWith(prefix)
    ? [digits, `${code}${digits.slice(prefix.length)}`]
    : [digits];
}

/** The codes of the countries with phone numbers. */
export const countries: string[] = getCountries();

/** Whether this is the code of a country with phone numbers, such as NL. */
export const isCountry = (country?: string): country is CountryCode =>
  country !== undefined && isSupportedCountry(country);

/** What has to be the same for each kind. The country is the one of the contact. */
export const simplify: Record<FuzzyKind, (text: string, country?: string) => string> = {
  text: (text) => (text.includes('@') ? simpleEmail(text) : simpleText(text)),
  phone: internationalPhone,
};
