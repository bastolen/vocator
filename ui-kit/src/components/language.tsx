import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { sure } from './sure.ts';
import { words, type Words } from './words.ts';

const key = 'vocator-language';
const rightToLeft = ['ar', 'fa', 'he', 'ur'];

export type Direction = 'ltr' | 'rtl';

export interface Language {
  /** Such as `nl`. */
  language: string;
  /** For dates and numbers, such as `nl-BE`. */
  locale: string;
  direction: Direction;
  /** `1204` becomes `1,204` or `1.204`. */
  number: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** A day as in `2027-01-14`, or a moment. */
  date: (value: string | Date, options?: Intl.DateTimeFormatOptions) => string;
  /** What someone picked, or `device`. */
  choice: string;
  choose: (choice: string) => void;
}

export const directionOf = (language: string): Direction =>
  rightToLeft.includes(language) ? 'rtl' : 'ltr';

function build(
  language: string,
  locale = language === 'en' ? 'en-GB' : language,
  choice = 'device',
  choose = (_: string) => {},
): Language {
  return {
    language,
    locale,
    direction: directionOf(language),
    number: (value, options) => value.toLocaleString(locale, options),
    date: (value, options = { day: 'numeric', month: 'long', year: 'numeric' }) =>
      // A day without a time is the same day everywhere, so read it in the middle of that day.
      (typeof value === 'string' && value.length === 10
        ? new Date(`${value}T12:00:00`)
        : new Date(value)
      ).toLocaleString(locale, options),
    choice,
    choose,
  };
}

const Context = createContext<Language>(build('en'));

const known = (choice: string | null) => (choice && choice in words ? choice : undefined);

function stored() {
  try {
    return known(localStorage.getItem(key));
  } catch {
    // Without storage, Vocator follows the device.
  }
}

/** What someone chose, or else the language of the device. Also works when React does not. */
export function readLanguage(choice = stored()) {
  const device = navigator.languages.map((name) => sure(name.split('-')[0])).find(known);
  return known(choice ?? null) ?? device ?? 'en';
}

/** Goes around all of Vocator, once. It follows the device until someone chooses a language. */
export function LanguageProvider({
  language: fixed,
  direction,
  children,
}: {
  /** Only for examples and tests. */
  language?: string;
  /** Only for examples and tests. A language brings its own direction. */
  direction?: Direction;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState(() => stored() ?? 'device');
  const value = useMemo(() => {
    const language = fixed ?? readLanguage(choice);
    // The device also knows the country, such as `nl-BE`. An example looks the same everywhere.
    const locale = fixed
      ? undefined
      : navigator.languages.find((name) => name.split('-')[0] === language);
    const built = build(language, locale, choice, (next) => {
      setChoice(next);
      localStorage.setItem(key, next);
    });
    return direction ? { ...built, direction } : built;
  }, [fixed, direction, choice]);

  useLayoutEffect(() => {
    document.documentElement.lang = value.language;
    document.documentElement.dir = value.direction;
  }, [value]);

  return <Context value={value}>{children}</Context>;
}

/** The language, and dates and numbers the way people write them in it. */
export const useLanguage = () => useContext(Context);

/**
 * Picks the text in the language of the user. What is not translated stays English.
 *
 *   const text = useWords({
 *     en: { title: 'Courses', open: (count: number) => `${count} open` },
 *     nl: { title: 'Cursussen', open: (count: number) => `${count} open` },
 *   })
 */
export function useWords<T extends object>(
  translations: { en: T } & Record<string, Partial<T>>,
): T {
  const { language } = useLanguage();
  return { ...translations.en, ...translations[language] };
}

/** The words of the components themselves. */
export const useText = (): Words => useWords(words);

/** Whether this part of the page reads from right to left. */
export const readsRightToLeft = (element: Element) => getComputedStyle(element).direction === 'rtl';
