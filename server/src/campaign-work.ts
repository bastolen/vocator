import { randomInt } from 'node:crypto';

import { sql, type Kysely } from 'kysely';

import { emails } from '@vocator/emails';
import type { Database, Unchecked } from '@vocator/plugin-kit/server';

import {
  createContactSteps,
  deleteInRun,
  writeNote,
  type ChangeTools,
} from './campaign-changes.ts';
import type {
  ColleagueSettings,
  EmailSettings,
  OtherSettings,
  RandomSettings,
  ResponseSettings,
  SplitSettings,
  SystemSettings,
  UntilSettings,
} from './campaign-content.ts';
import { elsePath } from './campaign-content.ts';
import { kindOfGiven } from './campaign-plugin-starts.ts';
import { CannotGoOn, type Context, type RunTools, type StepResult } from './campaign-runs.ts';
import { createSystemStep } from './campaign-system.ts';
import { createWaits } from './campaign-waits.ts';
import { titleOf } from './contacts.ts';
import type { Mail } from './mail.ts';
import type { CallSystem } from './outgoing.ts';
import { findUser } from './permissions.ts';
import {
  campaignSubjects,
  readSubjects,
  toCondition,
  UnknownRule,
  type PluginRules,
} from './rule-query.ts';
import type { RuleGroup, Subject } from './rules.ts';
import type { Vault } from './secrets.ts';
import type { Sending, SendProblem } from './sending.ts';
import { sure } from './sure.ts';

interface Options extends ChangeTools {
  sending: Sending;
  mail: Mail;
  publicUrl: string;
  vault: Vault;
  callSystem: CallSystem;
}

/** What a step does when it is the turn of someone. */
export type StepRun = (settings: Unchecked, run: RunTools) => Promise<StepResult | void>;

/** These say something about this one person, so the campaign goes on without the email. */
const ofPerson: SendProblem[] = ['no-address', 'recipient'];

/** Looks again this long after the next try of the email. */
const afterTry = 30_000;

