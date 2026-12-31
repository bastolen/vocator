import { z } from 'zod';

import { allSteps, fitTogether } from './campaign-paths.ts';
import { PlainParts, storable, Words } from './email-content.ts';
import { Rules } from './rules.ts';
import { ScoreChanges } from './score-changes.ts';
import { eventKinds } from './tracking-place.ts';

/**
 * What a campaign is made of: how it starts, and the steps after that. It is stored as JSON with the
 * number of this format. What a kind of step does is in campaign-steps.ts, for the steps of Vocator in
 * the same way as for those of plugins. For a change that old campaigns do not fit in, raise `format`.
 */

const mostSettings = 50_000;
export const campaignLimits = { steps: 200, amount: 1000, paths: 10 };
/** How many splits can come after each other on one path. */
export const deepest = 20;

export const units = ['minutes', 'hours', 'days', 'weeks', 'months'] as const;
export type Unit = (typeof units)[number];
/** From one day on, it can also be at a time of the day. */
export const isLong = (unit: Unit) => unit !== 'minutes' && unit !== 'hours';

/** Empty while someone did not fill it in yet. */
const Time = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/);
const Day = z.union([z.literal(''), z.iso.date()]);
const Amount = z.int().min(0).max(campaignLimits.amount);

/** Days and hours are those of the contact, when their time zone is known. */
const OwnZone = { ownZone: z.literal(true).optional() };

/** Only at these moments. At another moment, it waits for the next one. */
const Only = z.object({
  /** From 1 for Monday to 7 for Sunday. */
  days: z
    .array(z.int().min(1).max(7))
    .max(7)
    .transform((days) => [...new Set(days)].sort()),
  /** Without both, it is the whole day. */
  from: Time,
  to: Time,
});
export type Only = z.infer<typeof Only>;

/** When a step happens, counted from the one before it. Without this, it is right away. */
const When = z.discriminatedUnion('type', [
  z.object({ type: z.literal('now'), only: Only.optional(), ...OwnZone }),
  z.object({
    ...{ type: z.literal('after'), amount: Amount, unit: z.enum(units) },
    ...{ time: Time.optional(), only: Only.optional(), ...OwnZone },
  }),
  /** In the time zone of Vocator, unless it says that of the contact. */
  z.object({ type: z.literal('at'), date: Day, time: Time, only: Only.optional(), ...OwnZone }),
]);
export type When = z.infer<typeof When>;

export const EmailSettings = z.object({ email: z.uuid().toLowerCase().optional() });
export type EmailSettings = z.infer<typeof EmailSettings>;

/** What someone waits for. The time is in the time zone of Vocator, unless it says that of the contact. */
export const WaitSettings = z.discriminatedUnion('for', [
  z.object({
    ...{ for: z.literal('period'), amount: Amount, unit: z.enum(units) },
    ...{ time: Time.optional(), only: Only.optional(), ...OwnZone },
  }),
  z.object({ for: z.literal('date'), date: Day, time: Time, only: Only.optional(), ...OwnZone }),
  z.object({
    for: z.literal('field'),
    /** A date in the context or of the contact, such as `entry:start` or `contact:birthdate`. */
    field: Words(200),
    ...{ days: Amount, side: z.enum(['before', 'after']), time: Time },
    /** The first time that the day and the month come, for a birthday. */
    yearly: z.literal(true).optional(),
    only: Only.optional(),
    ...OwnZone,
  }),
]);
export type WaitSettings = z.infer<typeof WaitSettings>;

const Id = z.string().regex(/^[\w-]{1,40}$/);
const PathName = Words(100).optional();
const areUnique = (paths: { id: string }[]) =>
  new Set(paths.map(({ id }) => id)).size === paths.length;

/** The path of a split for everyone who fits none of the others. */
export const elsePath = 'else';

/** Someone takes the first path with rules that fit. The last path is for everyone else. */
export const SplitSettings = z.object({
  paths: z
    .array(z.object({ id: Id.refine((id) => id !== elsePath), name: PathName, rules: Rules }))
    .min(1)
    .max(campaignLimits.paths - 1)
    .refine(areUnique),
  /** What someone calls the path for everyone else. */
  elseName: PathName,
});
export type SplitSettings = z.infer<typeof SplitSettings>;

