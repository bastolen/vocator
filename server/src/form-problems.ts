import { linkProblem, websiteField } from './email-content.ts';
import { FieldName, type FieldRules } from './field-types.ts';
import { readValue } from './field-values.ts';
import { isGoodCondition, subjectsBefore, type BaseOf } from './form-conditions.ts';
import {
  allBlocks,
  blocksInside,
  fillable,
  formTextKeys,
  hasSteps,
  isQuestion,
  questionsIn,
  stepTextKeys,
  type FormContent,
  type FormField,
  type Question,
  type WithOptions,
} from './form-content.ts';
import { countries, isCountry } from './fuzzy.ts';

export interface FormProblem {
  /** `blocks`, `texts-submit` with the key of a text, `after-text`, `after-link`, `sending-picture`, `action-` with the id of an action, or the id of a block. */
  at: string;
  problem:
    /** There is no question yet. */
    | 'empty'
    | 'title'
    | 'name'
    | 'name-taken'
    | 'no-options'
    | 'option-empty'
    | 'option-twice'
    | 'range'
    | 'step'
    | 'default'
    | 'field-gone'
    | 'field-type'
    | 'field-twice'
    | 'words'
    | 'columns'
    /** There is nothing before or after a step break. */
    | 'step-empty'
    /** It uses a question that is not before it, or an option that is gone. */
    | 'condition'
    | 'link'
    | 'picture'
    | 'gone'
    /** It links to a file that is gone. */
    | 'file-gone'
    | 'text'
    /** An action does not say what it is about, or that is gone. */
    | 'action'
    | 'action-gone'
    /** The email of the action was never published. */
    | 'action-unpublished'
    /** The action needs a question for the email address of the contact. */
    | 'action-address'
    /** The plugin is not there, something in its question is wrong, or it says so itself. */
    | 'plugin'
    | 'broken'
    | 'own';
  /** What a plugin says about it, in English and in other languages. */
  detail?: string;
  details?: Record<string, string>;
}

type Kind = FormProblem['problem'];

/** Whether an answer of this type can start as the default that someone chose. */
function fitsDefault(rules: FieldRules, value: unknown) {
  if (value === undefined || value === '') {
    return true;
  }
  try {
    return readValue(rules, value) !== null;
  } catch {
    return false;
  }
}

const isEmpty = (text?: string) => !text?.trim();

/** Everyone gets the same form, so a merge tag never says where a link goes. */
const isLink = (link: string) => !linkProblem(link.trim()) && !websiteField(link);
const isWebAddress = (link = '') => /^https?:/i.test(link.trim()) && isLink(link);

function optionProblems({ options }: WithOptions): Kind[] {
  if (!options.length) {
    return ['no-options'];
  }
  if (options.some(({ label, value }) => isEmpty(label) || isEmpty(value))) {
    return ['option-empty'];
  }
  const values = options.map(({ value }) => value.trim().toLowerCase());
  return new Set(values).size < values.length ? ['option-twice'] : [];
}

/** What is not right about the settings of one kind of question, besides what all of them have. */
function ownProblems(block: Question): Kind[] {
  switch (block.type) {
    case 'text':
    case 'long-text':
      return fitsDefault({ type: block.type, maxLength: block.maxLength }, block.default)
        ? []
        : ['default'];
    case 'email':
    case 'phone':
    case 'url':
    case 'date':
      return fitsDefault({ type: block.type }, block.default) ? [] : ['default'];
    case 'country':
      return !block.default || isCountry(block.default) ? [] : ['default'];
    case 'number': {
      const { least, most } = block;
      if (least !== undefined && most !== undefined && least > most) {
        return ['range'];
      }
      return fitsDefault({ type: 'number', least, most }, block.default) ? [] : ['default'];
    }
    case 'rating': {
      const { default: stars, most } = block;
      return stars === undefined || (stars >= 1 && stars <= most) ? [] : ['default'];
    }
    case 'slider': {
      const { least, most, step } = block;
      if (least >= most) {
        return ['range'];
      }
      if (step <= 0 || step > most - least) {
        return ['step'];
      }
      return fitsDefault({ type: 'number', least, most }, block.default) ? [] : ['default'];
    }
    case 'dropdown':
    case 'radio':
    case 'checkboxes': {
      const wrong = optionProblems(block);
      const chosen = [block.default ?? []].flat().filter((value) => value);
      const known = chosen.every((value) => block.options.some((option) => option.value === value));
      return wrong.length || known ? wrong : ['default'];
    }
    case 'consent': {
      const { link, linkText } = block;
      if (isEmpty(link) && isEmpty(linkText)) {
        return [];
      }
      return isEmpty(linkText) || !isWebAddress(link) ? ['link'] : [];
    }
    default:
      return [];
  }
}

