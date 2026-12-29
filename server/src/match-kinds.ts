import type { FieldType } from './field-types.ts';

/**
 * The ways to compare besides `exact`. `text` does not look at capitals, accents, spaces and
 * punctuation. `phone` compares numbers in the international format.
 */
export const fuzzyKinds = ['text', 'phone'] as const;
export type FuzzyKind = (typeof fuzzyKinds)[number];

/** The most fields in one duplicate rule. */
export const mostFields = 10;

/**
 * When more contacts than this have the same value, it says nothing about who they are. Think of
 * "000" as a phone number. They are not shown then, or the list would have every pair of them.
 */
export const mostAlike = 20;

/** One field of a duplicate rule. */
export interface RuleField {
  /** `first_name`, `last_name`, `phone`, `email`, or the name of a custom field. */
  name: string;
  /** `exact`, one of `fuzzyKinds`, or a way of a plugin, such as `hello:vowels`. */
  match: string;
  /** Whether two empty fields are the same too. */
  emptyIsSame: boolean;
}

/** The fields that every contact has, as a duplicate rule uses them. The external ID always counts. */
export const mainFields = [
  { name: 'first_name', type: 'text' },
  { name: 'last_name', type: 'text' },
  { name: 'email', type: 'email' },
  { name: 'phone', type: 'phone' },
] as const satisfies { name: string; type: FieldType }[];

/** What "Fuzzy" means for a type of field. Without it, the field is always exact. */
export function fuzzyOf(type: FieldType): FuzzyKind | undefined {
  if (type === 'phone') {
    return 'phone';
  }
  if (type === 'text' || type === 'email' || type === 'url') {
    return 'text';
  }
}
