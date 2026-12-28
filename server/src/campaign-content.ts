import { z } from 'zod'
import { storable, Words } from './email-content.ts'

/**
 * What a campaign is made of: how it starts, and the steps after that. It is stored as JSON with the
 * number of this format. What a kind of step does is in campaign-steps.ts, for the steps of Vocator in
 * the same way as for those of plugins. For a change that old campaigns do not fit in, raise `format`.
 */

const mostSettings = 50_000
export const campaignLimits = { steps: 200, amount: 1000 }

export const units = ['minutes', 'hours', 'days', 'weeks', 'months'] as const
export type Unit = (typeof units)[number]
/** From one day on, it can also be at a time of the day. */
export const isLong = (unit: Unit) => unit !== 'minutes' && unit !== 'hours'

/** Empty while someone did not fill it in yet. */
const Time = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/)
const Day = z.union([z.literal(''), z.iso.date()])
const Amount = z.int().min(0).max(campaignLimits.amount)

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
})
export type Only = z.infer<typeof Only>

/** When a step happens, counted from the one before it. Without this, it is right away. */
const When = z.discriminatedUnion('type', [
  z.object({ type: z.literal('now'), only: Only.optional() }),
  z.object({
    ...{ type: z.literal('after'), amount: Amount, unit: z.enum(units) },
    ...{ time: Time.optional(), only: Only.optional() },
  }),
  /** In the time zone of Vocator. */
  z.object({ type: z.literal('at'), date: Day, time: Time, only: Only.optional() }),
])
export type When = z.infer<typeof When>

export const EmailSettings = z.object({ email: z.uuid().toLowerCase().optional() })
export type EmailSettings = z.infer<typeof EmailSettings>

/** What someone waits for. The time is in the time zone of Vocator. */
export const WaitSettings = z.discriminatedUnion('for', [
  z.object({
    ...{ for: z.literal('period'), amount: Amount, unit: z.enum(units) },
    ...{ time: Time.optional(), only: Only.optional() },
  }),
  z.object({ for: z.literal('date'), date: Day, time: Time, only: Only.optional() }),
  z.object({
    for: z.literal('field'),
    /** A date in the context or of the contact, such as `entry:start` or `contact:birthdate`. */
    field: Words(200),
    ...{ days: Amount, side: z.enum(['before', 'after']), time: Time },
    /** The first time that the day and the month come, for a birthday. */
    yearly: z.literal(true).optional(),
    only: Only.optional(),
  }),
])
export type WaitSettings = z.infer<typeof WaitSettings>

/** One of Vocator, or one of a plugin, such as `hello:greet`. */
const StepType = z.union([
  z.enum(['email', 'wait']),
  z.string().regex(/^[a-z][a-z0-9-]{0,99}:[a-z][\w-]{0,99}$/i),
])
const ownSettings: Record<string, z.ZodType> = { email: EmailSettings, wait: WaitSettings }

const Step = z
  .object({
    id: z.string().regex(/^[\w-]{1,40}$/),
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
  })
  // A plugin says itself what is wrong with its settings, see campaign-steps.ts.
  .refine(({ type, settings }) => ownSettings[type]?.safeParse(settings).success ?? true, {
    path: ['settings'],
    message: 'These are not the settings of this step',
  })
  .refine(({ type, when }) => type !== 'wait' || !when, {
    path: ['when'],
    message: 'A step that waits has no time of its own',
  })
export type CampaignStep = z.infer<typeof Step>
export const CampaignStepSchema = Step

/** The kind of start never changes, because the steps can use what comes with it. */
const Start = z.object({
  type: z.literal('form'),
  /** Someone who sends this form starts the campaign. */
  form: z.uuid().toLowerCase().optional(),
})
export type CampaignStart = z.infer<typeof Start>
export const CampaignStartSchema = Start

export const CampaignContent = z.object({
  format: z.literal(1),
  start: Start,
  steps: z
    .array(Step)
    .max(campaignLimits.steps)
    .refine((steps) => new Set(steps.map(({ id }) => id)).size === steps.length, {
      message: 'Two steps have the same id',
    }),
})
export type CampaignContent = z.infer<typeof CampaignContent>

/** What a step can use: the answers of the form, and the fields of the contact. */
export interface CampaignField {
  /** As in a merge tag, such as `entry:course`. */
  id: string
  title: string
  /** What it holds. Nothing for an answer that only a plugin knows. */
  type?: string
}

export const isDate = ({ type }: CampaignField) => type === 'date' || type === 'date-time'

export interface CampaignProblem {
  /** The id of the step, or `start`. `steps` is for a campaign without any. */
  at: string
  problem:
    | 'no-form'
    | 'form-gone'
    | 'form-draft'
    | 'no-steps'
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
    | 'own'
  detail?: string
  /** The same in other languages. */
  details?: Record<string, string>
}
