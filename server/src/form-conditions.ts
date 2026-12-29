import type { FieldType } from './field-types.ts';
import {
  allBlocks,
  blocksInside,
  hasOptions,
  isQuestion,
  questionsIn,
  type FormBlock,
  type PluginQuestion,
  type Question,
} from './form-content.ts';
import {
  allRules,
  comparedWith,
  goneFrom,
  isComplete,
  isGroup,
  type Kind,
  type Rule,
  type RuleGroup,
  type Subject,
} from './rules.ts';
import { sure } from './sure.ts';

/**
 * Decides which blocks of a form are there, by the answers to earlier questions. The browser of a
 * visitor and the server do this with the same code, and with the text that the browser sends.
 */

/** What a question of a plugin is based on, or nothing when the plugin is not there. */
export type BaseOf = (block: PluginQuestion) => FieldType | undefined;

const ofBase: Partial<Record<FieldType, Kind>> = {
  // The options are up to the plugin, so nobody can choose from them here.
  ...{ number: 'number', date: 'date', 'date-time': 'date', 'yes-no': 'yes-no' },
};
const kinds: Partial<Record<Question['type'], Kind>> = {
  ...{ number: 'number', rating: 'number', slider: 'number', date: 'date', country: 'choice' },
  ...{ dropdown: 'choice', radio: 'choice', checkboxes: 'choices' },
  ...{ checkbox: 'yes-no', consent: 'yes-no' },
};

function kindOf(block: Question, baseOf: BaseOf): Kind | undefined {
  if (block.type !== 'plugin') {
    return kinds[block.type] ?? 'text';
  }
  const base = baseOf(block);
  return base && (ofBase[base] ?? 'text');
}

/** What a condition of a block can be about: every question before it. */
export function subjectsBefore(
  blocks: FormBlock[],
  id: string,
  baseOf: BaseOf,
  countries: Subject['options'],
): Subject[] {
  const all = allBlocks(blocks);
  const before = all.slice(
    0,
    all.findIndex((block) => block.id === id),
  );
  return before.flatMap((block): Subject[] => {
    const kind = isQuestion(block) && kindOf(block, baseOf);
    return kind ? [{ ...about(block, kind, countries), fixed: true }] : [];
  });
}

const about = (block: Question, kind: Kind, countries: Subject['options']): Subject => ({
  ...{ on: block.id, kind, title: block.title, titles: {}, sensitive: false },
  options: hasOptions(block) ? block.options : block.type === 'country' ? countries : [],
  ...((kind === 'yes-no' || block.type === 'slider') && { always: true }),
});

/** An answer that a rule of a campaign can be about. */
export interface EntrySubject extends Subject {
  /** The options are codes of countries, which the browser has names for. */
  countries?: true;
}

/** What a rule in a campaign can be about after someone sent this form, such as `entry:course`. */
export const entrySubjects = (
  blocks: FormBlock[],
  baseOf: BaseOf,
  countries: string[],
): EntrySubject[] =>
  questionsIn(blocks).flatMap((block): EntrySubject[] => {
    const kind = kindOf(block, baseOf);
    if (!kind) {
      return [];
    }
    const codes = countries.map((code) => ({ value: code, label: code }));
    return [
      {
        ...about(block, kind, codes),
        ...{ on: `entry:${block.name}`, title: block.title || block.name },
        comparable: true,
        ...(block.type === 'country' && { countries: true }),
      },
    ];
  });

/** Whether every rule is about a question before the block, and about options that it still has. */
export const isGoodCondition = (condition: RuleGroup, subjects: Subject[]) =>
  allRules(condition).every((rule) => {
    const subject = subjects.find(({ on }) => on === rule.on);
    if (!isComplete(rule, subject)) {
      return false;
    }
    if (goneFrom(rule, sure(subject))) {
      return false;
    }
    const field = comparedWith(rule);
    if (field) {
      return subjects.some(({ on, kind }) => on === field && kind === sure(subject).kind);
    }
    if (
      !['choice', 'choices', 'campaign'].includes(sure(subject).kind) ||
      !Array.isArray(rule.value)
    ) {
      return true;
    }
    const known = new Set(sure(subject).options.map(({ value }) => value));
    return (rule.value as string[]).every((value) => known.has(value));
  });

/** A rule as the browser gets it, with the name of the question. */
interface Check extends Omit<Rule, 'on'> {
  name: string;
  kind: Kind;
}
export interface Checks extends Omit<RuleGroup, 'rules'> {
  rules: (Check | Checks)[];
}
type Sent = Record<string, string[]>;

/**
 * Whether the answers fit the condition. The page of a form has the code of this function in it, so it
 * cannot use anything from outside.
 */
