import type { FieldType, Option } from '../../../server/src/field-types.ts';
import {
  formLimits,
  freeName,
  hasOptions,
  isQuestion,
  questionsIn,
  ratingStars,
  type FormBlock,
  type FormColumns,
  type FormSection,
  type PluginQuestion,
  type Question,
  type WithOptions,
} from '../../../server/src/form-content.ts';
import { isGroup as isRules, type RuleGroup } from '../../../server/src/rules.ts';
import { sure } from '../sure.ts';
import type { FormWords } from './words.ts';

/** The blocks of a form: what someone can add, and what a new one starts with. */

export type FormKind = FormBlock['type'];
/** A question that a plugin can add, with the settings it starts with. */
export type PluginKind = Pick<
  PluginQuestion,
  'plugin' | 'question' | 'kind' | 'pluginName' | 'settings'
> & { base: FieldType };
/** Everything that someone can add. */
export type FormAdded = Exclude<FormKind, 'plugin'> | PluginKind;

/** The kinds of Vocator itself, with what belongs together in one group. */
export const kindGroups = [
  {
    group: 'questions',
    kinds: ['text', 'long-text', 'email', 'phone', 'number', 'url', 'date', 'country'],
  },
  {
    group: 'choices',
    kinds: ['dropdown', 'radio', 'checkboxes', 'checkbox', 'consent', 'rating', 'slider'],
  },
  { group: 'layout', kinds: ['heading', 'paragraph', 'image', 'columns', 'section', 'step'] },
  { group: 'other', kinds: ['hidden'] },
] as const satisfies { group: string; kinds: Exclude<FormKind, 'plugin'>[] }[];

export const isColumns = (block: FormBlock): block is FormColumns => block.type === 'columns';
/** A block that can have a condition. Nobody sees a hidden field, so that one is always there. */
export type Conditional = Exclude<FormBlock, { type: 'hidden' }>;
export const isConditional = (block: FormBlock): block is Conditional => block.type !== 'hidden';

/** Changes every block, from the inside to the outside. A block that stays the same is the same one. */
const mapBlocks = (
  blocks: FormBlock[],
  change: <B extends FormBlock>(block: B) => B,
): FormBlock[] =>
  blocks.map((block) => {
    if (isColumns(block)) {
      const columns = block.columns.map((column) => ({
        ...{ ...column, blocks: column.blocks.map(change) },
      }));
      const same = columns.every(({ blocks }, index) =>
        blocks.every((leaf, at) => leaf === sure(block.columns[index]).blocks[at]),
      );
      return change(same ? block : { ...block, columns });
    }
    if (block.type !== 'section') {
      return change(block);
    }
    const inside = mapBlocks(block.blocks, change) as FormSection['blocks'];
    const same = inside.every((one, at) => one === block.blocks[at]);
    return change(same ? block : { ...block, blocks: inside });
  });

/** Changes the rules about one question. */
const mapRules = (
  { rules, ...group }: RuleGroup,
  change: (rule: Exclude<RuleGroup['rules'][number], RuleGroup>) => typeof rule,
): RuleGroup => ({
  ...group,
  rules: rules.map((item) => (isRules(item) ? mapRules(item, change) : change(item))),
});

/** Conditions follow the value of an option, so they still mean the same. */
export function followOptions(blocks: FormBlock[], before: FormBlock, after: FormBlock) {
  if (!hasOptions(before) || !hasOptions(after)) {
    return blocks;
  }
  const changed = before.options.flatMap(({ value }, index) => {
    const next = after.options[index]?.value;
    return next === undefined || next === value ? [] : [{ value, next }];
  });
  const [one] = changed;
  // More than one is another order or another list, and then nothing says which one became which.
  if (changed.length !== 1 || before.options.length !== after.options.length || !one) {
    return blocks;
  }
  if (before.options.filter(({ value }) => value === one.value).length > 1) {
    return blocks;
  }
  return mapBlocks(blocks, (block) => {
    if (!isConditional(block) || !block.showIf) {
      return block;
    }
    if (!JSON.stringify(block.showIf).includes(before.id)) {
      return block;
    }
    const showIf = mapRules(block.showIf, (rule) =>
      rule.on === before.id && Array.isArray(rule.value)
        ? {
            ...rule,
            value: (rule.value as string[]).map((value) =>
              value === one.value ? one.next : value,
            ),
          }
        : rule,
    );
    return { ...block, showIf };
  });
}

const namesIn = (blocks: FormBlock[], without?: string) =>
  new Set(questionsIn(blocks).flatMap(({ id, name }) => (id === without ? [] : [name])));

/** The name for a title, that no other question has. Without a title there is none yet. */
export const nameFor = (title: string, blocks: FormBlock[], id?: string) =>
  title.trim() ? freeName(title, namesIn(blocks, id)) : '';

/** Another title, and the name that goes along as long as nobody chose another one. */
export function withTitle(
  block: Question,
  title: string,
  blocks: FormBlock[],
  isFixed: boolean,
): Question {
  const follows = !block.name || block.name === nameFor(block.title, blocks, block.id);
  const name = follows && !isFixed ? nameFor(title, blocks, block.id) : block.name;
  return { ...block, title, name };
}

/** Fills a field of every contact, unless another question does that already. */
const mapped = (field: 'email' | 'phone', blocks: FormBlock[]) =>
  questionsIn(blocks).some((block) => block.field === field) ? {} : { field };