const everyCountry = countries.map((value) => ({ value, label: value }));

/**
 * What has to change before a form can be published. A draft may be unfinished. What plugins say about
 * their questions, and pictures that are gone, is in forms.ts.
 */
export function findFormProblems(
  { blocks, texts, after }: FormContent,
  fields: FormField[],
  baseOf: BaseOf,
): FormProblem[] {
  const problems: FormProblem[] = [];
  const add = (at: string, ...found: Kind[]) =>
    problems.push(...found.map((problem) => ({ at, problem })));
  const names = new Set<string>();
  const filled = new Set<string>();
  // One of only hidden questions has nothing to fill in.
  if (questionsIn(blocks).every(({ type }) => type === 'hidden')) {
    add('blocks', 'empty');
  }
  for (const [index, { id, type }] of blocks.entries()) {
    const [before, after] = [blocks[index - 1], blocks[index + 1]];
    if (type === 'step' && (!before || !after || after.type === 'step')) {
      add(id, 'step-empty');
    }
  }
  for (const block of allBlocks(blocks)) {
    const { id } = block;
    if ('showIf' in block && block.showIf) {
      const subjects = subjectsBefore(blocks, id, baseOf, everyCountry);
      if (!isGoodCondition(block.showIf, subjects)) {
        add(id, 'condition');
      }
    }
    if (block.type === 'columns' || block.type === 'section') {
      if (!blocksInside(block).length) {
        add(id, 'columns');
      }
      continue;
    }
    if (block.type === 'heading') {
      if (isEmpty(block.text)) {
        add(id, 'words');
      }
      continue;
    }
    if (block.type === 'paragraph') {
      const parts = block.lines.flatMap(({ text }) => text);
      if (parts.every(({ text }) => isEmpty(text))) {
        add(id, 'words');
      } else if (parts.some(({ link }) => link !== undefined && !isLink(link))) {
        add(id, 'link');
      }
      continue;
    }
    if (block.type === 'image') {
      if (!block.picture) {
        add(id, 'picture');
      }
      continue;
    }
    if (!isQuestion(block)) {
      continue;
    }
    if (isEmpty(block.title)) {
      add(id, 'title');
    }
    if (!FieldName.safeParse(block.name).success) {
      add(id, 'name');
    } else if (names.has(block.name)) {
      add(id, 'name-taken');
    }
    names.add(block.name);
    add(id, ...ownProblems(block));
    if (!block.field) {
      continue;
    }
    const field = fields.find(({ name }) => name === block.field);
    const base = block.type === 'plugin' ? baseOf(block) : undefined;
    if (!field) {
      add(id, 'field-gone');
    }
    // Without the plugin, there is something else to do first.
    else if (block.type === 'plugin' && !base) {
      continue;
    } else if (!fillable(block, base).includes(field.type)) {
      add(id, 'field-type');
    } else if (filled.has(field.name)) {
      add(id, 'field-twice');
    }
    filled.add(block.field);
  }
  const unused: readonly string[] = hasSteps(blocks) ? [] : stepTextKeys;
  for (const key of formTextKeys) {
    if (isEmpty(texts[key]) && !unused.includes(key)) {
      add(`texts-${key}`, 'text');
    }
  }
  if (after.type === 'message' && isEmpty(after.text)) {
    add('after-text', 'text');
  }
  if (after.type === 'page' && !isWebAddress(after.link)) {
    add('after-link', 'link');
  }
  return problems;
}
