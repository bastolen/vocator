import { randomInt } from 'node:crypto'
import type { Database } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import type { EmailSettings, RandomSettings, SplitSettings } from './campaign-content.ts'
import { elsePath } from './campaign-content.ts'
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

interface Options {
  sending: Sending
  rules: PluginRules
  timeZone: () => Promise<string>
}

/** What a step does when it is the turn of someone. */
export type StepRun = (settings: any, run: RunTools) => Promise<StepResult | void>

/** These say something about this one person, so the campaign goes on without the email. */
const ofPerson: SendProblem[] = ['no-address', 'recipient']

/** Looks again this long after the next try of the email. */
const afterTry = 30_000

/** What the steps of Vocator do. How they are made is in campaign-steps.ts. */
export function createStepRuns({ sending, rules, timeZone }: Options): Record<string, StepRun> {
  return {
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

    async split({ paths }: SplitSettings, { db, contactId, context, run }) {
      const subjects = [
        ...(await readSubjects(db, rules)),
        ...(await campaignSubjects(db)),
        ...entrySubjectsOf(context),
      ]
      const zone = await timeZone()
      for (const { id, rules: group } of paths) {
        if (await fits(db, contactId, group, { subjects, rules, zone, context, run })) {
          return { path: id }
        }
      }
      return { path: elsePath }
    },

    async random({ paths }: RandomSettings) {
      let left = randomInt(paths.reduce((sum, { percent }) => sum + percent, 0))
      return { path: paths.find(({ percent }) => (left -= percent) < 0)!.id }
    },

    leave: async () => ({ leave: true }),
  }
}

/** The answers of this run. The form can have other questions by now. */
const entrySubjectsOf = ({ entry }: Context): Subject[] =>
  Object.entries(entry?.types ?? {}).flatMap(([name, { kind }]) =>
    kind
      ? {
          on: `entry:${name}`,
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
  {
    subjects,
    rules,
    zone,
    context,
    run,
  }: { subjects: Subject[]; rules: PluginRules; zone: string; context: Context; run: string },
) {
  try {
    const answers = context.entry?.answers
    const condition = toCondition(group, subjects, rules, zone, new Date(), { answers, run })
    const found = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', contactId)
      .where(condition)
      .executeTakeFirst()
    return Boolean(found)
  } catch (error) {
    // The form of this entry did not have that question.
    if (error instanceof UnknownRule && error.on.startsWith('entry:')) return false
    throw error
  }
}
