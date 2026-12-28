import type {
  CampaignStep as StepWork,
  CampaignStepProblem,
  CampaignStepTools,
  CampaignUse,
} from '@vocator/plugin-kit/server'
import {
  EmailSettings,
  isDate,
  WaitSettings,
  type CampaignContent,
  type CampaignProblem,
  type CampaignStep,
  type Only,
} from './campaign-content.ts'
import { reasonOf } from './plugin-blocks.ts'
import { dayIn } from './time-zone.ts'

/** The steps that a campaign can have. Those of Vocator are added in the same way as those of plugins. */
export interface CampaignSteps {
  /** The type is `email`, or `hello:greet` for a step of a plugin. */
  add(type: string, step: StepWork<any>): void
  /** Everything that is missing or wrong in the steps, from the first to the last. */
  findProblems(
    steps: CampaignStep[],
    tools: CampaignStepTools & { timeZone: string },
  ): Promise<CampaignProblem[]>
  /** The emails and the fields that the steps need. */
  usesOf(steps: CampaignStep[]): CampaignUse[]
}

export function createCampaignSteps(): CampaignSteps {
  const known = new Map<string, StepWork<any>>([
    ['email', email],
    ['wait', wait],
  ])

  async function ownProblems(
    { id: at, type, settings, pluginName }: CampaignStep,
    tools: CampaignStepTools,
  ): Promise<CampaignProblem[]> {
    const work = known.get(type)
    if (!work) return [{ at, problem: 'plugin', detail: pluginName || type.split(':')[0]! }]
    try {
      const problems = (await work.findProblems?.(work.settings.parse(settings), tools)) ?? []
      return problems.map(({ text, texts }) => ({
        ...{ at, problem: 'own' as const, detail: text },
        ...(texts && { details: texts }),
      }))
    } catch (error) {
      return [{ at, problem: 'broken', detail: reasonOf(error) }]
    }
  }

  return {
    add: (type, step) => void known.set(type, step),
    async findProblems(steps, { timeZone, ...tools }) {
      const today = dayIn(timeZone, new Date())
      const problems: CampaignProblem[] = []
      for (const step of steps) {
        const time = timeProblem(step, today)
        if (time) problems.push({ at: step.id, problem: time })
        problems.push(...(await ownProblems(step, tools)))
      }
      return problems
    },
    usesOf: (steps) =>
      steps.flatMap(({ type, settings }) => {
        const work = known.get(type)
        try {
          return work?.uses?.(work.settings.parse(settings)) ?? []
        } catch {
          // Someone sees that in the campaign itself.
          return []
        }
      }),
  }
}

/** What is wrong with the moment of a step, or with how long it waits. */
function timeProblem(
  { type, when, settings }: CampaignStep,
  today: string,
): CampaignProblem['problem'] | undefined {
  const time = type === 'wait' ? (settings as WaitSettings) : when
  if (!time) return
  if ('amount' in time && !time.amount) return 'no-amount'
  if ('date' in time) {
    if (!time.date || !time.time) return 'no-date'
    if (time.date < today) return 'date-past'
  }
  return onlyProblem(time.only)
}

function onlyProblem(only?: Only) {
  if (!only) return
  if (!only.days.length) return 'no-days'
  if (Boolean(only.from) !== Boolean(only.to) || (only.from && only.from >= only.to)) return 'hours'
}

const say = (text: string, nl: string): CampaignStepProblem => ({ text, texts: { nl } })

/** Sends an email that is published. */
const email: StepWork<EmailSettings> = {
  settings: EmailSettings,
  async findProblems({ email: id }, { db }) {
    if (!id) return [say('Choose an email.', 'Kies een e-mail.')]
    const found = await db
      .selectFrom('emails')
      .select(['name', 'publishedRevision'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!found) {
      return [
        say(
          'This email was deleted. Choose another one.',
          'Deze e-mail is verwijderd. Kies een andere.',
        ),
      ]
    }
    if (found.publishedRevision) return []
    const name = `\u2068${found.name}\u2069`
    return [say(`Publish the email ${name}.`, `Publiceer de e-mail ${name}.`)]
  },
  uses: ({ email }) => (email ? [{ type: 'email', id: email }] : []),
}

/** Waits for a while, or for a date. */
const wait: StepWork<WaitSettings> = {
  settings: WaitSettings,
  findProblems(settings, { fields }) {
    if (settings.for !== 'field') return []
    if (!settings.field)
      return [say('Choose a date to wait for.', 'Kies een datum om op te wachten.')]
    const field = fields.find(({ id }) => id === settings.field)
    if (!field || !isDate(field)) {
      return [
        say(
          `The date ${settings.field} is not there any more. Choose another one.`,
          `De datum ${settings.field} is er niet meer. Kies een andere.`,
        ),
      ]
    }
    if (settings.time) return []
    return [say('Choose a time of the day.', 'Kies een tijdstip.')]
  },
  uses: (settings) =>
    settings.for === 'field' && settings.field ? [{ type: 'field', id: settings.field }] : [],
}

/** Everything that a campaign needs, so nobody deletes it without knowing. */
export const usesOf = (
  steps: CampaignSteps,
  { start, steps: all }: CampaignContent,
): CampaignUse[] => [
  ...(start.form ? [{ type: 'form' as const, id: start.form }] : []),
  ...steps.usesOf(all),
]
