import { z } from 'zod';

/** What a custom field can hold. A type never changes after the field is saved. */
export const FieldType = z.enum([
  ...(['text', 'long-text', 'number', 'date', 'date-time', 'yes-no'] as const),
  ...(['choice', 'choices', 'email', 'phone', 'url'] as const),
]);
export type FieldType = z.infer<typeof FieldType>;

/** People read the label. The value is the code for other systems. */
export interface Option {
  label: string;
  value: string;
}

/** What the value of a field has to be. */
export interface FieldRules {
  type: FieldType;
  /** The lowest and highest number. */
  least?: number | null;
  most?: number | null;
  /** The most characters of a text. */
  maxLength?: number | null;
  options?: Option[];
}

export type FieldValue = string | number | boolean | string[];

/** Only small letters, numbers and underscores, so it always fits in a merge tag. */
export const FieldName = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/);

/** A name for a title, such as `favorite_course` for "Favorite course". */
export function suggestName(title: string) {
  const name = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[_0-9]+/, '')
    .slice(0, 60)
    .replace(/_+$/, '');
  return name || 'field';
}

/** The option with this value or this label. If they point to different options, the value counts. */
export function findOption(options: Option[], given: string) {
  const wanted = given.trim();
  const same = (text: string) => text.toLowerCase() === wanted.toLowerCase();
  return (
    options.find(({ value }) => value === wanted) ??
    options.find(({ value }) => same(value)) ??
    options.find(({ label }) => same(label))
  );
}