/** A new block of this type, with a title and a name that is still free for a question. */
export function newBlock(
  type: FormAdded,
  id: string,
  blocks: FormBlock[],
  { start }: FormWords,
): FormBlock {
  const titled = (title: string) => ({ id, title, name: nameFor(title, blocks) });
  if (typeof type !== 'string') {
    const { base: _, settings, ...kind } = type;
    return { ...titled(''), ...kind, type: 'plugin', settings: structuredClone(settings) };
  }
  switch (type) {
    case 'heading':
      return { id, type, text: '', level: 2 };
    case 'paragraph':
      return { id, type, lines: [{ text: [] }] };
    case 'image':
      return { id, type };
    case 'columns':
      return { id, type, columns: [1, 1].map((width) => ({ width, blocks: [] })) };
    case 'section':
      return { id, type, blocks: [] };
    case 'step':
      return { id, type };
    case 'email':
    case 'phone':
      return { ...titled(start[type]), type, ...mapped(type, blocks) };
    case 'country':
      return { ...titled(start.country), type };
    case 'consent':
      return { ...titled(start.consent), type };
    case 'dropdown':
    case 'radio':
    case 'checkboxes': {
      const options = ['1', '2'].map((place) => start.option(place));
      return { ...titled(''), type, options: options.map((label) => ({ label, value: label })) };
    }
    case 'rating':
      return { ...titled(''), type, most: ratingStars.standard };
    case 'slider':
      return { ...titled(''), type, least: 0, most: 10, step: 1 };
    default:
      return { ...titled(''), type };
  }
}

/**
 * The same again. Two questions cannot have one name or fill one contact field. Inside a group, the
 * conditions are about the new questions.
 */
export function duplicate(block: FormBlock, blocks: FormBlock[], newId: () => string): FormBlock {
  const taken = namesIn(blocks);
  const ids = new Map<string, string>();
  const copy = <B extends FormBlock>(old: B): B => {
    const next: FormBlock = { ...structuredClone(old), id: newId() };
    ids.set(old.id, next.id);
    if (isQuestion(next)) {
      delete next.field;
      if (next.name) {
        next.name = freeName(next.name, taken);
      }
      taken.add(next.name);
    }
    return next as B;
  };
  const [copied] = mapBlocks([block], copy);
  const [next] = mapBlocks([sure(copied)], (block) =>
    isConditional(block) && block.showIf
      ? {
          ...block,
          showIf: mapRules(block.showIf, (rule) => ({ ...rule, on: ids.get(rule.on) ?? rule.on })),
        }
      : block,
  );
  return sure(next);
}

/** The default goes along when the value of an option changes or goes away. */
const withDefault = <B extends WithOptions>(block: B, from: string, to?: string): B => {
  if (block.type !== 'checkboxes') {
    return block.default === from ? { ...block, default: to || undefined } : block;
  }
  const chosen = block.default?.flatMap((value) => (value === from ? (to ? [to] : []) : [value]));
  return { ...block, default: chosen?.length ? chosen : undefined };
};

/**
 * Another label or value. The value follows the label while they are the same, unless it is `kept`:
 * something else already knows that value, such as the contact field.
 */
export function changeOption(
  block: WithOptions,
  index: number,
  change: Partial<Option>,
  isKept: (value: string) => boolean,
): WithOptions {
  const old = sure(block.options[index]);
  const follows = change.label !== undefined && old.value === old.label && !isKept(old.value);
  const next = { ...old, ...change, ...(follows && { value: sure(change.label) }) };
  const options = block.options.map((option, at) => (at === index ? next : option));
  // Of two options with the same value, the default is still the other one.
  const isAlone = block.options.filter(({ value }) => value === old.value).length === 1;
  const changed = { ...block, options };
  return isAlone && next.value !== old.value
    ? withDefault(changed, old.value, next.value)
    : changed;
}

export function removeOption(block: WithOptions, index: number): WithOptions {
  const { value } = sure(block.options[index]);
  const options = block.options.filter((_, at) => at !== index);
  const changed = { ...block, options };
  return options.some((option) => option.value === value) ? changed : withDefault(changed, value);
}

/** The lines of a text that someone pasted, each only once. Lists in a text often start with a dash or a dot. */
export const linesOf = (text: string) => [
  ...new Set(
    text
      .split(/[\r\n]+/)
      .map((line) =>
        line
          .replace(/^\s*[-*•]\s+/, '')
          .trim()
          .slice(0, 200),
      )
      .filter(Boolean),
  ),
];

/** Adds options, as many as fit. */
export const insertOptions = <B extends WithOptions>(block: B, at: number, labels: string[]): B => {
  const added = labels
    .slice(0, formLimits.options - block.options.length)
    .map((label) => ({ label, value: label }));
  return { ...block, options: block.options.toSpliced(at, 0, ...added) };
};

/** Other options at once. A default that is not one of them goes away. */
export const setOptions = (block: WithOptions, options: Option[]): WithOptions =>
  block.options
    .filter(({ value }) => !options.some((option) => option.value === value))
    .reduce((changed, { value }) => withDefault(changed, value), { ...block, options });

/** Once the form was published, the questions in it keep their names. */
export const keepNames = (blocks: FormBlock[], published: ReadonlyMap<string, Question>) =>
  mapBlocks(blocks, (block) => {
    const name = isQuestion(block) && published.get(block.id)?.name;
    return name && (block as Question).name !== name ? { ...block, name } : block;
  });