/** What the steps of Vocator do. How they are made is in campaign-steps.ts. */
export function createStepRuns({
  sending,
  mail,
  publicUrl,
  vault,
  callSystem,
  ...tools
}: Options): Record<string, StepRun> {
  const { rules, timeZone } = tools;
  const waits = createWaits(tools);
  const tellSystem = createSystemStep({ ...tools, vault, callSystem });
  const changes = Object.entries(createContactSteps(tools)).map(([type, work]) => [
    type,
    (async (settings, run) => ({
      change: async (db, contactId) => void (await work(settings, { ...run, db, contactId })),
    })) satisfies StepRun,
  ]);
  return {
    ...Object.fromEntries(changes),
    /** Sends the email. When it has to wait, this says when to look again. */
    async email({ email }: EmailSettings, { db, run, key, campaign, contactId }) {
      if (!email) {
        throw new CannotGoOn('No email was chosen.');
      }
      const { id, status, problem, fullUntil } = await sending.send({
        ...{ contactId, emailId: email, once: `campaign:${key}` },
        source: { type: 'campaign', ...campaign, run },
      });
      if (fullUntil) {
        return { fullUntil };
      }
      if (status === 'waiting' || status === 'sending') {
        const { tryAt } = await db
          .selectFrom('sentEmails')
          .select('tryAt')
          .where('id', '=', id)
          .executeTakeFirstOrThrow();
        return { later: new Date(Math.max(tryAt.getTime(), Date.now()) + afterTry) };
      }
      if (status === 'failed' && !(problem && ofPerson.includes(problem))) {
        throw new CannotGoOn(problem ?? 'failed');
      }
      return { details: { sent: id, status, ...(problem && { problem }) } };
    },

    split: async (settings: SplitSettings, { db, contactId, context, run }) => ({
      path: await takePath(db, contactId, settings, {
        ...{ rules, zone: await timeZone(), context, run, now: new Date() },
      }),
    }),

    response: (settings: ResponseSettings, { db, run }) => waits.takeResponse(db, run, settings),
    until: (settings: UntilSettings, { db, run }) => waits.waitUntil(db, run, settings),

    async random({ paths }: RandomSettings) {
      let left = randomInt(paths.reduce((sum, { percent }) => sum + percent, 0));
      return { path: sure(paths.find(({ percent }) => (left -= percent) < 0)).id };
    },

    async leave({ other, campaign }: OtherSettings, run) {
      if (!other || campaign === run.campaign.id) {
        return { leave: true };
      }
      if (!campaign) {
        throw new CannotGoOn('No campaign was chosen.');
      }
      return {
        change: async (db, contactId) => void (await run.leaveOther(db, contactId, campaign)),
      };
    },

    delete: async (_settings, run) => ({
      change: async (db, contactId) => {
        await deleteInRun(db, contactId, run);
        return { deleted: true };
      },
    }),

    async start({ other, campaign }: OtherSettings, run) {
      if (other && !campaign) {
        throw new CannotGoOn('No campaign was chosen.');
      }
      return {
        change: (db, contactId) =>
          run.startNext(db, contactId, other ? sure(campaign) : run.campaign.id),
      };
    },

    async system(settings: SystemSettings, run) {
      return { details: { told: await tellSystem(settings, run) } };
    },

    /**
     * Writes to a colleague, the owner of the contact or another address. For spam there is no
     * contact.
     */
    async colleague(settings: ColleagueSettings, { db, contactId, campaign, context, isSpam }) {
      const { to, text, language } = settings;
      if (isSpam) {
        const user = to === 'user' && settings.user ? await findUser(db, settings.user) : undefined;
        if (to !== 'address' && !user?.may('contacts.view')) {
          throw new CannotGoOn('This colleague cannot see contacts.');
        }
        if (!(await mail.canSend())) {
          throw new CannotGoOn('There is no mail server.');
        }
        const { id, form } = sure(context.entry);
        const email = await emails(language).spamMessage({
          ...{ name: user?.name, form: form.name, campaign: campaign.name },
          message: await writeNote(db, '', text, context, tools),
          link: user?.may('entries.view')
            ? `${publicUrl}/auth/forms/${form.id}/entries/${id}`
            : undefined,
        });
        const { isHeld } = await mail.send({ to: user?.email ?? sure(settings.address), ...email });
        return { details: { told: isHeld ? 'test-mode' : 'sent' } };
      }
      const contact = await db
        .selectFrom('contacts')
        .select(['firstName', 'lastName', 'email', 'externalId', 'ownerId'])
        .where('id', '=', contactId)
        .executeTakeFirstOrThrow();
      const id = to === 'owner' ? contact.ownerId : to === 'user' ? settings.user : null;
      const user = id ? await findUser(db, id) : undefined;
      const canSee = user?.may('contacts.view');
      if (to === 'owner' && !canSee) {
        return { details: { told: 'no-owner' } };
      }
      if (to === 'user' && !canSee) {
        throw new CannotGoOn('This colleague cannot see contacts.');
      }
      if (!(await mail.canSend())) {
        throw new CannotGoOn('There is no mail server.');
      }
      const message = await writeNote(db, contactId, text, context, tools);
      const email = await emails(language).campaignMessage({
        ...{ name: user?.name, contact: titleOf(contact), campaign: campaign.name, message },
        // Someone at another address cannot open the contact.
        link: user && `${publicUrl}/auth/contacts/${contactId}`,
      });
      const { isHeld } = await mail.send({ to: user?.email ?? sure(settings.address), ...email });
      return { details: { told: isHeld ? 'test-mode' : 'sent' } };
    },
  };
}

interface Around {
  rules: PluginRules;
  zone: string;
  context: Context;
  /** Nothing in a test. */
  run?: string;
  now: Date;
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
  ];
  for (const { id, rules } of paths) {
    if (await fits(db, contactId, rules, subjects, around)) {
      return id;
    }
  }
  return elsePath;
}

/** What came with this run. The form can have other questions by now. */
const startSubjectsOf = ({ entry, given }: Context): Subject[] =>
  [
    ...Object.entries(entry?.types ?? {}).map(
      ([name, { kind }]) => [`entry:${name}`, kind] as const,
    ),
    ...Object.entries(given?.types ?? {}).map(
      ([name, type]) =>
        [
          `${sure(given).start === 'event' ? 'event' : 'start'}:${name}`,
          kindOfGiven(type),
        ] as const,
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
  );

async function fits(
  db: Kysely<Database>,
  contactId: string,
  group: RuleGroup,
  subjects: Subject[],
  { rules, zone, context, run, now }: Around,
) {
  try {
    const answers = context.entry?.answers ?? context.given?.values;
    const condition = toCondition(group, subjects, rules, zone, now, { answers, run });
    if (!contactId) {
      // Suspected spam. Its rules are only about the answers.
      const { rows } = await sql<{
        fits: boolean;
      }>`select coalesce(${condition}, false) as fits`.execute(db);
      return sure(rows[0]).fits;
    }
    const found = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', contactId)
      .where(condition)
      .executeTakeFirst();
    return Boolean(found);
  } catch (error) {
    // The form of this entry did not have that question, or someone added this person by hand.
    if (error instanceof UnknownRule && /^(entry|start|event):/.test(error.on)) {
      return false;
    }
    throw error;
  }
}
