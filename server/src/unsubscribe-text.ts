import { z } from 'zod';

export const lineLanguages = ['en', 'nl'] as const;
export type LineLanguage = (typeof lineLanguages)[number];

/** The line that Vocator adds. The words between [ and ] are the link. */
export interface Line {
  language: LineLanguage;
  text: string;
}

export const withLink = /^([^[\]]*)\[([^[\]]*\S[^[\]]*)\]([^[\]]*)$/;
/** An empty text is for the line of Vocator itself. */
export const LineText = z
  .string()
  .trim()
  .max(500, 'can have at most 500 characters')
  .refine(
    (text) => !text || withLink.test(text),
    'needs one link between [ and ], such as [Unsubscribe]',
  );
