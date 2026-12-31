import { z } from 'zod';

import type { FieldType, Option } from './field-types.ts';

/** How many groups can be inside each other. The list with everything in it does not count. */
export const deepest = 5;
/** How many rules a segment can have in all its groups together. */
export const mostRules = 200;
/** The most days in a rule such as "in the next 30 days". */
export const mostDays = 36_500;
/** The most times in a rule such as "at least 3 emails". */
export const mostTimes = 10_000;

/** What a rule compares, which decides what it can say about it. */
export type Kind =
  | Exclude<FieldType, 'long-text' | 'email' | 'phone' | 'url'>
  | 'tags'
  | 'owner'
  | 'segment'
  | 'campaign'
  /** Something that people do or that happens to them. A rule counts how often. */
  | 'event';

/** Something that a rule can be about. */
export interface Subject {
  /**
   * `contact:city` for a field, `hello:greetings` for a rule of a plugin, and one word for what else
   * Vocator knows: `tags`, `owner`, `segment`, `added`, `activity`, and `unsubscribed` and
   * `blocked` with their `-reason`. Everything with `email:` is an event, such as
   * `email:opened`, and so is what someone did on a website, such as `visit:page`. `score:donor` is
   * about the points of a score, and `level:donor` about its level.
   * Only in a campaign, there is also `entry:course` for an answer, `start:total` for what the start of
   * a plugin gave, and `campaign` and `campaign-done` for other campaigns.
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
  /** Only for an event: what people can choose about it, such as which emails. */
  details?: Detail[];
  /** What someone needs to make a rule about it, such as `emails.view`. */
  permission?: string;
  /** Only for a score: what finds who has these points or this level. The levels go from low to high. */
  score?: { id: string; levels: { id: string; least: number | null }[] };
  /** This person does not have that permission, so they get nothing to choose from. */
  closed?: true;
}

/** Something about an event that a rule can choose. Without a choice, everything counts. */
export interface Detail {
  /** Its name in `where` of a rule, such as `email`. */
  key: string;
  /** Empty for what Vocator has a word for in each language. */
  title: string;
  titles: Record<string, string>;
  /**
   * With `whole`, it stands for many at once, such as every marketing email. With `unknown`, Vocator
   * does not find out who did it, such as for an email that does not follow clicks.
   */
  options: (Option & { whole?: true; unknown?: true })[];
  /**
   * People write what it is, such as an address in an email: exactly, or with `contains` or `starts` a part of it.
   * There are no `options` then.
   */
  free?: true;
}

export const Operator = z.enum([
  ...(['is', 'is-not', 'contains', 'contains-not', 'starts', 'ends'] as const),
  ...(['more', 'less', 'between'] as const),
  ...(['today', 'last', 'next', 'longer-ago', 'on', 'before', 'after'] as const),
  ...(['yearly-today', 'yearly-next'] as const),
  ...(['any', 'all', 'none'] as const),
  ...(['same', 'differs', 'filled', 'empty'] as const),
  ...(['at-least', 'at-most', 'exactly', 'never'] as const),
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

/** The most characters in an address. */
const longest = 2000;
const Part = z.strictObject({
  is: Operator,
  value: z.union([Value, z.array(z.string().max(longest)).max(100)]).optional(),
});
export type Part = z.infer<typeof Part>;
/** What someone chose about an event, by the key of a detail. */
export const Where = z.record(z.string().max(100), Part);

export interface Rule {
  on: string;
  is: Operator;
  value?: RuleValue;
  /** Only for an event: which ones count, by the key of a detail. */
  where?: Record<string, Part>;
  /** Only for an event: when it was. Without it, that can be at any time. */
  when?: Part;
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
  where: Where.optional(),
  when: Part.optional(),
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
  const where = Object.entries(item.where ?? {})
    .toSorted(([one], [other]) => (one < other ? -1 : 1))
    .map(([key, { is, value }]) => [key, is, value]);
  return [item.on, item.is, item.not, item.value, where, item.when?.is, item.when?.value];
}

export const areSame = (one: Rule | RuleGroup, other: Rule | RuleGroup) =>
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
  event: ['at-least', 'at-most', 'exactly', 'never'],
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
  'nothing' | 'text' | 'number' | 'numbers' | 'count' | 'day' | 'days' | 'list' | 'field' | 'times';

/** What someone fills in after they chose this operator. */
export function inputOf(kind: Kind, operator: Operator): Input | 'yes-no' {
  if (comparing.includes(operator)) {
    return 'field';
  }
  if (['filled', 'empty', 'today', 'yearly-today', 'never'].includes(operator)) {
    return 'nothing';
  }
  if (kind === 'event') {
    return 'times';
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
  times: z.int().min(1).max(mostTimes),
  'yes-no': z.boolean(),
};

/** When an event was. It never lies in the future. */
export const moment = { kind: 'date-time', past: true, always: true } as const;

/** Whether the period of a rule about an event says something. */
export const isGoodWhen = (when: Rule['when']) =>
  !when ||
  (operatorsOf(moment).includes(when.is) &&
    inputs[inputOf(moment.kind, when.is)].safeParse(when.value).success);

/** Whether someone chose something for each part in `where`. */
export const isGoodWhere = (where: Rule['where'] = {}, details: Detail[] = []) =>
  Object.entries(where).every(([key, { is, value }]) => {
    const detail = details.find((detail) => detail.key === key);
    return is === 'contains' || is === 'starts'
      ? detail?.free && inputs.text.safeParse(value).success
      : detail && is === 'any' && inputs.list.safeParse(value).success;
  });

/** What a rule about an event chose that is not there, by the key of the detail. */
export const goneFrom = ({ where = {} }: Rule, { details = [] }: Subject) =>
  details.find(({ key, options, free }) => {
    const chosen = where[key]?.value;
    return (
      !free &&
      Array.isArray(chosen) &&
      chosen.some((one) => !options.some(({ value }) => value === one))
    );
  })?.key;

/** Whether a rule says something that Vocator understands. The browser asks the same. */
export function isComplete({ is, value, where, when }: Rule, subject: Subject | undefined) {
  if (!subject || !operatorsOf(subject).includes(is)) {
    return false;
  }
  if (subject.kind === 'event') {
    if (!isGoodWhere(where, subject.details) || !isGoodWhen(when)) {
      return false;
    }
  } else if (where || when) {
    return false;
  }
  const input = inputOf(subject.kind, is);
  const ofIds = input === 'list' && ['tags', 'owner', 'segment', 'campaign'].includes(subject.kind);
  return (ofIds ? Ids : inputs[input]).safeParse(value).success;
}