export function isMatch({ match, rules }: Checks, sent: Sent): boolean {
  const seen = (text: unknown) => String(text).normalize().toLowerCase().trim();
  /** Whether what someone sent in meets one condition. */
  const fits = ({ name, kind, is, value }: Check) => {
    const given = (sent[name] ?? []).map((text) => text.trim()).filter(Boolean);
    const [first = ''] = given;
    if (is === 'filled') {
      return given.length > 0;
    }
    if (is === 'empty') {
      return !given.length;
    }
    if (kind === 'yes-no') {
      return Boolean(first) === value;
    }
    const wanted = [value].flat() as (string | number)[];
    if (kind === 'choice' || kind === 'choices') {
      const has = (one: string | number) => given.includes(String(one));
      return is === 'all' ? wanted.every(has) : wanted.some(has) === (is === 'any');
    }
    if (kind === 'number' || kind === 'date') {
      const answer = kind === 'date' ? first.slice(0, 10) : Number(first.replace(',', '.'));
      const [from, until] = wanted as [string, string];
      if (is === 'is-not') {
        return !first || answer !== from;
      }
      // Days as text have the right order.
      if (!first) {
        return false;
      }
      if (is === 'more' || is === 'after') {
        return answer > from;
      }
      if (is === 'less' || is === 'before') {
        return answer < from;
      }
      return is === 'between' ? answer >= from && answer <= until : answer === from;
    }
    const [answer, part] = [seen(first), seen(value)];
    if (is === 'is-not') {
      return answer !== part;
    }
    if (is === 'contains') {
      return answer.includes(part);
    }
    if (is === 'contains-not') {
      return !answer.includes(part);
    }
    if (is === 'starts') {
      return answer.startsWith(part);
    }
    if (is === 'ends') {
      return answer.endsWith(part);
    }
    return answer === part;
  };
  const parts = rules.map((rule) => {
    const found = 'rules' in rule ? isMatch(rule, sent) : fits(rule);
    return found !== Boolean(rule.not);
  });
  return match === 'all' ? parts.every(Boolean) : parts.some(Boolean);
}

/** Turns the condition of a block into what the browser needs. Nothing when it is always there. */
export function createChecks(blocks: FormBlock[], baseOf: BaseOf) {
  const known = new Map(
    allBlocks(blocks).flatMap((block) => {
      const kind = isQuestion(block) && kindOf(block, baseOf);
      return kind ? [[block.id, { name: block.name, kind }] as const] : [];
    }),
  );
  const ofGroup = ({ rules, ...group }: RuleGroup): Checks => ({
    ...group,
    rules: rules.map((item) => {
      if (isGroup(item)) {
        return ofGroup(item);
      }
      const { on, ...rule } = item;
      const question = known.get(on);
      // The plugin of that question is off, so nobody can answer it.
      return question
        ? { ...rule, ...question }
        : { ...rule, name: '', kind: 'text', is: 'filled' };
    }),
  });
  return (block: FormBlock) => {
    const condition = 'showIf' in block && block.showIf;
    return condition && condition.rules.length ? ofGroup(condition) : undefined;
  };
}

export interface ShownQuestion {
  block: Question;
  /** Which step it is in, from 0. */
  step: number;
  /** Whether it, or something around it, has a condition. */
  isConditional: boolean;
}

/**
 * The questions that are there with these answers, from top to bottom. An answer to one that is not
 * there does not count for the ones after it.
 */
export function shownQuestions(blocks: FormBlock[], sent: Sent, baseOf: BaseOf): ShownQuestion[] {
  const checksOf = createChecks(blocks, baseOf);
  const counted: Sent = Object.create(null);
  const shown: ShownQuestion[] = [];
  let step = 0;
  /** The condition of the step itself. */
  let around = { isThere: true, isConditional: false };
  const look = (block: FormBlock, outside: typeof around): typeof around => {
    const checks = checksOf(block);
    return {
      isThere: outside.isThere && (!checks || isMatch(checks, counted)),
      isConditional: outside.isConditional || Boolean(checks),
    };
  };
  function walk(blocks: FormBlock[], outside?: typeof around) {
    for (const block of blocks) {
      if (block.type === 'step') {
        step++;
        around = look(block, { isThere: true, isConditional: false });
        continue;
      }
      const { isThere, isConditional } = look(block, outside ?? around);
      if (!isThere) {
        continue;
      }
      walk(blocksInside(block), { isThere, isConditional });
      // Without its plugin a question is not in the form, so nobody can answer it.
      if (!isQuestion(block) || (block.type === 'plugin' && !baseOf(block))) {
        continue;
      }
      shown.push({ block, step, isConditional });
      counted[block.name] = sent[block.name] ?? [];
    }
  }
  walk(blocks);
  return shown;
}