/** Divides people by chance. */
export const RandomSettings = z.object({
  paths: z
    .array(z.object({ id: Id, name: PathName, percent: z.int().min(0).max(100) }))
    .min(2)
    .max(campaignLimits.paths)
    .refine(areUnique),
});
export type RandomSettings = z.infer<typeof RandomSettings>;

/** What someone can do with an email. `link` is for one link in it, and `bounced` is that it did not arrive. */
const Did = {
  did: z.enum(['clicked', 'link', 'opened', 'bounced']),
  /** The address as in the email, with the merge tags still in it. */
  link: Words(5000).optional(),
};
export interface Did {
  did: 'clicked' | 'link' | 'opened' | 'bounced';
  link?: string;
}
/** The step that sent the email, earlier in the same run. */
const Sent = { step: Id.optional() };

/** Someone takes the first path that fits what they did with an email. */
export const ResponseSettings = z.object({
  ...Sent,
  paths: z
    .array(z.object({ id: Id.refine((id) => id !== elsePath), name: PathName, ...Did }))
    .min(1)
    .max(campaignLimits.paths - 1)
    .refine(areUnique),
  elseName: PathName,
});
export type ResponseSettings = z.infer<typeof ResponseSettings>;

/** The answer to `value` has to be the same as `as`, such as `entry:course` or `contact:city`. */
const Same = z.object({
  value: Words(200),
  as: z
    .string()
    .max(200)
    .regex(/^(entry|start|event|contact):/),
});
export type Same = z.infer<typeof Same>;
const same = { same: z.array(Same).max(5).optional() };

/** The path for when it happened in time. The other one is `elsePath`. */
export const happenedPath = 'happened';

/** What someone waits for, and how long at most. */
const Limit = { amount: Amount, unit: z.enum(units) };
export const UntilSettings = z.discriminatedUnion('for', [
  z.object({ for: z.literal('email'), ...Sent, ...Did, ...Limit }),
  z.object({ for: z.literal('form'), form: z.uuid().toLowerCase().optional(), ...same, ...Limit }),
  z.object({ for: z.literal('segment'), segment: z.uuid().toLowerCase().optional(), ...Limit }),
  /** Until someone visits a page, such as `/pricing` on every website or `example.com/pricing` on one. */
  z.object({
    ...{ for: z.literal('page'), is: z.enum(['is', 'starts', 'contains']), page: Words(500) },
    ...Limit,
  }),
  /** Until someone does something on a website. With `any`, the text does not matter. */
  z.object({
    ...{ for: z.literal('event'), event: z.enum(eventKinds) },
    ...{ is: z.enum(['any', 'is', 'starts', 'contains']), text: Words(500) },
    ...Limit,
  }),
  /** Until the contact fits these rules. */
  z.object({ for: z.literal('contact'), rules: Rules, ...Limit }),
  /** Something in a plugin that can also start a campaign, such as `shop:ordered`. */
  z.object({
    ...{
      for: z.literal('plugin'),
      start: z
        .string()
        .max(200)
        .regex(/^([\w.-]+:[\w-]+)?$/),
    },
    ...{ pluginName: Words(200).optional(), ...same, ...Limit },
  }),
]);
export type UntilSettings = z.infer<typeof UntilSettings>;

/** One field of the contact that a step changes. Empty while someone did not choose it yet. */
const field = { field: Words(60) };
const FieldChange = z.discriminatedUnion('how', [
  z.object({
    ...{ ...field, how: z.literal('set') },
    value: z
      .union([Words(10_000), z.number(), z.boolean(), z.array(Words(200)).max(500)])
      .nullable(),
  }),
  /** For a text, with merge tags. */
  z.object({ ...field, how: z.literal('text'), text: PlainParts }),
  z.object({ ...field, how: z.literal('empty') }),
  /** From something that came with the start, or from another field, such as `entry:course`. */
  z.object({ ...field, how: z.literal('copy'), from: Words(200) }),
  z.object({ ...field, how: z.literal('add'), amount: z.number().min(-1e9).max(1e9) }),
  /** The day or the moment that it happens, with some days more or less. */
  z.object({ ...field, how: z.literal('now'), days: z.int().min(-1000).max(1000) }),
]);
export type FieldChange = z.infer<typeof FieldChange>;
export const FieldsSettings = z.object({ changes: z.array(FieldChange).max(20) });
export type FieldsSettings = z.infer<typeof FieldsSettings>;

