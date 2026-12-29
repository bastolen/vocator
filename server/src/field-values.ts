import { z } from 'zod';

import { Email } from './auth.ts';
import { Words } from './email-content.ts';
import { findOption, type FieldRules, type FieldValue } from './field-types.ts';

const longest = { text: 500, 'long-text': 10_000 };

/**
 * Reads a value as someone typed it, or as another system sent it. Nothing in it is `null`, which
 * empties the field. Throws a ZodError when it does not fit.
 */
export function readValue(rules: FieldRules, given: unknown): FieldValue | null {
  if (given === null || (typeof given === 'string' && !given.trim())) {
    return null;
  }
  if (Array.isArray(given) && !given.length) {
    return null;
  }
  return schemaOf(rules).parse(given);
}

/** What a value has to be for this type of field, with the limits that someone set. */
function schemaOf({ type, least, most, maxLength, options = [] }: FieldRules) {
  const text = (longest: number) =>
    Words(longest)
      .pipe(z.string().trim())
      .refine((text) => !maxLength || text.length <= maxLength, { params: { problem: 'length' } });
  const choice = z.string().transform((given, context) => {
    const found = findOption(options, given);
    if (found) {
      return found.value;
    }
    context.addIssue({ code: 'custom', message: 'No such option', params: { problem: 'option' } });
    return z.NEVER;
  });
  switch (type) {
    case 'text':
      return text(longest.text);
    case 'long-text':
      return text(longest['long-text']);
    case 'number':
      return z
        .union([
          z.number(),
          z
            .string()
            .trim()
            .regex(/^[+-]?\d+(\.\d+)?$/)
            .transform(Number),
        ])
        .pipe(z.number())
        .refine((number) => (least ?? number) <= number && number <= (most ?? number), {
          params: { problem: 'range' },
        });
    case 'date':
      return z.string().trim().pipe(z.iso.date());
    case 'date-time':
      return z
        .string()
        .trim()
        .pipe(z.iso.datetime({ offset: true }))
        .transform((time) => new Date(time).toISOString());
    case 'yes-no':
      return z.boolean();
    case 'choice':
      return choice;
    case 'choices':
      return z
        .array(choice)
        .max(500)
        .transform((values) => [...new Set(values)]);
    case 'email':
      return z.string().max(254).pipe(Email);
    case 'phone':
      return Words(50).pipe(z.string().trim().regex(/\d/));
    case 'url':
      return Words(2000)
        .pipe(z.string().trim())
        .refine((url) => /^https?:\/\/[^\s/]/i.test(url) && URL.canParse(url));
  }
}
