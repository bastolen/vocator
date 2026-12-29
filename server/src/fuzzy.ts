import parsePhoneNumber, {
  getCountries,
  isSupportedCountry,
  type CountryCode,
} from 'libphonenumber-js/max';

import type { FuzzyKind } from './match-kinds.ts';
import { sure } from './sure.ts';

/** Letters that Unicode does not see as another letter with an accent. */
const letters: Record<string, string> = {
  ...{ ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ħ: 'h', ı: 'i' },
  // The end of a Greek word has its own s.
  ς: 'σ',
};
const others = new RegExp(`[${Object.keys(letters).join('')}]`, 'g');
/**
 * The accents of Latin, Greek and Cyrillic, and the vowel marks that Hebrew and Arabic can leave out.
 * In other writing, such as Hindi and Japanese, a mark makes another sound, so it has to stay.
 */
const accents = /[\u0300-\u036f\u0591-\u05bd\u05bf-\u05c7\u064b-\u0655\u0670]/g;
/** Spaces, hyphens, dots, apostrophes and the like. A + stays, so C++ is not C. */
const punctuation = /[\p{P}\p{Z}\p{Sk}\p{Cc}\p{Cf}\u02b9-\u02bf]/gu;

/** Without capitals, accents, spaces and punctuation, so "José-María" and "jose maria" are the same. */
export function simpleText(text: string) {
  const plain = text
    .normalize('NFKD')
    .replace(accents, '')
    .toLowerCase()
    .replace(others, (letter) => sure(letters[letter]))
    .normalize('NFC');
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
