import { z } from 'zod';

import { layouts, storable, Words } from './email-content.ts';
import {
  findOption,
  suggestName,
  type FieldRules,
  type FieldType,
  type Option,
} from './field-types.ts';
import { allRules, mostRules, Rules } from './rules.ts';
import { ScoreChanges } from './score-changes.ts';
import { sure } from './sure.ts';

/**
 * What a form is made of: a list of blocks, and the texts that people get to see around them. A block
 * is a question or a part of the layout. It is stored as JSON with the number of this format. For
 * another question, add it to `questions` and to `questionKinds`. For a change that old forms do not
 * fit in, raise `format`.
 */

const id = z.string().regex(/^[\w-]{1,40}$/);
const PluginName = z.string().regex(/^[a-z][\w-]{0,99}$/i);
const mostSettings = 50_000;

/** How much there can be in a form. */
export const formLimits = { blocks: 200, options: 500, length: 10_000 };
/** How many stars a rating can have. */
export const ratingStars = { least: 3, most: 10, standard: 5 };

const Line = z.object({
  text: z
    .array(
      z.object({
        type: z.literal('text'),
        text: Words(50_000),
        bold: z.literal(true).optional(),
        italic: z.literal(true).optional(),
        underline: z.literal(true).optional(),
        strike: z.literal(true).optional(),
        link: Words(2000).optional(),
      }),
    )
    .max(500),
});
const Options = z.array(z.object({ label: Words(200), value: Words(200) })).max(formLimits.options);
const length = z.int().min(1).max(formLimits.length).optional();

/**
 * When a block is there, as rules about the answers to earlier questions. A rule has the id of the
 * question in `on`. Without it, the block is always there. See form-conditions.ts.
 */
const showIf = Rules.refine((rules) => allRules(rules).length <= mostRules).optional();

/** What every question has. A draft may be unfinished, so a title or a name can still be wrong. */
const question = {
  ...{ id, showIf },
  title: Words(500),
  /** What emails and other systems call the answer. It is fixed once the form was published. */
  name: Words(60),
  required: z.literal(true).optional(),
  /** Below the title. */
  help: Words(1000).optional(),
  /** In the place of the messages of the form, for when the answer is not right. */
  error: Words(500).optional(),
  /** The name of the contact field that the answer goes to. */
  field: Words(60).optional(),
};
const typed = {
  ...question,
  placeholder: Words(200).optional(),
  default: Words(10_000).optional(),
};

