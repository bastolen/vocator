import { z } from 'zod';

export const unsubscribeLink = 'email:unsubscribe_link';

/** The line that Vocator adds, with the link as a merge tag. */
export interface Line {
  text: string;
  /** Only known for the line of Vocator itself. */
  language?: 'en' | 'nl';
}

export const exampleLine = `You get this email because you are on our list. {{${unsubscribeLink}|Unsubscribe}}`;

/** What is before the link, the words of the link, and what is after it. Nothing without one link. */
export function splitLine(text: string) {
  const [, before = '', name, words = '', after = ''] =
    /^([^{}]*)\{\{([^{}|]*)\|([^{}]*)\}\}([^{}]*)$/.exec(text) ?? [];
  return name?.trim() === unsubscribeLink && words.trim()
    ? { before, words: words.trim(), after }
    : undefined;
}

/** An empty text is for the line of Vocator itself. */
export const LineText = z
  .string()
  .trim()
  .max(500, 'can have at most 500 characters')
  .refine(
    (text) => !text || splitLine(text),
    `needs one link with its words, such as {{${unsubscribeLink}|Unsubscribe}}`,
  );
