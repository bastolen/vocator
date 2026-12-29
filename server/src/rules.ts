import { z } from 'zod';

import type { FieldType, Option } from './field-types.ts';

/** How many groups can be inside each other. The list with everything in it does not count. */
export const deepest = 5;
/** How many rules a segment can have in all its groups together. */
export const mostRules = 200;
/** The most days in a rule such as "in the next 30 days". */
export const mostDays = 36_500;

/** What a rule compares, which decides what it can say about it. */
export type Kind =
  | Exclude<FieldType, 'long-text' | 'email' | 'phone' | 'url'>
  | 'tags'
  | 'owner'
  | 'segment'
  | 'campaign';

/** Something that a rule can be about. */
export interface Subject {
  /**
   * `contact:city` for a field, `hello:greetings` for a rule of a plugin, and one word for what else
   * Vocator knows: `tags`, `owner`, `segment`, `added`, `activity`, and `unsubscribed` and
   * `blocked` with their `-reason`. Only in a campaign, there is also `entry:course` for an answer,
   * `start:total` for what the start of a plugin gave, and
   * `campaign` and `campaign-done` for other campaigns.
   */
  on: string;
  kind: Kind;
  /** Empty for what Vocator has a word for in each language. */
  title: string;
  titles: Record<string, string>;
  options: Option[];
  sensitive: boolean;
  /** It never lies in the future, such as the last activity. */
  past?: true;
  /** Everyone has it, so it is never empty. */
  always?: true;
  /** It is only compared with days that someone chose, and never with today. */
  fixed?: true;
  /** It can be compared with a field of the contact, such as an answer in a campaign. */
  comparable?: true;
  /** The title of the plugin that added it. */
  plugin?: { title: string; titles: Record<string, string> };
}

export const Operator = z.enum([
  ...(['is', 'is-not', 'contains', 'contains-not', 'starts', 'ends'] as const),
  ...(['more', 'less', 'between'] as const),
  ...(['today', 'last', 'next', 'longer-ago', 'on', 'before', 'after'] as const),
  ...(['yearly-today', 'yearly-next'] as const),
  ...(['any', 'all', 'none'] as const),
  ...(['same', 'differs', 'filled', 'empty'] as const),
]);
export type Operator = z.infer<typeof Operator>;

const Value = z.union([
  z.string().max(500),
  z.number(),
  z.boolean(),
  z.array(z.string().max(200)).max(1000),
  z.array(z.number()).max(2),
]);
export type RuleValue = z.infer<typeof Value>;

export interface Rule {
  on: string;
  is: Operator;
  value?: RuleValue;
  /** For "and not". */
  not?: true;
}

/** `all` is "and", and `any` is "or". */
export interface RuleGroup {
  match: 'all' | 'any';
  rules: (Rule | RuleGroup)[];
  not?: true;
}

export const isGroup = (item: Rule | RuleGroup): item is RuleGroup => 'rules' in item;

const OneRule = z.strictObject({
  on: z.string().max(200),
  is: Operator,
  value: Value.optional(),
  not: z.literal(true).optional(),
});

/** One schema for each level, so rules that go too deep do not fit in it. */
function groupAt(level: number): z.ZodType<RuleGroup> {
  const item = level < deepest ? z.union([OneRule, groupAt(level + 1)]) : OneRule;
  return z.strictObject({
    match: z.enum(['all', 'any']),
    rules: z.array(item).max(mostRules),
    not: z.literal(true).optional(),
  }) as z.ZodType<RuleGroup>;
}
export const Rules = groupAt(0);

/** Every rule, also those in groups. */
export const allRules = ({ rules }: RuleGroup): Rule[] =>
  rules.flatMap((item) => (isGroup(item) ? allRules(item) : [item]));

/** With the keys in one order, because PostgreSQL has its own. */
function inOrder(item: Rule | RuleGroup): object {
  if (isGroup(item)) {
    return [item.match, item.not, item.rules.map(inOrder)];
  }
  return [item.on, item.is, item.not, item.value];
}

export const areSame = (one: RuleGroup, other: RuleGroup) =>
  JSON.stringify(inOrder(one)) === JSON.stringify(inOrder(other));