const leaves = [
  z.object({ ...typed, type: z.literal('text'), maxLength: length }),
  z.object({ ...typed, type: z.literal('long-text'), maxLength: length }),
  z.object({ ...typed, type: z.literal('email') }),
  z.object({ ...typed, type: z.literal('phone') }),
  z.object({
    ...{ ...question, type: z.literal('number') },
    ...{ placeholder: Words(200).optional(), default: z.number().optional() },
    ...{ least: z.number().optional(), most: z.number().optional() },
  }),
  z.object({ ...typed, type: z.literal('url') }),
  z.object({ ...question, type: z.literal('date'), default: Words(10).optional() }),
  /** The answer is the code of a country, such as NL. */
  z.object({ ...question, type: z.literal('country'), default: Words(2).optional() }),
  z.object({
    ...{ ...question, type: z.literal('dropdown'), options: Options },
    ...{ placeholder: Words(200).optional(), default: Words(200).optional() },
  }),
  z.object({
    ...{ ...question, type: z.literal('radio'), options: Options },
    default: Words(200).optional(),
  }),
  z.object({
    ...{ ...question, type: z.literal('checkboxes'), options: Options },
    default: z.array(Words(200)).max(formLimits.options).optional(),
  }),
  z.object({ ...question, type: z.literal('checkbox'), checked: z.literal(true).optional() }),
  z.object({
    ...{ ...question, type: z.literal('consent'), checked: z.literal(true).optional() },
    /** Behind the text, such as a link to the privacy policy. */
    ...{ linkText: Words(200).optional(), link: Words(2000).optional() },
    /** Who ticks it wants marketing emails, so they are subscribed again if they unsubscribed. */
    marketing: z.literal(true).optional(),
  }),
  z.object({
    ...{ ...question, type: z.literal('rating'), default: z.int().optional() },
    most: z.int().min(ratingStars.least).max(ratingStars.most),
  }),
  z.object({
    ...{ ...question, type: z.literal('slider'), default: z.number().optional() },
    ...{ least: z.number(), most: z.number(), step: z.number() },
  }),
  /** Nobody sees it, so its title is only for the people who work with the form. */
  z.object({
    ...{ id, type: z.literal('hidden'), title: question.title, name: question.name },
    ...{ field: question.field, default: Words(10_000).optional() },
  }),
  z.object({
    ...{ ...question, type: z.literal('plugin') },
    /** Which question of which plugin. */
    ...{ plugin: PluginName, question: PluginName },
    /** What they are called, for when the plugin is not there any more. */
    ...{ kind: Words(200), pluginName: Words(200) },
    /** What someone chose. Only the plugin knows what this has to be. */
    settings: z
      .record(z.string(), z.json())
      .refine((settings) => JSON.stringify(settings).length <= mostSettings)
      .transform((settings) => storable(settings) as typeof settings),
  }),
  z.object({
    ...{ id, showIf, type: z.literal('heading'), text: Words(1000) },
    level: z.literal([1, 2, 3, 4, 5, 6]),
  }),
  z.object({ id, showIf, type: z.literal('paragraph'), lines: z.array(Line).max(500) }),
  z.object({
    ...{ id, showIf, type: z.literal('image'), picture: z.uuid().toLowerCase().optional() },
    /** What is in the picture, if someone wants to say so. */
    alt: Words(500).optional(),
  }),
] as const;
const Leaf = z.discriminatedUnion('type', leaves);

const Columns = z.object({
  ...{ id, showIf },
  type: z.literal('columns'),
  columns: z
    .array(z.object({ width: z.number(), blocks: z.array(Leaf).max(formLimits.blocks) }))
    .refine((columns) =>
      layouts[columns.length]?.some((widths) =>
        widths.every((width, index) => width === sure(columns[index]).width),
      ),
    ),
});
/** Blocks that belong together, so one condition can show all of them. */
const Section = z.object({
  ...{ id, showIf, type: z.literal('section') },
  blocks: z.array(z.discriminatedUnion('type', [...leaves, Columns])).max(formLimits.blocks),
});
/** What comes after it is another step, up to the next one. Its condition is for that whole step. */
const StepBreak = z.object({ id, showIf, type: z.literal('step') });
const Block = z.discriminatedUnion('type', [...leaves, Columns, Section, StepBreak]);

/** What happens after sending. The other one stays too, for who changes their mind. */
const After = z.object({
  type: z.enum(['message', 'page']),
  text: Words(2000),
  /** The address of the page. */
  link: Words(2000),
});
export type FormAfter = z.infer<typeof After>;

/** What visitors see over the form while it is being sent. Without it, the form only gets darker. */
const Sending = z.object({
  text: Words(200).optional(),
  /** Above the text, and only decoration. */
  picture: z.uuid().toLowerCase().optional(),
});
export type FormSending = z.infer<typeof Sending>;

/** How many actions a form can have. */
export const mostActions = 20;
const TagList = z.array(Words(100)).max(50);
/**
 * What Vocator does after someone sent the form. A draft may be unfinished, so what it is about can
 * still be missing. What each one does is in form-actions.ts.
 */
const Action = z.discriminatedUnion('type', [
  z.object({ id, type: z.literal('tags'), add: TagList, remove: TagList }),
  z.object({
    ...{ id, type: z.literal('segment'), way: z.enum(['in', 'out']) },
    segment: z.uuid().optional(),
  }),
  z.object({
    ...{ id, type: z.literal('colleague'), user: z.uuid().optional() },
    /** Puts the answers in the email too, without those for sensitive contact fields. */
    answers: z.literal(true).optional(),
    /** The language of the email. */
    language: z.enum(['en', 'nl']),
  }),
  z.object({ id, type: z.literal('score'), changes: ScoreChanges }),
  /** An email from the editor to the address that someone filled in. */
  z.object({ id, type: z.literal('person'), email: z.uuid().optional() }),
  z.object({
    ...{ id, type: z.literal('plugin'), plugin: PluginName, action: PluginName },
    /** What they are called, for when the plugin is not there any more. */
    ...{ name: Words(200), pluginName: Words(200) },
    /** What someone filled in, by the key of the field. */
    settings: z.record(z.string().max(100), Words(2000)),
  }),
]);
export type FormAction = z.infer<typeof Action>;

