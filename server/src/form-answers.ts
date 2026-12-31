import { type FieldRules, type FieldType, type FieldValue } from './field-types.ts';
import { readValue } from './field-values.ts';
import { shownQuestions } from './form-conditions.ts';
import {
  fillable,
  hasOptions,
  questionsIn,
  type FormContent,
  type FormField,
  type FormTextKey,
  type PluginQuestion,
  type Question,
} from './form-content.ts';
import type { PluginQuestions } from './form-questions.ts';
import { isCountry } from './fuzzy.ts';
import { sure } from './sure.ts';

/** What a browser sends, by the name of the question. */
export type Sent = Record<string, string[]>;
export type Answers = Record<string, FieldValue>;

/** What someone agreed to. Later, the text of the form can be another one. */
export interface Consent {
  text: string;
  /** What the link behind the text said, and where it went. */
  linkText?: string;
  link?: string;
  /** Whether the box was ticked in advance. */
  checked: boolean;
  /** It was about marketing emails. */
  marketing?: true;
}

export interface ReadAnswers {
  answers: Answers;
  labels: Record<string, string | string[]>;
  consents: Record<string, Consent>;
  /** What visitors read about an answer that is not right, by the id of the question. */
  errors: Map<string, string>;
}

export interface Reading {
  /**
   * Whether the script of the page was there. Without it, everyone sees the questions with a condition,
   * so none of those is required.
   */
  hasScript: boolean;
  /** Only up to this step, from 0, for someone who goes on to the next one. */
  upTo?: number;
}

/** Turns the body of a request into the answers of each question. */
export function readSent(body: unknown): Sent {
  const sent: Sent = Object.create(null);
  for (const [name, value] of Object.entries((body ?? {}) as object)) {
    sent[name] = [value].flat().filter((part): part is string => typeof part === 'string');
  }
  return sent;
}

/** An answer that is not right, with the message of the form for it. */
class Wrong extends Error {
  key: FormTextKey;

  place?: number;

  constructor(key: FormTextKey, place?: number) {
    super(key);
    this.key = key;
    this.place = place;
  }
}

/** Reads a text of a type, or says that it is not one. */
function readAs(type: FieldType, text: string, key: FormTextKey) {
  try {
    return readValue({ type }, text);
  } catch {
    throw new Wrong(key);
  }
}

/** How long an answer can be. */
export const mostCharacters = ({
  type,
  maxLength,
}: {
  type: 'text' | 'long-text';
  maxLength?: number;
}) => maxLength ?? (type === 'text' ? 500 : 10_000);

function readText(type: 'text' | 'long-text', text: string, maxLength?: number) {
  const most = mostCharacters({ type, maxLength });
  // Browsers send every new line as two characters, and count it as one.
  const value = text.replaceAll('\r\n', '\n').trim();
  if (value.length > most) {
    throw new Wrong('tooLong', most);
  }
  return value || null;
}

function readNumber(text: string, { least, most }: { least?: number; most?: number }) {
  const value = readAs('number', text.replace(',', '.'), 'number') as number | null;
  if (value === null) {
    return null;
  }
  if (least !== undefined && value < least) {
    throw new Wrong('tooLow', least);
  }
  if (most !== undefined && value > most) {
    throw new Wrong('tooHigh', most);
  }
  return value;
}

/** Reads the answer to one question as its type wants it, and refuses one that does not fit. */
function readOne(block: Question, given: string[], plugins: PluginQuestions): FieldValue | null {
  const text = given[0] ?? '';
  switch (block.type) {
    case 'text':
    case 'long-text':
      return readText(block.type, text, block.maxLength);
    case 'hidden':
      // Nobody can do something about one that is too long.
      return readText('long-text', text.slice(0, 10_000));
    case 'email':
    case 'phone':
    case 'date':
      return readAs(block.type, text, block.type);
    case 'url': {
      const address = text.trim();
      // Few people type the first part of an address.
      return readAs(
        'url',
        !address || /^[a-z]+:/i.test(address) ? address : `https://${address}`,
        'url',
      );
    }
    case 'number':
    case 'slider':
      return readNumber(text, block);
    case 'rating': {
      const stars = readNumber(text, { least: 1, most: block.most });
      if (stars !== null && !Number.isInteger(stars)) {
        throw new Wrong('number');
      }
      return stars;
    }
    case 'country':
      if (!text) {
        return null;
      }
      if (!isCountry(text)) {
        throw new Wrong('required');
      }
      return text;
    case 'dropdown':
    case 'radio':
      if (!text) {
        return null;
      }
      if (!block.options.some(({ value }) => value === text)) {
        throw new Wrong('required');
      }
      return text;
    case 'checkboxes': {
      const chosen = block.options
        .map(({ value }) => value)
        .filter((value) => given.includes(value));
      if (given.some((value) => value && !chosen.includes(value))) {
        throw new Wrong('required');
      }
      return chosen.length ? chosen : null;
    }
    case 'checkbox':
    case 'consent':
      return Boolean(text);
    case 'plugin':
      return plugins.read(block, given);
  }
}

