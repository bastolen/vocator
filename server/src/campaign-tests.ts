import type { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { changesContact } from './campaign-changes.ts';
import type {
  CampaignContent,
  CampaignProblem,
  CampaignStart,
  CampaignStep,
  EmailSettings,
  SplitSettings,
  SystemSettings,
  UntilSettings,
  WaitSettings,
} from './campaign-content.ts';
import { elsePath } from './campaign-content.ts';
import { eventFields, givenWith, lastEvent } from './campaign-events.ts';
import type { Exits } from './campaign-exits.ts';
import { closedRules, exitOf } from './campaign-history.ts';
import { deletesContact, endsHere, waysOf } from './campaign-paths.ts';
import { valuesOf, type CampaignRuns, type Context } from './campaign-runs.ts';
import type { CampaignSteps } from './campaign-steps.ts';
import { writeRequest } from './campaign-system.ts';
import { momentOf } from './campaign-time.ts';
import { limitOf } from './campaign-waits.ts';
import { takePath } from './campaign-work.ts';
import { noContact } from './contacts.ts';
import { mayEmail } from './email-limits.ts';
import { fieldsIn, fill, fillHtml, fillSubject } from './email-render.ts';
import { fail } from './errors.ts';
import { findNewestHtml } from './finished-html.ts';
import type { FormContent } from './form-content.ts';
import { previewHeaders } from './headers.ts';
import type { Mail } from './mail.ts';
import { exampleCode, linksFor } from './merge-sources.ts';
import { hidden, hideSensitive, readPerson } from './merge-values.ts';
import { withSources } from './old-fields.ts';
import { notAllowed } from './permissions.ts';
import type { Maker } from './plugin-blocks.ts';
import { findClosed } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import type { RuleGroup } from './rules.ts';
import { withContext } from './run-values.ts';
import { sure } from './sure.ts';
import { needsLine, withLine, type LineFor } from './unsubscribe-line.ts';
import { refusalFor } from './unsubscribing.ts';

/**
 * Walks through the draft of a campaign with one contact. Nothing is stored: the browser says at which
 * step the test is and what time it is in the test, and the server says what happens there. So a test
 * changes no contact, is in no result, and other systems hear nothing.
 */

const Id = z.object({ id: z.uuid() });
const About = z.object({
  contact: z.uuid(),
  /** When the test began, for a segment that this person is not in. */
  began: z.coerce.date(),
});
const Test = About.extend({
  revision: z.string().max(100),
  /** The step whose turn it is. Nothing for the start. */
  at: z.string().max(100).optional(),
  /** What time it is in the test. */
  time: z.coerce.date(),
  /** The path that someone chose, where the test does not choose one. */
  path: z.string().max(100).optional(),
  /** Sends the email to whoever does the test. */
  toMe: z.boolean().optional(),
});
const Shown = About.extend({ step: z.string().max(100) });

/**
 * Why someone chooses the path of a test: it is by chance, a plugin decides, it would say too much, or
 * it is about what this person does with an email or while the step waits.
 */
export type ChooseWhy = 'chance' | 'plugin' | 'hidden' | 'email' | 'until';

export interface TestDone {
  step: string;
  path?: string;
  /** For an email: it would go out, it went to who tests, or why this person does not get it. */
  email?: { subject?: string; hides?: boolean; sentTo?: string; problem?: string };
  /** What the plugin of the step says that it would do. */
  text?: string;
  texts?: Record<string, string>;
  /** What another system would get. */
  request?: { method: string; address: string; content?: string };
  /** The step would change something, or tell someone. */
  isChange?: true;
  /** A step of a plugin that says nothing about tests. */
  isSkipped?: true;
}

export interface TestAnswer {
  /** What comes with the start. */
  start: {
    /** When this person sent the form for the last time. */
    entry?: Date;
    /** From when the data of another system is, which can be about someone else. */
    event?: Date;
    /** This person never sent the form, or nothing is known about the start of a plugin. */
    isEmpty?: true;
  };
  done?: TestDone;
  /** Someone has to say which path to take, and then this step comes again. */
  choose?: { step: string; why: ChooseWhy };
  /** The step after it, and when that is. */
  next?: { step: string; at: Date; isHidden?: true };
  ended?: 'end' | 'leave' | 'exit';
  /** The test is at the end of a path, where people stay. */
  isAtEnd?: true;
  exit?: RuleGroup;
  /** The rules for who leaves early are about something that this person may not see. */
  exitHidden?: true;
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  steps: CampaignSteps;
  rules: PluginRules;
  maker: Maker;
  mail: Mail;
  lineFor: LineFor;
  timeZone: () => Promise<string>;
  momentFor: CampaignRuns['momentFor'];
  findExit: Exits['findExit'];
  problemsOf: (id: string, content: CampaignContent) => Promise<CampaignProblem[]>;
  typesOf: (content: FormContent) => NonNullable<Context['entry']>['types'];
}

export function addTestRoutes(router: Router, options: Options) {
  const { db, allow, steps, rules, maker, mail, lineFor, timeZone } = options;
  const { momentFor, findExit, problemsOf, typesOf } = options;

  router.post(
    '/:id/test',
    allow('campaigns.edit'),
    async ({ user, params, body, ip }, response) => {
      const { id } = Id.parse(params);
      const { contact, began, revision, at, time, path, toMe } = Test.parse(body);
      const campaign = await find(id);
      if (campaign.revision !== revision) {
        throw fail(409, 'Someone changed this campaign.', 'draft-changed');
      }
      const { draft, name } = campaign;
      if ((await problemsOf(id, draft)).length) {
        throw fail(409, 'Something is still missing in this campaign.', 'campaign-problems');
      }
      const contactId = await findContact(user, contact);
      const { context, start } = await contextFor(user, id, draft.start, contactId, began);
      const isClosed = await closedRules(db, user, rules);
      const isFieldClosed = (on: string) =>
        isClosed({ match: 'all', rules: [{ on, is: 'filled' }] }, context);
      const ways = waysOf(draft.steps);

      /** What comes after a step, or the end. */
      async function arrive(next: string | undefined, from = time): Promise<Partial<TestAnswer>> {
        if (next === undefined) {
          return draft.stay ? { isAtEnd: true } : { ended: 'end' };
        }
        const { step } = sure(ways.get(next));
        // The time would give the date away.
        if (fieldsOfTime(step).some(isFieldClosed)) {
          return { next: { step: next, at: from, isHidden: true } };
        }
        return { next: { step: next, at: await momentFor(db, step, contactId, context, from) } };
      }

      /** What the test shows after this step: how it went, and where the contact goes next. */
      async function answer(): Promise<Partial<TestAnswer>> {
        const { exits } = draft;
        const exitHidden = exits && isClosed(exits, context) ? { exitHidden: true as const } : {};
        if (at === undefined) {
          return { ...exitHidden, ...(await arrive(draft.steps[0]?.id)) };
        }
        const way = ways.get(at);
        if (!way) {
          throw fail(404, 'This step does not exist.', 'step-gone');
        }
        const { step } = way;
        if (exits && !exitHidden.exitHidden) {
          const found = await findExit(db, contactId, draft, time);
          if (found) {
            return { ended: 'exit', ...exitOf(draft, found.rule, () => false) };
          }
        }
        const { choose, leave, ...done } = await doStep(step);
        if (choose) {
          return { choose: { step: at, why: choose } };
        }
        if (leave) {
          return { done, ended: 'leave' };
        }
        if (way.paths && !(done.path !== undefined && Object.hasOwn(way.paths, done.path))) {
          throw fail(400, 'This path does not exist.', 'no-path');
        }
        // Whoever does nothing goes on when the time is over.
        const isLate = step.type === 'until' && done.path === elsePath;
        const from = isLate
          ? momentOf(limitOf(step.settings as unknown as UntilSettings), {
              ...{ from: time, timeZone: await timeZone() },
            })
          : time;
        return { done, ...(await arrive(way.paths ? way.paths[sure(done.path)] : way.next, from)) };
      }

      /** Does one step of a test. Nothing really changes, and some steps ask which path to take. */
      async function doStep(
        step: CampaignStep,
      ): Promise<TestDone & { choose?: ChooseWhy; leave?: true }> {
        const done = { step: step.id };
        /** The path that someone chose, or the question which one. */
        const chosen = (why: ChooseWhy) =>
          path === undefined ? { ...done, choose: why } : { ...done, path };
        if (step.type === 'wait') {
          return done;
        }
        // The contact stays, and a test ends where the campaign would.
        if (deletesContact(step)) {
          return { ...done, leave: true, isChange: true };
        }
        if (endsHere(step)) {
          return { ...done, leave: true };
        }
        // It only says what the step is called. The contact stays as it is.
        if (changesContact(step) || ['leave', 'start', 'colleague'].includes(step.type)) {
          return { ...done, isChange: true };
        }
        if (step.type === 'system') {
          const { method, address, content } = await writeRequest(
            ...([db, contactId, step.settings as unknown as SystemSettings, context] as const),
            ...([{ maker, timeZone }, user] as const),
          );
          return {
            ...done,
            request: {
              method,
              address: address.replaceAll(encodeURIComponent(hidden), hidden),
              content,
            },
          };
        }
        if (step.type === 'random') {
          return chosen('chance');
        }
        if (step.type === 'response') {
          return chosen('email');
        }
        if (step.type === 'until') {
          return chosen('until');
        }
        if (step.type === 'split') {
          const settings = step.settings as unknown as SplitSettings;
          if (settings.paths.some((one) => isClosed(one.rules, context))) {
            return chosen('hidden');
          }
          const zone = await timeZone();
          return {
            ...done,
            path: await takePath(db, contactId, settings, { rules, zone, context, now: time }),
          };
        }
        if (step.type === 'email') {
          return { ...done, email: await testEmail(step.settings as unknown as EmailSettings) };
        }
        const said = await steps.test(step, {
          ...{ db, contactId, key: `test:${id}:${step.id}`, campaign: { id, name } },
          values: valuesOf(context),
        });
        const words = said
          ? { ...(said.text && { text: said.text, texts: said.texts }) }
          : { isSkipped: true as const };
        if (step.paths && said?.path === undefined) {
          return { ...chosen('plugin'), ...words };
        }
        return { ...done, ...words, ...(said?.path !== undefined && { path: said.path }) };
      }

      async function testEmail({ email }: EmailSettings): Promise<TestDone['email']> {
        const made = await makeEmail(user, contactId, email, context);
        const shown = user.may('emails.view') ? { subject: made.subject, hides: made.hides } : {};
        if (made.problem) {
          return { ...shown, problem: made.problem };
        }
        if (!toMe) {
          return shown;
        }
        if (!user.may('emails.edit')) {
          throw notAllowed();
        }
        if (!(await mail.canSend())) {
          throw fail(409, 'This Vocator cannot send email yet.', 'cannot-email');
        }
        if (!(await mayEmail(db, user.id, 'test'))) {
          throw fail(429, 'You can send 20 tests in an hour.', 'too-many-tests');
        }
        const { email: to } = await db
          .selectFrom('users')
          .select('email')
          .where('id', '=', user.id)
          .executeTakeFirstOrThrow();
        try {
          await mail.send({
            ...{ to, subject: `[Test] ${made.subject}`.trim(), attachments: [] },
            ...{ html: made.html, text: made.text },
            ...(made.replyTo && { replyTo: made.replyTo }),
          });
        } catch (error) {
          console.error('Could not send a test.', error);
          throw fail(400, 'The email could not be sent.', 'not-sent');
        }
        await record(db, {
          ...{ kind: 'email.tested', userId: user.id, address: ip },
          ...{ subject: { id: sure(email), name: made.name }, details: { to } },
        });
        return { ...shown, sentTo: to };
      }

      const answered: TestAnswer = { start, ...(await answer()) };
      response.json(answered);
    },
  );

  /** The email of a step, as this contact would get it. A page of its own, for in a frame. */
  router.get('/:id/test/email', allow('campaigns.edit'), async (request, response) => {
    const { user } = request;
    const { id } = Id.parse(request.params);
    const { contact, began, step } = Shown.parse(request.query);
    if (!user.may('emails.view')) {
      throw notAllowed();
    }
    const { draft } = await find(id);
    const contactId = await findContact(user, contact);
    const { context } = await contextFor(user, id, draft.start, contactId, began);
    const found = waysOf(draft.steps).get(step)?.step;
    const email = found?.type === 'email' && (found.settings as unknown as EmailSettings).email;
    if (!email) {
      throw fail(404, 'This step does not exist.', 'step-gone');
    }
    const { html } = await makeEmail(user, contactId, email, context);
    response.set(previewHeaders).type('html').send(html);
  });

  async function find(id: string) {
    const campaign = await db
      .selectFrom('campaigns')
      .select(['name', 'draft', 'revision'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!campaign) {
      throw fail(404, 'This campaign does not exist.', 'no-campaign');
    }
    return campaign;
  }

  async function findContact(user: User, id: string) {
    const contact = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    if (!contact) {
      throw noContact();
    }
    return contact.id;
  }

  /** What would come with the start for this person: the last entry of the form, or the segment. */
  async function contextFor(
    user: User,
    campaignId: string,
    start: CampaignStart,
    contactId: string,
    began: Date,
  ): Promise<{ context: Context; start: TestAnswer['start'] }> {
    if (start.type === 'segment') {
      const segment = await db
        .selectFrom('segments')
        .select(['id', 'name'])
        .where('id', '=', sure(start.segment))
        .executeTakeFirstOrThrow();
      // Whether and when someone joined a sensitive segment would say too much.
      const isClosed = (await findClosed(db, user, rules)).has(segment.id);
      const member = isClosed
        ? undefined
        : await db
            .selectFrom('segmentMembers')
            .select('joinedAt')
            .where('segmentId', '=', segment.id)
            .where('contactId', '=', contactId)
            .executeTakeFirst();
      const joined = (member?.joinedAt ?? began).toISOString();
      return { context: { segment: { ...segment, joined } }, start: {} };
    }
    if (start.type === 'event') {
      const last = await lastEvent(db, campaignId, user);
      if (!last) {
        return { context: {}, start: { isEmpty: true } };
      }
      const given = givenWith(await eventFields(db, campaignId, start), last.values);
      return { context: { given }, start: { event: last.at } };
    }
    if (start.type === 'plugin') {
      return { context: {}, start: { isEmpty: true } };
    }
    if (!start.form) {
      return { context: {}, start: { isEmpty: true } };
    }
    const entry = await db
      .selectFrom('formEntries')
      .innerJoin('forms', 'forms.id', 'formId')
      .select([
        'formEntries.id',
        'answers',
        'labels',
        'formEntries.fields',
        'formEntries.createdAt',
      ])
      .select(['forms.id as formId', 'name', 'published'])
      .where('formId', '=', start.form)
      .where('contactId', '=', contactId)
      .orderBy('formEntries.createdAt', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (!entry?.published) {
      return { context: {}, start: { isEmpty: true } };
    }
    const { id, formId, name, answers, labels, fields, published, createdAt } = entry;
    const types = typesOf(published);
    return {
      context: { entry: { id, form: { id: formId, name }, answers, labels, types, fields } },
      start: { entry: createdAt },
    };
  }

  /** The newest version of an email for this contact, without what whoever tests may not see. */
  async function makeEmail(
    user: User,
    contactId: string,
    emailId: string | undefined,
    context: Context,
  ) {
    const newest =
      emailId &&
      (await db
        .selectFrom('emailVersions')
        .innerJoin('emails', 'emails.id', 'emailId')
        .select(['emailVersions.id', 'name', 'content', 'kind'])
        .where('emailId', '=', emailId)
        .orderBy('number', 'desc')
        .limit(1)
        .executeTakeFirst());
    if (!newest) {
      throw fail(404, 'This email does not exist.', 'no-email');
    }
    const { name, kind } = newest;
    const contact = await db
      .selectFrom('contacts')
      .select(['email', 'fields', 'unsubscribedAt', 'blockedAt', 'bouncedAt'])
      .where('id', '=', contactId)
      .executeTakeFirstOrThrow();
    const { subject, replyTo = '' } = withSources(newest.content);
    const made = await findNewestHtml(db, newest.id);
    const { language } = contact.fields;
    const line = needsLine({ ...made, kind })
      ? await lineFor(typeof language === 'string' ? language : null)
      : null;
    const { html, plain } = line ? withLine(made, line) : made;
    const pieces = subject.map((part) => (part.type === 'text' ? part.text : part));
    const used = [...new Set([html, plain, pieces].flatMap(fieldsIn))];
    const values = withContext(maker.plugins.values, async () => context, timeZone);
    const read = await readPerson(db, contactId, used, { values, timeZone });
    const person = {
      ...(await hideSensitive(db, read, used, user, context.entry?.fields)),
      // The real links belong to an email that went out.
      ...linksFor(maker.publicUrl, exampleCode),
    };
    return {
      ...{ name, subject: fillSubject(subject, person) },
      ...{ html: fillHtml(html, person), text: fill(plain, person), replyTo: replyTo.trim() },
      hides: Object.values(person).includes(hidden),
      problem: contact.email ? refusalFor(contact, kind) : ('no-address' as const),
    };
  }
}

/** The contact fields and answers that decide when it is the turn of a step. */
function fieldsOfTime({ type, when, settings }: CampaignStep) {
  const time = type === 'wait' ? (settings as WaitSettings) : when;
  if (!time) {
    return [];
  }
  return [
    ...('field' in time && time.field ? [time.field] : []),
    ...(time.ownZone ? ['contact:time_zone'] : []),
  ];
}
