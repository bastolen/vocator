import { randomInt } from 'node:crypto'
import type { Database } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import type {
  EmailSettings,
  RandomSettings,
  SplitSettings,
} from './campaign-content.ts'
import { elsePath } from './campaign-content.ts'
import { createContactSteps, type ChangeTools } from './campaign-changes.ts'
import { kindOfGiven } from './campaign-plugin-starts.ts'
import { CannotGoOn, type Context, type RunTools, type StepResult } from './campaign-runs.ts'
import {
  campaignSubjects,
  readSubjects,
  toCondition,
  UnknownRule,
  type PluginRules,
} from './rule-query.ts'
import type { RuleGroup, Subject } from './rules.ts'
import type { Sending, SendProblem } from './sending.ts'

interface Options extends ChangeTools {
  sending: Sending
}

/** What a step does when it is the turn of someone. */
export type StepRun = (settings: any, run: RunTools) => Promise<StepResult | void>

/** These say something about this one person, so the campaign goes on without the email. */
const ofPerson: SendProblem[] = ['no-address', 'recipient']

/** Looks again this long after the next try of the email. */
const afterTry = 30_000

/** What the steps of Vocator do. How they are made is in campaign-steps.ts. */
export function createStepRuns({ sending, ...tools }: Options): Record<string, StepRun> {
  const { rules, timeZone } = tools
  const changes = Object.entries(createContactSteps(tools)).map(([type, work]) => [
    type,
    (async (settings, run) => ({
      change: async (db, contactId) => void (await work(settings, { ...run, db, contactId })),
    })) satisfies StepRun,
  ])
  return {
    ...Object.fromEntries(changes),
    async email({ email }: EmailSettings, { db, run, key, campaign, contactId }) {
      if (!email) throw new CannotGoOn('No email was chosen.')
      const { id, status, problem } = await sending.send({
        ...{ contactId, emailId: email, once: `campaign:${key}` },
        source: { type: 'campaign', ...campaign, run },
      })
      if (status === 'waiting' || status === 'sending') {
        const { tryAt } = await db
          .selectFrom('sentEmails')
          .select('tryAt')
          .where('id', '=', id)
          .executeTakeFirstOrThrow()
        return { later: new Date(Math.max(tryAt.getTime(), Date.now()) + afterTry) }
      }
      if (status === 'failed' && !(problem && ofPerson.includes(problem))) {
        throw new CannotGoOn(problem ?? 'failed')
      }
      return { details: { sent: id, status, ...(problem && { problem }) } }
    },

    split: async (settings: SplitSettings, { db, contactId, context, run }) => ({
      path: await takePath(db, contactId, settings, {
        ...{ rules, zone: await timeZone(), context, run, now: new Date() },
      }),
    }),

    async random({ paths }: RandomSettings) {
      let left = randomInt(paths.reduce((sum, { percent }) => sum + percent, 0))
      return { path: paths.find(({ percent }) => (left -= percent) < 0)!.id }
    },

    leave: async () => ({ leave: true }),
  }
}

interface Around {
  rules: PluginRules
  zone: string
  context: Context
  /** Nothing in a test. */
  run?: string
  now: Date
}

/** The path of a split that this contact takes. */
export async function takePath(
  db: Kysely<Database>,
  contactId: string,
  { paths }: SplitSettings,
  around: Around,
) {
  const subjects = [
    ...(await readSubjects(db, around.rules)),
    ...(await campaignSubjects(db)),
    ...startSubjectsOf(around.context),
  ]
  for (const { id, rules } of paths) {
    if (await fits(db, contactId, rules, subjects, around)) return id
  }
  return elsePath
}

/** What came with this run. The form can have other questions by now. */
const startSubjectsOf = ({ entry, given }: Context): Subject[] =>
  [
    ...Object.entries(entry?.types ?? {}).map(([name, { kind }]) => [`entry:${name}`, kind] as const),
    ...Object.entries(given?.types ?? {}).map(
      ([name, type]) => [`start:${name}`, kindOfGiven(type)] as const,
    ),
  ].flatMap(([on, kind]) =>
    kind
      ? {
          on,
          kind,
          title: '',
          titles: {},
          options: [],
          sensitive: false,
          comparable: true,
        }
      : [],
  )

async function fits(
  db: Kysely<Database>,
  contactId: string,
  group: RuleGroup,
  subjects: Subject[],
  { rules, zone, context, run, now }: Around,
) {
  try {
    const answers = context.entry?.answers ?? context.given?.values
    const condition = toCondition(group, subjects, rules, zone, now, { answers, run })
    const found = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', contactId)
      .where(condition)
      .executeTakeFirst()
    return Boolean(found)
  } catch (error) {
    // The form of this entry did not have that question, or someone added this person by hand.
    if (error instanceof UnknownRule && /^(entry|start):/.test(error.on)) return false
    throw error
  }
}