/** The id of the segment, the colleague or the email that an action is about. */
export function aboutOf(action: FormAction) {
  if (action.type === 'segment') {
    return action.segment;
  }
  if (action.type === 'colleague') {
    return action.user;
  }
  if (action.type === 'person') {
    return action.email;
  }
}

/** The texts that only a form with steps shows. */
export const stepTextKeys = ['next', 'back', 'step'] as const;
/** The texts of the buttons and of the messages. A word such as `{most}` is a place for a number. */
export const formTextKeys = [
  ...(['submit', ...stepTextKeys] as const),
  ...(['required', 'email', 'phone', 'number', 'url', 'date'] as const),
  ...(['tooLong', 'tooLow', 'tooHigh', 'wrong', 'failed', 'choose'] as const),
] as const;
export type FormTextKey = (typeof formTextKeys)[number];
export type FormTexts = Record<FormTextKey, string>;

export const FormContent = z
  .object({
    format: z.literal(1),
    blocks: z.array(Block),
    texts: z.record(z.enum(formTextKeys), Words(500)),
    after: After,
    sending: Sending.optional(),
    actions: z
      .array(Action)
      .max(mostActions)
      .refine((actions) => new Set(actions.map(({ id }) => id)).size === actions.length)
      .optional(),
    /** The id of a theme. Without it, a form has the look of Vocator itself. */
    theme: z.uuid().optional(),
    /** Takes over the look of the website, where the script shows it. A frame always has the theme. */
    look: z.literal('website').optional(),
  })
  .refine(({ blocks }) => allBlocks(blocks).length <= formLimits.blocks, {
    path: ['blocks'],
    message: `More than ${formLimits.blocks} blocks`,
  })
  .refine(
    ({ blocks }) =>
      new Set(allBlocks(blocks).map(({ id }) => id)).size === allBlocks(blocks).length,
    { path: ['blocks'], message: 'Two blocks have the same id' },
  );

export type FormContent = z.infer<typeof FormContent>;
export type FormLeaf = z.infer<typeof Leaf>;
export type FormColumns = z.infer<typeof Columns>;
export type FormSection = z.infer<typeof Section>;
export type FormStep = z.infer<typeof StepBreak>;
export type FormBlock = FormLeaf | FormColumns | FormSection | FormStep;
export type FormLine = z.infer<typeof Line>;
export type LayoutType = 'heading' | 'paragraph' | 'image';
export type Question = Exclude<FormLeaf, { type: LayoutType }>;
export type QuestionType = Question['type'];
export type PluginQuestion = Extract<FormLeaf, { type: 'plugin' }>;
export type WithOptions = Extract<FormLeaf, { options: Option[] }>;

/** What a new form starts with, for the language of the person who makes it. */
export const formTexts: Record<'en' | 'nl', FormTexts> = {
  en: {
    ...{ submit: 'Send', next: 'Next', back: 'Back', step: 'Step {step} of {steps}' },
    required: 'Fill in this question.',
    email: 'Fill in an email address, such as name@example.com.',
    phone: 'Fill in a phone number.',
    number: 'Fill in a number.',
    url: 'Fill in a web address, such as https://example.com.',
    date: 'Fill in a date.',
    tooLong: 'Use at most {most} characters.',
    tooLow: 'Fill in {least} or more.',
    tooHigh: 'Fill in {most} or less.',
    wrong: 'Some answers are not right yet:',
    failed: 'Sending did not work. Your answers are still here. Try again.',
    choose: 'Choose',
  },
  nl: {
    ...{ submit: 'Versturen', next: 'Volgende', back: 'Vorige', step: 'Stap {step} van {steps}' },
    required: 'Vul deze vraag in.',
    email: 'Vul een e-mailadres in, zoals naam@voorbeeld.nl.',
    phone: 'Vul een telefoonnummer in.',
    number: 'Vul een getal in.',
    url: 'Vul een webadres in, zoals https://voorbeeld.nl.',
    date: 'Vul een datum in.',
    tooLong: 'Gebruik maximaal {most} tekens.',
    tooLow: 'Vul {least} of meer in.',
    tooHigh: 'Vul {most} of minder in.',
    wrong: 'Sommige antwoorden kloppen nog niet:',
    failed: 'Versturen is niet gelukt. Je antwoorden staan er nog. Probeer het opnieuw.',
    choose: 'Kies',
  },
};