const known: Operator[] = ['filled', 'empty'];
const days: Operator[] = [
  ...(['today', 'last', 'next', 'longer-ago', 'on', 'before', 'after'] as const),
  'between',
];
const aboutToday: Operator[] = [
  ...(['today', 'last', 'next', 'longer-ago', 'yearly-today', 'yearly-next'] as const),
];
const byKind: Record<Kind, Operator[]> = {
  text: ['is', 'is-not', 'contains', 'contains-not', 'starts', 'ends', ...known],
  number: ['is', 'is-not', 'more', 'less', 'between', ...known],
  date: [...days, 'yearly-today', 'yearly-next', ...known],
  'date-time': [...days, ...known],
  'yes-no': ['is', ...known],
  choice: ['any', 'none', ...known],
  choices: ['any', 'all', 'none', ...known],
  tags: ['any', 'all', 'none', ...known],
  owner: ['any', 'none', ...known],
  segment: ['any', 'none'],
  campaign: ['any', 'none'],
};
/** With a field of the contact, of the same kind. */
export const comparing: Operator[] = ['same', 'differs'];
const canCompare: Kind[] = ['text', 'number', 'date', 'yes-no', 'choice'];

/** What a rule about this can say, in the order of the list. */
export const operatorsOf = ({
  kind,
  past,
  always,
  fixed,
  comparable,
}: Pick<Subject, 'kind' | 'past' | 'always' | 'fixed' | 'comparable'>) => [
  ...byKind[kind].filter(
    (operator) =>
      !(past && operator === 'next') &&
      !(always && known.includes(operator)) &&
      !(fixed && aboutToday.includes(operator)),
  ),
  ...(comparable && canCompare.includes(kind) ? comparing : []),
];

/** The contact field that a rule compares an answer with, such as `contact:city`. */
export const comparedWith = ({ is, value }: Rule) =>
  comparing.includes(is) && typeof value === 'string' ? value : undefined;

/** What someone fills in after the operator. */
export type Input =
  'nothing' | 'text' | 'number' | 'numbers' | 'count' | 'day' | 'days' | 'list' | 'field';

/** What someone fills in after they chose this operator. */
export function inputOf(kind: Kind, operator: Operator): Input | 'yes-no' {
  if (comparing.includes(operator)) {
    return 'field';
  }
  if (['filled', 'empty', 'today', 'yearly-today'].includes(operator)) {
    return 'nothing';
  }
  if (['last', 'next', 'longer-ago', 'yearly-next'].includes(operator)) {
    return 'count';
  }
  if (['any', 'all', 'none'].includes(operator)) {
    return 'list';
  }
  if (kind === 'number') {
    return operator === 'between' ? 'numbers' : 'number';
  }
  if (kind === 'date' || kind === 'date-time') {
    return operator === 'between' ? 'days' : 'day';
  }
  return kind === 'yes-no' ? 'yes-no' : 'text';
}

const Day = z.iso.date();
const Ids = z.array(z.uuid()).min(1);
const inputs: Record<ReturnType<typeof inputOf>, z.ZodType> = {
  nothing: z.undefined(),
  text: z.string().trim().min(1).max(500),
  number: z.number(),
  numbers: z.tuple([z.number(), z.number()]).refine(([from, to]) => from <= to),
  count: z.int().min(1).max(mostDays),
  day: Day,
  days: z.tuple([Day, Day]).refine(([from, to]) => from <= to),
  list: z.array(z.string().min(1)).min(1),
  field: z.string().startsWith('contact:'),
  'yes-no': z.boolean(),
};

/** Whether a rule says something that Vocator understands. The browser asks the same. */
export function isComplete({ is, value }: Rule, subject: Subject | undefined) {
  if (!subject || !operatorsOf(subject).includes(is)) {
    return false;
  }
  const input = inputOf(subject.kind, is);
  const ofIds = input === 'list' && ['tags', 'owner', 'segment', 'campaign'].includes(subject.kind);
  return (ofIds ? Ids : inputs[input]).safeParse(value).success;
}