const Tags = z.array(Words(60)).max(50);
export const TagsSettings = z.object({ add: Tags, remove: Tags });
export type TagsSettings = z.infer<typeof TagsSettings>;

/** Always the same colleague, a few of them in turn, or nobody. */
export const OwnerSettings = z.object({
  way: z.enum(['one', 'turn', 'none']),
  users: z
    .array(z.uuid().toLowerCase())
    .max(50)
    .transform((users) => [...new Set(users)]),
});
export type OwnerSettings = z.infer<typeof OwnerSettings>;

export const SegmentSettings = z.object({
  way: z.enum(['in', 'out']),
  segment: z.uuid().toLowerCase().optional(),
});
export type SegmentSettings = z.infer<typeof SegmentSettings>;

export const SubscriptionSettings = z.object({
  way: z.enum(['unsubscribed', 'subscribed']),
  reason: Words(500).optional(),
});
export type SubscriptionSettings = z.infer<typeof SubscriptionSettings>;

export const ScoreSettings = z.object({ changes: ScoreChanges });
export type ScoreSettings = z.infer<typeof ScoreSettings>;

export const NoteSettings = z.object({ text: PlainParts });
export type NoteSettings = z.infer<typeof NoteSettings>;

/** Who gets an email about a contact: a user, the owner of the contact, or another address. */
export const ColleagueSettings = z.object({
  to: z.enum(['user', 'owner', 'address']),
  user: z.uuid().toLowerCase().optional(),
  address: Words(254).optional(),
  text: PlainParts,
  /** The language of the words around the text. */
  language: z.enum(['en', 'nl']),
});
export type ColleagueSettings = z.infer<typeof ColleagueSettings>;

export const systemMethods = ['POST', 'PUT', 'PATCH', 'DELETE', 'GET'] as const;
/** A request to another system, with merge tags in everything. */
export const SystemSettings = z.object({
  method: z.enum(systemMethods),
  address: PlainParts,
  headers: z
    .array(
      z.object({
        name: Words(100),
        value: PlainParts,
        /** The id of a value that nobody can read again, see campaign-secrets.ts. It replaces `value`. */
        secret: z.uuid().toLowerCase().optional(),
      }),
    )
    .max(20),
  /** In JSON, Vocator writes each value in the right way. */
  format: z.enum(['json', 'text']),
  content: PlainParts,
});
export type SystemSettings = z.infer<typeof SystemSettings>;

/** Without a campaign, it is about the one that has this step. */
export const OtherSettings = z.object({
  other: z.literal(true).optional(),
  campaign: z.uuid().toLowerCase().optional(),
});
export type OtherSettings = z.infer<typeof OtherSettings>;

/** Deleting a contact needs nothing. */
export const DeleteSettings = z.strictObject({});

/** The ids of the paths of a step of Vocator. */
export const pathsOf = {
  split: ({ paths }: SplitSettings) => [...paths.map(({ id }) => id), elsePath],
  random: ({ paths }: RandomSettings) => paths.map(({ id }) => id),
  response: ({ paths }: ResponseSettings) => [...paths.map(({ id }) => id), elsePath],
  until: () => [happenedPath, elsePath],
};

/** One of Vocator, or one of a plugin, such as `hello:greet`. */
const StepType = z.union([
  z.enum([
    ...(['email', 'wait', 'until', 'split', 'random', 'response', 'leave'] as const),
    ...(['fields', 'tags', 'owner', 'segment', 'score', 'subscription', 'note'] as const),
    ...(['delete', 'colleague', 'system', 'start'] as const),
  ]),
  z.string().regex(/^[a-z][a-z0-9-]{0,99}:[a-z][\w-]{0,99}$/i),
]);
const ownSettings: Record<string, z.ZodType> = {
  ...{ email: EmailSettings, wait: WaitSettings, leave: OtherSettings },
  ...{ split: SplitSettings, random: RandomSettings },
  ...{ response: ResponseSettings, until: UntilSettings },
  ...{ fields: FieldsSettings, tags: TagsSettings, owner: OwnerSettings },
  ...{ segment: SegmentSettings, subscription: SubscriptionSettings, note: NoteSettings },
  ...{ score: ScoreSettings, delete: DeleteSettings },
  ...{ colleague: ColleagueSettings, system: SystemSettings, start: OtherSettings },
};