/**
 * Checks everything that someone filled in, in the same way for every browser. An answer to a question
 * that is not there because of its condition does not count, whatever it is.
 */
export function readAnswers(
  { blocks, texts }: FormContent,
  sent: Sent,
  plugins: PluginQuestions,
  { hasScript, upTo = Infinity }: Reading,
): ReadAnswers {
  const read: ReadAnswers = { answers: {}, labels: {}, consents: {}, errors: new Map() };
  for (const { block, step, isConditional } of shownQuestions(blocks, sent, plugins.baseOf)) {
    if (step > upTo) {
      break;
    }
    const { id, name } = block;
    const isRequired = block.type !== 'hidden' && block.required && (hasScript || !isConditional);
    try {
      const value = readOne(block, sent[name] ?? [], plugins);
      if (isRequired && (value === null || value === false)) {
        throw new Wrong('required');
      }
      if (value === null) {
        continue;
      }
      read.answers[name] = value;
      if (hasOptions(block)) {
        const labelOf = (value: string) =>
          sure(block.options.find((option) => option.value === value)).label;
        read.labels[name] = Array.isArray(value) ? value.map(labelOf) : labelOf(String(value));
      }
      if (block.type === 'consent' && value) {
        const { title: text, linkText, link, checked = false, marketing } = block;
        read.consents[name] = {
          ...{ text, checked },
          ...(linkText && { linkText, link }),
          ...(marketing && { marketing }),
        };
      }
    } catch (error) {
      const own = block.type !== 'hidden' && block.error?.trim();
      const { key, place } = error instanceof Wrong ? error : { key: 'required' as const };
      read.errors.set(id, own || texts[key].replace(/\{(least|most)\}/g, String(place ?? '')));
    }
  }
  return read;
}

/** The details of a contact, as `saveContact` wants them, and maybe the ID of who it is. */
export interface Details {
  vocatorId?: string;
  email?: string;
  externalId?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  fields: Record<string, FieldValue>;
}

const standard: Record<string, Exclude<keyof Details, 'fields'>> = {
  ...{ vocatorId: 'vocatorId', email: 'email', external_id: 'externalId', first_name: 'firstName' },
  ...{ last_name: 'lastName', phone: 'phone' },
};
/** What fits in the standard fields of a contact, as contacts.ts checks it. */
const standardLength: Record<string, number> = {
  ...{ vocatorId: 200, external_id: 200, first_name: 200, last_name: 200, phone: 50 },
};

/** The contact field that each question fills, by the name of the question. */
export const fieldsOf = ({ blocks }: FormContent) =>
  Object.fromEntries(
    questionsIn(blocks).flatMap(({ name, field }) => (field ? [[name, field] as const] : [])),
  );

/**
 * What a contact gets from the answers. An answer that the contact field cannot take only stays with
 * the entry. An empty one says nothing, and neither does a box that nobody ticked, so those never
 * replace what is there.
 */
export function detailsFrom(
  { blocks }: FormContent,
  answers: Answers,
  fields: FormField[],
  baseOf: (block: PluginQuestion) => FieldType | undefined,
) {
  const details: Details = { fields: {} };
  const notKept: string[] = [];
  for (const block of questionsIn(blocks)) {
    const value = answers[block.name];
    if (!block.field || value === undefined || value === false) {
      continue;
    }
    const field = fields.find(({ name }) => name === block.field);
    const base = block.type === 'plugin' ? baseOf(block) : undefined;
    const kept = field && fillable(block, base).includes(field.type) ? fit(field, value) : null;
    if (kept === null) {
      notKept.push(block.name);
    } else if (sure(field).name in standard) {
      details[sure(standard[sure(field).name])] = String(kept);
    } else {
      details.fields[sure(field).name] = kept;
    }
  }
  return { details, notKept };
}

function fit(field: FormField, value: FieldValue) {
  const maxLength = standardLength[field.name] ?? field.maxLength;
  const isText = field.type === 'text' || field.type === 'long-text';
  const rules: FieldRules = { ...field, maxLength };
  try {
    return readValue(rules, isText && !Array.isArray(value) ? String(value) : value);
  } catch {
    return null;
  }
}