/** What visitors read after sending a new form. */
export const formAfter: Record<'en' | 'nl', FormAfter> = {
  en: { type: 'message', text: 'Thank you. We received your answers.', link: '' },
  nl: { type: 'message', text: 'Bedankt. We hebben je antwoorden ontvangen.', link: '' },
};

/**
 * The language that most texts still have, because a form has no setting for it. Nothing when someone
 * wrote all of them again.
 */
export function languageOf({ texts }: Pick<FormContent, 'texts'>): 'en' | 'nl' | undefined {
  const same = (language: 'en' | 'nl') =>
    formTextKeys.filter((key) => texts[key] === formTexts[language][key]).length;
  const [en, nl] = [same('en'), same('nl')];
  return en === nl ? undefined : nl > en ? 'nl' : 'en';
}

/** What is directly in a group or in columns. */
export const blocksInside = (block: FormBlock): FormBlock[] =>
  block.type === 'columns'
    ? block.columns.flatMap(({ blocks }) => blocks)
    : block.type === 'section'
      ? block.blocks
      : [];

/** Every block from top to bottom, also those in columns and groups. */
export const allBlocks = (blocks: FormBlock[]): FormBlock[] =>
  blocks.flatMap((block) => [block, ...allBlocks(blocksInside(block))]);

export const formLeaves = (blocks: FormBlock[]): FormLeaf[] =>
  allBlocks(blocks).filter(
    (block): block is FormLeaf => !['columns', 'section', 'step'].includes(block.type),
  );

/** The pictures that visitors see, with the place of each one in the form. */
export const picturesIn = ({ blocks, sending }: Pick<FormContent, 'blocks' | 'sending'>) => [
  ...formLeaves(blocks).flatMap((block) =>
    block.type === 'image' && block.picture ? [{ at: block.id, picture: block.picture }] : [],
  ),
  ...(sending?.picture ? [{ at: 'sending-picture', picture: sending.picture }] : []),
];

export const isQuestion = (block: FormBlock): block is Question =>
  !['heading', 'paragraph', 'image', 'columns', 'section', 'step'].includes(block.type);

export const hasSteps = (blocks: FormBlock[]) => blocks.some(({ type }) => type === 'step');

export const questionsIn = (blocks: FormBlock[]) => formLeaves(blocks).filter(isQuestion);

/** The words of someone in a form, to find out in which direction it reads. */
const wordsIn = (blocks: FormBlock[]) =>
  formLeaves(blocks)
    .flatMap((block) => {
      if (block.type === 'heading') {
        return [block.text];
      }
      if (block.type === 'paragraph') {
        return block.lines.flatMap(({ text }) => text.map(({ text }) => text));
      }
      if (block.type === 'image') {
        return [];
      }
      return [block.title, ...(hasOptions(block) ? block.options.map(({ label }) => label) : [])];
    })
    .join('');

const rightToLeft = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;

/** A form reads in the direction of the first letter in it, whatever the language of Vocator is. */
export const directionOf = (blocks: FormBlock[]) =>
  rightToLeft.test(wordsIn(blocks).match(/\p{L}/u)?.[0] ?? '') ? 'rtl' : 'ltr';

/** What visitors know the form as. Its name is only for the people who work with it. */
export function headingOf({ blocks, texts }: Pick<FormContent, 'blocks' | 'texts'>) {
  const heading = formLeaves(blocks).find((block) => block.type === 'heading');
  return heading?.text.trim() || texts.submit;
}