const OneStep = z.object({
  id: Id,
  type: StepType,
  /** What someone calls it. Without a name, it is called after what it does. */
  name: Words(200).optional(),
  when: When.optional(),
  /** Only the code of the step knows what this has to be. */
  settings: z
    .record(z.string(), z.json())
    .refine((settings) => JSON.stringify(settings).length <= mostSettings)
    .transform((settings) => storable(settings) as typeof settings),
  /** What a step of a plugin is called, for when the plugin is not there any more. */
  ...{ kind: Words(200).optional(), pluginName: Words(200).optional() },
});

/** One of the ways to go on after a step. */
export interface CampaignPath {
  /** The settings of the step say which paths there are. */
  id: string;
  steps: CampaignStep[];
  /** The id of a step on another path, where this one goes on after its last step. */
  to?: string;
}
export interface CampaignStep extends z.infer<typeof OneStep> {
  /** Only for a step that splits. No other step comes after it in the same list. */
  paths?: CampaignPath[];
}

/** A plugin says itself what is wrong with its settings, see campaign-steps.ts. */
function hasOwnSettings({ type, settings, paths }: CampaignStep) {
  const parsed = ownSettings[type]?.safeParse(settings);
  if (!parsed) {
    return true;
  }
  if (!parsed.success) {
    return false;
  }
  const wanted = Object.hasOwn(pathsOf, type)
    ? pathsOf[type as keyof typeof pathsOf](parsed.data as never)
    : undefined;
  return wanted?.join() === paths?.map(({ id }) => id).join();
}

/** The others have a time of their own, or need none. */
export const hasTime = (type: string) => !['wait', 'until', 'leave'].includes(type);

/** One schema for each level, so steps that go too deep do not fit in it. */
function stepAt(level: number): z.ZodType<CampaignStep> {
  const paths =
    level < deepest
      ? z
          .array(
            z.object({
              id: Id,
              steps: z.array(stepAt(level + 1)).max(campaignLimits.steps),
              to: Id.optional(),
            }),
          )
          .min(1)
          .max(campaignLimits.paths)
          .refine(areUnique)
          .optional()
      : z.undefined();
  return OneStep.extend({ paths })
    .refine(hasOwnSettings, {
      path: ['settings'],
      message: 'These are not the settings of this step',
    })
    .refine(({ type, when }) => hasTime(type) || !when, {
      path: ['when'],
      message: 'This step has no time of its own',
    });
}
export const CampaignStepSchema = stepAt(0);

/** The kind of start never changes, because the steps can use what comes with it. */
const again = {
  /** Each contact goes through it once, counted over all versions. */
  once: z.literal(true).optional(),
  /** While a contact is in it, a new start does nothing. */
  single: z.literal(true).optional(),
};
export const eventTypes = ['text', 'number', 'date', 'date-time', 'yes-no'] as const;
export type EventType = (typeof eventTypes)[number];

const Start = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('form'),
    /** Someone who sends this form starts the campaign. */
    form: z.uuid().toLowerCase().optional(),
    ...again,
  }),
  z.object({
    type: z.literal('segment'),
    /** Someone who joins this segment starts the campaign, by its rules or by hand. */
    segment: z.uuid().toLowerCase().optional(),
    /** Whoever is in the segment already when the campaign goes live does not start. */
    skipPresent: z.literal(true).optional(),
    /** Leaving the segment also ends the run. */
    endOnLeave: z.literal(true).optional(),
    ...again,
  }),
  z.object({
    type: z.literal('plugin'),
    /** What the plugin calls it, such as `shop:ordered`. */
    start: z
      .string()
      .max(200)
      .regex(/^[\w.-]+:[\w-]+$/),
    /** To say which one is missing. */
    pluginName: Words(200).optional(),
    ...again,
  }),
  z.object({
    /** Another system starts it for a contact, through the API. */
    type: z.literal('event'),
    /** Names that someone typed, or that have another type than Vocator thought. */
    types: z
      .array(z.object({ name: z.string().regex(/^[\w.-]{1,150}$/), type: z.enum(eventTypes) }))
      .max(300)
      .refine((all) => new Set(all.map(({ name }) => name)).size === all.length)
      .optional(),
    ...again,
  }),
]);
export type CampaignStart = z.infer<typeof Start>;
export const CampaignStartSchema = Start;

/** The form that it starts with, if it is a form and someone chose one. */
export const formOf = (start: CampaignStart) => (start.type === 'form' ? start.form : undefined);
export const segmentOf = (start: CampaignStart) =>
  start.type === 'segment' ? start.segment : undefined;

/** What never changes about a start: its type, and for a plugin also which of its starts. */
export const kindOfStart = (start: CampaignStart) =>
  start.type === 'plugin' ? start.start : start.type;

/** The steps that work without a contact, for the route of suspected spam. */
export const spamSteps = ['wait', 'split', 'colleague', 'system'] as const;
export const worksForSpam = ({ type }: Pick<CampaignStep, 'type'>) =>
  (spamSteps as readonly string[]).includes(type);

const Steps = z
  .array(CampaignStepSchema)
  .max(campaignLimits.steps)
  .refine(fitTogether, { message: 'The steps do not fit together' });

const Content = z.object({
  format: z.literal(1),
  start: Start,
  /** Who comes at the end of a path stays there, and does not leave by themselves. */
  stay: z.literal(true).optional(),
  /** Who fits these rules leaves early, wherever they are. */
  exits: Rules.optional(),
  steps: Steps,
  /** The route of suspected spam, for a campaign that starts with a form. Without it, spam starts nothing. */
  spam: Steps.refine((steps) => allSteps(steps).every(worksForSpam), {
    message: 'This step does not work without a contact',
  }).optional(),
});
/** Every step of a campaign, also those on the route of suspected spam. */
export const stepsOf = ({ steps, spam = [] }: Pick<z.infer<typeof Content>, 'steps' | 'spam'>) => [
  ...allSteps(steps),
  ...allSteps(spam),
];
export const CampaignContent = Content.refine(
  (content) => stepsOf(content).length <= campaignLimits.steps,
  { message: `A campaign has at most ${campaignLimits.steps} steps` },
)
  .refine(
    (content) => new Set(stepsOf(content).map(({ id }) => id)).size === stepsOf(content).length,
    {
      message: 'The steps do not fit together',
    },
  )
  .refine(({ start, spam }) => !spam || start.type === 'form', {
    message: 'Only a campaign that starts with a form has a route for spam',
  });
export type CampaignContent = z.infer<typeof CampaignContent>;

/** What a step can use: the answers of the form, and the fields of the contact. */
export interface CampaignField {
  /** As in a merge tag, such as `entry:course`. */
  id: string;
  title: string;
  /** What it holds. Nothing for an answer that only a plugin knows. */
  type?: string;
}

export const isDate = ({ type }: CampaignField) => type === 'date' || type === 'date-time';

export interface CampaignProblem {
  /** The id of the step, or `start`. `steps` is for a campaign without any. */
  at: string;
  problem:
    | 'no-form'
    | 'form-gone'
    | 'form-draft'
    | 'no-segment'
    | 'segment-gone'
    /** The plugin of the start is not there. */
    | 'start-gone'
    /** Something in the rules for who leaves early is gone. */
    | 'exits'
    /** The text of the step links to a file that is gone. */
    | 'file-gone'
    | 'no-steps'
    /** Everyone leaves the campaign at the step before it. */
    | 'after-leave'
    /** The plugin of the step is not there. */
    | 'plugin'
    /** The plugin does not understand its own settings. */
    | 'broken'
    | 'no-amount'
    | 'no-date'
    | 'date-past'
    | 'no-days'
    | 'hours'
    /** What the step itself says. */
    | 'own';
  detail?: string;
  /** The same in other languages. */
  details?: Record<string, string>;
}