export const hasOptions = (block: FormBlock): block is WithOptions => 'options' in block;

/** A name for a question that no other question has, such as `course_2`. */
export function freeName(title: string, taken: ReadonlySet<string>) {
  const name = suggestName(title);
  if (!taken.has(name)) {
    return name;
  }
  for (let number = 2; ; number++) {
    const end = `_${number}`;
    const next = name.slice(0, 60 - end.length) + end;
    if (!taken.has(next)) {
      return next;
    }
  }
}

/** A contact field as a form sees it. The title of a field of Vocator itself is up to the screen. */
export interface FormField extends Omit<FieldRules, 'options'> {
  name: string;
  title: string | null;
  options: Option[];
  sensitive: boolean;
}

export const standardFields: FormField[] = (
  [
    // As in an import. The name of a custom field has no capitals, so none can be the same.
    ['vocatorId', 'text'],
    ['email', 'email'],
    ['external_id', 'text'],
    ['first_name', 'text'],
    ['last_name', 'text'],
    ['phone', 'phone'],
  ] as const
).map(([name, type]) => ({ name, type, title: null, options: [], sensitive: false }));

/** What holds the answer of each kind of question. A plugin says it with the `base` of its question. */
const answers: Record<Exclude<QuestionType, 'plugin'>, FieldType> = {
  ...{ text: 'text', 'long-text': 'long-text', email: 'email', phone: 'phone', number: 'number' },
  ...{ url: 'url', date: 'date', country: 'text', dropdown: 'choice', radio: 'choice' },
  ...{ checkboxes: 'choices', checkbox: 'yes-no', consent: 'yes-no', rating: 'number' },
  ...{ slider: 'number', hidden: 'text' },
};

/** What the answer of a question is. Of a question of a plugin, only the plugin knows. */
export const answerType = (block: Question): FieldType | undefined =>
  block.type === 'plugin' ? undefined : answers[block.type];

const texts: FieldType[] = ['text', 'long-text'];
/** The types of contact fields that can hold each type of answer. */
const holders: Record<FieldType, FieldType[]> = {
  ...{ text: texts, 'long-text': texts, email: ['email', ...texts], phone: ['phone', ...texts] },
  ...{ url: ['url', ...texts], number: ['number', ...texts], date: ['date', ...texts] },
  ...{ 'date-time': ['date-time', ...texts], 'yes-no': ['yes-no'], choice: ['choice', ...texts] },
  choices: ['choices'],
};

/**
 * The types of contact fields that a question can fill. `base` is what the plugin of its question says,
 * and without it the plugin is gone.
 */
export function fillable(block: Question, base?: FieldType): FieldType[] {
  if (block.type === 'plugin') {
    return base ? holders[base] : [];
  }
  if (block.type === 'country') {
    return ['choice', ...texts];
  }
  // It is always a text, and that can be in every field that reads one.
  if (block.type === 'hidden') {
    return [...texts, 'number', 'date', 'date-time', 'choice', 'email', 'phone', 'url'];
  }
  return holders[answers[block.type]];
}

/**
 * The options that the contact field does not know. Their answers only stay with the entry. A field
 * without options takes everything.
 */
export const unknownOptions = (block: WithOptions, field: FormField) =>
  field.type === 'choice' || field.type === 'choices'
    ? block.options.filter(({ value }) => !findOption(field.options, value))
    : [];

/** What someone starts with: a question for the name and one for the email address. */
export function newForm(language: 'en' | 'nl'): FormContent {
  const nl = language === 'nl';
  const own = () => ({ id: crypto.randomUUID() });
  return {
    format: 1,
    blocks: [
      {
        ...{ ...own(), type: 'text', title: nl ? 'Voornaam' : 'First name' },
        ...{ name: 'first_name', field: 'first_name' },
      },
      {
        ...{ ...own(), type: 'email', title: nl ? 'E-mailadres' : 'Email address' },
        ...{ name: 'email', field: 'email', required: true },
      },
    ],
    texts: { ...formTexts[language] },
    after: { ...formAfter[language] },
  };
}
