import { Router, type Request, type RequestHandler } from 'express';
import { sql, type Generated, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { forgetAnonymous } from './anonymous-contacts.ts';
import type { CampaignRuns } from './campaign-runs.ts';
import { addEvents, type AppName } from './contact-events.ts';
import { maySeeSensitive, type FieldTypes } from './contact-fields.ts';
import { contactWasActive, titleOf } from './contacts.ts';
import type { PluginWays } from './duplicates.ts';
import { Words } from './email-content.ts';
import { findForEntry, type WhyNot } from './entry-contact.ts';
import { fail } from './errors.ts';
import { send } from './export-contacts.ts';
import { csv } from './export-csv.ts';
import type { FieldType, FieldValue, Option } from './field-types.ts';
import type { FormActions } from './form-actions.ts';
import {
  detailsFrom,
  fieldsOf,
  type Answers,
  type Consent,
  type ReadAnswers,
} from './form-answers.ts';
import { entrySubjects, type BaseOf } from './form-conditions.ts';
import {
  aboutOf,
  answerType,
  hasOptions,
  questionsIn,
  standardFields,
  type FormAction,
  type FormContent,
} from './form-content.ts';
import type { FormCounts } from './form-counts.ts';
import type { PluginQuestions } from './form-questions.ts';
import { networkOf, type Visit } from './form-visits.ts';
import type { Movers } from './merge-contacts.ts';
import { isOpen, retryDays } from './open-actions.ts';
import type { ScoreRules } from './point-rules.ts';
import { readFormFields } from './read-form-fields.ts';
import { sure } from './sure.ts';
import { setContactable } from './unsubscribing.ts';
import { lockBrowser } from './visitors.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    formEntries: {
      id: Generated<string>;
      formId: string;
      contactId: string | null;
      createdAt: Generated<Date>;
      answers: Answers;
      labels: ReadAnswers['labels'];
      consents: ReadAnswers['consents'];
      fields: Record<string, string>;
      notKept: Generated<string[]>;
      /** Why the contact did not get an answer about who someone is, by the name of the question. */
      whyNotKept: Generated<Record<string, WhyNot>>;
      problem: string | null;
      /** Someone who said that it is not spam chose that it starts no campaign. */
      noCampaigns: Generated<boolean>;
      spam: string[] | null;
      address: string | null;
      network: string | null;
      page: string | null;
      utm: Record<string, string>;
      visit: string;
      /** The browser that sent it, when Vocator follows it. */
      browserId: string | null;
      /** The app that sent it through the API. */
      app: AppName | null;
    };
  }
}

interface From {
  address?: string;
  spam: string[];
  browserId?: string;
}

interface Work {
  db: Kysely<Database>;
  fieldTypes: FieldTypes;
  ways: PluginWays;
  questions: PluginQuestions;
  actions: FormActions;
  counts: FormCounts;
  movers: Movers;
  scores: ScoreRules;
  /** Looks for duplicates of who was changed. */
  checkFew: () => Promise<unknown>;
  /** Starts the campaigns of the form, in the transaction that gives the entry to a contact. */
  startCampaigns: CampaignRuns['startWithForm'];
  /** The same for suspected spam, for the campaigns with a route for it. */
  startSpam: CampaignRuns['startWithSpam'];
  endSpam: CampaignRuns['endSpam'];
}

/** What happens in campaigns with an entry that is not spam after all. */
const NotSpam = z.object({
  startsCampaigns: z.boolean().default(true),
  /** The run on the route for suspected spam ends. */
  endsSpam: z.boolean().default(true),
});

export type EntryWork = ReturnType<typeof createEntryWork>;

/** Keeps what people send with a form, and gives it to a contact. */
export function createEntryWork({
  db,
  fieldTypes,
  ways,
  questions,
  actions,
  counts,
  movers,
  scores,
  checkFew,
  startCampaigns,
  startSpam,
  endSpam,
}: Work) {
  /** Saves an entry, with what has to happen. Nothing when someone sent this form already. */
  async function keep(
    transaction: Kysely<Database>,
    form: { id: string; name: string; published: FormContent },
    visit: Visit,
    { answers, labels, consents }: ReadAnswers,
    { address, spam, app, browserId }: From & { app?: AppName },
  ) {
    // Someone can delete the form while a visitor sends it.
    const isThere = await transaction
      .selectFrom('forms')
      .select('id')
      .where('id', '=', form.id)
      .where('deletedAt', 'is', null)
      .forKeyShare()
      .executeTakeFirst();
    if (!isThere) {
      return;
    }
    const entry = await transaction
      .insertInto('formEntries')
      .values({
        ...{ formId: form.id, visit: visit.id, answers, labels, consents, app: app ?? null },
        ...{ fields: fieldsOf(form.published), page: visit.page ?? null, utm: visit.utm },
        ...{ address: address ?? null, network: networkOf(address), browserId: browserId ?? null },
        spam: spam.length ? spam : null,
      })
      .onConflict((conflict) => conflict.column('visit').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (entry && !spam.length) {
      await actions.plan(transaction, entry.id, form.published);
    }
    if (entry && spam.length) {
      await startSpam(transaction, form.id, {
        entry: {
          ...{ id: entry.id, form: { id: form.id, name: form.name }, answers, labels },
          ...{ types: typesOf(form.published, questions), fields: fieldsOf(form.published) },
        },
      });
    }
    return entry;
  }

  /** What comes after `keep`, once the entry is saved. */
  async function follow(
    formId: string,
    id: string,
    visit: Visit,
    spam: string[],
    /** After `giveNow`, there is nothing left to give. */
    isGiven = false,
  ) {
    // Nobody can see the form in someone's own HTML, so then this is the first that Vocator knows of it.
    const isUnseen = visit.at === undefined && { seen: 1, started: 1 };
    await counts.add(formId, spam.length ? { spam: 1 } : { sent: 1, ...isUnseen });
    if (!spam.length) {
      await handle(id, isGiven);
    }
  }

  /**
   * Saves an entry. Sending the same one twice, such as with two clicks, gives one entry. `false` is
   * for other answers from a form that was sent already.
   */
  async function save(
    form: { id: string; name: string; published: FormContent },
    visit: Visit,
    read: ReadAnswers,
    from: From,
  ) {
    const entry = await db
      .transaction()
      .execute((transaction) => keep(transaction, form, visit, read, from));
    if (!entry) {
      const same = await db
        .selectFrom('formEntries')
        .select('id')
        .where('visit', '=', visit.id)
        .where(sql<SqlBool>`answers = ${JSON.stringify(read.answers)}::jsonb`)
        .executeTakeFirst();
      return Boolean(same);
    }
    // It is saved, so whatever goes wrong now is not a problem of the visitor.
    await follow(form.id, entry.id, visit, from.spam);
    return true;
  }

  /** Everything that happens with an entry that is not spam. Emails go out after the visitor is done. */
  async function handle(id: string, isGiven = false) {
    const say = (error: unknown) =>
      console.error(`The actions after the entry ${id} stopped.`, error);
    await (isGiven ? checkFew().catch(say) : give(id).catch((error) => failed(id, error)));
    await actions.run(id, 'quick').catch(say);
    void actions.run(id, 'slow').catch(say);
  }

  async function failed(id: string, error: unknown, at = db) {
    console.error(`The entry ${id} could not be given to a contact.`, error);
    await at.updateTable('formEntries').set({ problem: 'failed' }).where('id', '=', id).execute();
  }

  /** Gives the answers of an entry to the contact that it is about, or to a new one. */
  async function give(id: string) {
    if (await db.transaction().execute((transaction) => giveIn(transaction, id))) {
      await checkFew();
    }
  }

  /**
   * The same in the transaction that keeps the entry, for an app that wants to know which contact it is.
   * When it fails, the entry stays without a contact. Follow it with `follow`.
   */
  async function giveNow(transaction: Kysely<Database>, id: string) {
    await sql`savepoint give`.execute(transaction);
    try {
      const contactId = await giveIn(transaction, id);
      await sql`release savepoint give`.execute(transaction);
      return contactId;
    } catch (error) {
      await sql`rollback to savepoint give`.execute(transaction);
      await failed(id, error, transaction);
      return undefined;
    }
  }

  /** Tells which contact it went to, or nothing when there was nothing to give or to give it to. */
  async function giveIn(transaction: Kysely<Database>, id: string) {
    const entry = await transaction
      .selectFrom('formEntries')
      .innerJoin('forms', 'forms.id', 'formId')
      .select(['answers', 'labels', 'consents', 'formEntries.fields as went'])
      .select(['contactId', 'spam', 'app', 'noCampaigns', 'browserId'])
      .select(['forms.id as formId', 'name', 'published', 'deletedAt'])
      .where('formEntries.id', '=', id)
      .forUpdate('formEntries')
      .executeTakeFirst();
    if (!entry?.published || entry.contactId || entry.spam) {
      return;
    }
    if (entry.deletedAt) {
      // After someone restores the form, `form:entry:retry` goes on with it.
      await transaction
        .updateTable('formEntries')
        .set({ problem: 'failed' })
        .where('id', '=', id)
        .execute();
      return;
    }
    const { answers, labels, consents, went, formId } = entry;
    const { name, published, app, noCampaigns } = entry;
    const fields = await readFormFields(transaction);
    const { details, notKept } = detailsFrom(published, answers, fields, questions.baseOf);
    const form = { id: formId, name, entry: id };
    const browser = entry.browserId ? await lockBrowser(transaction, entry.browserId) : undefined;
    const { contactId, known, byBrowser, notUsed, problem } = await findForEntry(
      transaction,
      { details, form, app: app ?? undefined, browser },
      { fieldTypes, ways, movers },
    );
    const whyNotKept: Record<string, WhyNot> = {};
    for (const { field, why } of notUsed) {
      for (const question of questionsIn(published.blocks)) {
        if (question.field === field && answers[question.name] !== undefined) {
          notKept.push(question.name);
          if (why) {
            whyNotKept[question.name] = why;
          }
        }
      }
    }
    await transaction
      .updateTable('formEntries')
      .set({ contactId, notKept, whyNotKept, problem: problem ?? null })
      .where('id', '=', id)
      .execute();
    if (!contactId) {
      return;
    }
    await contactWasActive(transaction, contactId);
    // Nobody can email an anonymous contact, and campaigns are only for people whom Vocator knows.
    if (!known) {
      return contactId;
    }
    // A box that was ticked already says nothing about what someone wants, and neither does a browser that
    // two people can share.
    const consent = Object.values(consents).find(({ marketing, checked }) => marketing && !checked);
    if (consent && !byBrowser) {
      await setContactable(transaction, contactId, 'subscribed', {
        ...{ reason: consent.text, details: { form, ...(app && { app }) } },
      });
    }
    await scores.give(transaction, contactId, [{ kind: 'form:sent' }], {
      ...{ kind: 'form.sent', about: ['form', 'entry'], id },
    });
    if (!noCampaigns) {
      const types = typesOf(published, questions);
      await startCampaigns(transaction, formId, {
        ...{ contactId, once: `entry:${id}` },
        context: {
          entry: { id, form: { id: formId, name }, answers, labels, types, fields: went },
        },
      });
    }
    return contactId;
  }

  /** Tries again what failed for one entry. Gives whether everything went well. */
  async function retry(id: string) {
    const entry = await db
      .selectFrom('formEntries')
      .select(['problem', 'contactId'])
      .where('id', '=', id)
      .executeTakeFirst();
    let good = true;
    if (entry?.problem === 'failed' && !entry.contactId) {
      await give(id).catch(async (error) => {
        good = false;
        await failed(id, error);
      });
    }
    return (await actions.run(id)) && good;
  }

  /** The command `form:entry:retry`. An entry of the last minute can still be busy. */
  async function retryAll(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
    const { rows } = await sql<{ id: string }>`
      select form_entries.id from form_entries join forms on forms.id = form_id
      where spam is null and forms.deleted_at is null
        and form_entries.created_at < now() - interval '1 minute' and (
        (problem = 'failed' and form_entries.created_at > now() - ${retryDays} * interval '1 day')
        or form_entries.id in (
          select entry_id from form_entry_actions
          where ${isOpen} and added_at < now() - interval '1 minute'
            and added_at > now() - ${retryDays} * interval '1 day'
        )
      ) order by form_entries.id`.execute(db);
    let failures = 0;
    let tried = 0;
    for (const { id } of rows) {
      if (signal.aborted) {
        break;
      }
      tried++;
      if (!(await retry(id))) {
        failures++;
      }
    }
    if (signal.aborted) {
      log.log('Stopped. The next time goes on from here.');
    } else if (!tried) {
      log.log('There was nothing to try again.');
    } else {
      log.log(`${tried - failures} of ${tried} entries went well now.`);
    }
    if (failures) {
      log.error(`${failures} entries failed again. The next time tries them again.`);
    }
    return !failures;
  }

  /** Someone said that it is not spam, so it is an entry like all others now. */
  async function release(
    transaction: Kysely<Database>,
    id: string,
    { startsCampaigns, endsSpam }: z.infer<typeof NotSpam>,
  ) {
    if (endsSpam) {
      await endSpam(transaction, id);
    }
    if (!startsCampaigns) {
      await transaction
        .updateTable('formEntries')
        .set({ noCampaigns: true })
        .where('id', '=', id)
        .execute();
    }
    const entry = await transaction
      .selectFrom('formEntries')
      .innerJoin('forms', 'forms.id', 'formId')
      .select('published')
      .where('formEntries.id', '=', id)
      .executeTakeFirst();
    if (entry?.published) {
      await actions.plan(transaction, id, entry.published);
    }
  }

  return { save, keep, giveNow, follow, handle, release, retry, retryAll, countAgain: counts.add };
}

/** What each answer of a form is, for a campaign that goes on when the form has other questions. */
export function typesOf({ blocks }: FormContent, questions: PluginQuestions) {
  const baseOf: BaseOf = (question) => questions.baseOf(question);
  const kinds = new Map(entrySubjects(blocks, baseOf, []).map(({ on, kind }) => [on, kind]));
  return Object.fromEntries(
    questionsIn(blocks).map((question) => [
      question.name,
      {
        type: question.type === 'plugin' ? baseOf(question) : answerType(question),
        kind: kinds.get(`entry:${question.name}`),
        ...(question.type === 'country' && { country: true as const }),
      },
    ]),
  );
}

/** An answer as people read it. */
export interface ShownAnswer {
  name: string;
  /** Nothing when the question is not in the form any more. */
  title: string | null;
  type: FieldType;
  /** Nothing when this person may not see it. */
  value: FieldValue | null;
  label?: string | string[];
  consent?: Consent;
  /** Whether the value is the code of a country, which has a name in every language. */
  country?: boolean;
  /** Whether the contact did not get it. */
  notKept: boolean;
  /** Why, when it is about who someone is. Otherwise, the contact field could not take it. */
  whyNotKept?: WhyNot;
}

type Entry = Pick<Database['formEntries'], 'answers' | 'labels' | 'consents' | 'fields'> & {
  notKept: string[];
  whyNotKept?: Record<string, WhyNot>;
  published: FormContent | null;
};

/** The contact fields whose answers this person may see, or nothing when that is all of them. */
export async function openFields(db: Kysely<Database>, user: Pick<User, 'may'>) {
  if (maySeeSensitive(user)) {
    return;
  }
  // A deleted field can still come back, so its answers stay hidden if it was sensitive.
  const custom = await db
    .selectFrom('contactFields')
    .select('name')
    .where('sensitive', '=', false)
    .execute();
  return [...standardFields, ...custom].map(({ name }) => name);
}

/** The answers in the order of the form, and then those of questions that are gone. */
export function showAnswers(entry: Entry, open: string[] | undefined): ShownAnswer[] {
  const { answers, labels, consents, fields, notKept, whyNotKept = {}, published } = entry;
  const questions = questionsIn(published?.blocks ?? []);
  const known = new Map(questions.map((question) => [question.name, question]));
  const names = [...known.keys(), ...Object.keys(answers).filter((name) => !known.has(name))];
  return names.flatMap((name) => {
    const value = answers[name];
    if (value === undefined) {
      return [];
    }
    const question = known.get(name);
    const isHidden = open && fields[name] !== undefined && !open.includes(fields[name]);
    return {
      ...{ name, title: question?.title ?? null, notKept: notKept.includes(name) },
      ...(whyNotKept[name] && { whyNotKept: whyNotKept[name] }),
      type: (question && answerType(question)) ?? typeOf(value),
      value: isHidden ? null : value,
      ...(!isHidden && {
        ...(labels[name] !== undefined && { label: labels[name] }),
        ...(consents[name] && { consent: consents[name] }),
        ...(question?.type === 'country' && { country: true }),
      }),
    };
  });
}

/** What an answer looks like, for a question that is gone or that is from a plugin. */
const typeOf = (value: FieldValue): FieldType =>
  typeof value === 'number'
    ? 'number'
    : typeof value === 'boolean'
      ? 'yes-no'
      : Array.isArray(value)
        ? 'choices'
        : 'long-text';

const Form = z.object({ id: z.uuid() });
const OneEntry = Form.extend({ entry: z.uuid() });
const Name = z.string().max(60);
const pageSize = 50;
const Search = z.object({
  query: Words(200).default(''),
  spam: z.boolean().default(false),
  /** The days, in the time zone of Vocator. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /**
   * By the name of the question. It is the value of an option, or `yes` or `no`. Of several
   * checkboxes, one of them is enough.
   */
  answers: z.record(Name, z.string().max(200)).default({}),
  /** Only the ones where something went wrong. */
  failed: z.boolean().default(false),
  down: z.boolean().default(true),
  page: z.int().min(1).max(1_000_000).default(1),
});
const Title = Words(500).pipe(z.string().trim().min(1));
const Export = Search.omit({ page: true }).extend({
  /** `sent`, `contact`, `page`, `address`, `utm:` with a name, or `answer:` with the name of a question. */
  columns: z
    .array(z.object({ id: z.string().max(100), title: Title }))
    .min(1)
    .max(500),
  yes: Title.default('Yes'),
  no: Title.default('No'),
});
/** Nothing keeps the entries for good. */
const Keep = z.object({ days: z.int().min(1).max(3650).nullable() });

/** Why something went wrong with an entry, or with one of its actions. */
const wentWrong = sql<SqlBool>`(problem is not null or exists (
  select from form_entry_actions where entry_id = form_entries.id and status = 'failed'
))`;
/** Nobody works on the entries of a form that is in the bin. */
const hasForm = sql<SqlBool>`exists (
  select from forms where forms.id = form_id and forms.deleted_at is null
)`;
/** How many entries an export reads at once. */
const batch = 500;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  work: EntryWork;
  confirmChanges: RequestHandler;
  timeZone: () => Promise<string>;
}

/** The routes of what people sent, at `/auth/api/forms/<id>/entries`. */
export function entriesRouter({ db, allow, work, confirmChanges, timeZone }: Options) {
  const router = Router();

  const columns = [
    ...(['formEntries.id', 'formEntries.createdAt', 'answers', 'labels', 'consents'] as const),
    ...([
      'formEntries.fields',
      'notKept',
      'whyNotKept',
      'problem',
      'spam',
      'address',
      'page',
      'utm',
      'app',
    ] as const),
  ] as const;

  /** The contacts that this person may open, by their ID. */
  async function contactsOf(user: User, ids: (string | null)[]) {
    const wanted = ids.filter((id) => id !== null);
    if (!wanted.length || !user.may('contacts.view')) {
      return new Map<string, string>();
    }
    const contacts = await db
      .selectFrom('contacts')
      .select(['id', 'firstName', 'lastName', 'email', 'externalId'])
      .where('id', 'in', wanted)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .execute();
    return new Map(contacts.map((contact) => [contact.id, titleOf(contact)]));
  }

  /** The entries of a form that fit what someone looks for. */
  async function matching(
    id: string,
    published: FormContent | null,
    open: string[] | undefined,
    { query, spam, from, to, answers, failed }: Omit<z.infer<typeof Search>, 'page' | 'down'>,
  ) {
    /** Searching in an answer that someone may not see would tell what is in it. */
    const mayRead = (name: ReturnType<typeof sql>) =>
      open
        ? sql<SqlBool>`(not fields ? ${name} or fields ->> ${name} = any(${open}::text[]))`
        : sql<SqlBool>`true`;
    const words = `%${query.trim().replace(/[\\%_]/g, '\\$&')}%`;
    const zone = await timeZone();
    let found = db
      .selectFrom('formEntries')
      .where('formId', '=', id)
      .where('spam', spam ? 'is not' : 'is', null)
      .$if(failed, (all) => all.where(wentWrong))
      .$if(Boolean(query.trim()), (all) =>
        all.where(sql<SqlBool>`exists (
          select from (
            select * from jsonb_each_text(answers) union all select * from jsonb_each_text(labels)
          ) as said (name, words)
          where words ilike ${words} and ${mayRead(sql`said.name`)}
        )`),
      )
      .$if(from !== undefined, (all) =>
        all.where(sql<SqlBool>`created_at >= ${from}::date::timestamp at time zone ${zone}`),
      )
      .$if(to !== undefined, (all) =>
        all.where(sql<SqlBool>`created_at < (${to}::date + 1)::timestamp at time zone ${zone}`),
      );
    const questions = questionsIn(published?.blocks ?? []);
    for (const [name, value] of Object.entries(answers)) {
      const question = questions.find((question) => question.name === name);
      const isBox = question && answerType(question) === 'yes-no';
      const one = JSON.stringify(isBox ? value === 'yes' : value);
      found = found.where(
        sql<SqlBool>`answers -> ${name}::text @> ${one}::jsonb and ${mayRead(sql`${name}::text`)}`,
      );
    }
    return found;
  }

  // A POST, because what someone looks for can be a name, and that belongs in no address or log.
  router.post(
    '/:id/entries/search',
    allow('entries.view'),
    async ({ user, params, body }, response) => {
      const { id } = Form.parse(params);
      const { down, page, ...search } = Search.parse(body);
      const form = await db
        .selectFrom('forms')
        .select(['name', 'published', 'keepDays'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!form) {
        throw noForm();
      }
      const open = await openFields(db, user);
      const found = await matching(id, form.published, open, search);
      const order = down ? 'desc' : 'asc';
      const entries = await found
        .select(columns)
        .select(['contactId', wentWrong.as('failed')])
        .orderBy('createdAt', order)
        .orderBy('id', order)
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute();
      const { total } = await found
        .select((row) => row.fn.countAll<string>().as('total'))
        .executeTakeFirstOrThrow();
      const counts = await db
        .selectFrom('formEntries')
        .select((row) => row.fn.countAll<string>().filterWhere('spam', 'is', null).as('entries'))
        .select((row) => row.fn.countAll<string>().filterWhere('spam', 'is not', null).as('spam'))
        .where('formId', '=', id)
        .executeTakeFirstOrThrow();
      const contacts = await contactsOf(
        user,
        entries.map(({ contactId }) => contactId),
      );
      response.json({
        form: { id, name: form.name, keepDays: form.keepDays },
        questions: await questionsOf(id, form.published),
        entries: entries.map((entry) => ({
          ...{ id: entry.id, createdAt: entry.createdAt, spam: entry.spam, address: entry.address },
          failed: entry.failed,
          answers: showAnswers({ ...entry, published: form.published }, open),
          ...contactOf(entry.contactId, contacts),
        })),
        ...{ total: Number(total), pageSize },
        counts: { entries: Number(counts.entries), spam: Number(counts.spam) },
      });
    },
  );

  /** Downloads the entries that someone sees in the list, as a CSV file. No copy of it stays here. */
  router.post(
    '/:id/entries/export',
    allow('entries.export'),
    confirmChanges,
    async ({ user, params, body, ip }, response) => {
      const { id } = Form.parse(params);
      const { down, columns: asked, yes, no, ...search } = Export.parse(body);
      const form = await db
        .selectFrom('forms')
        .select(['name', 'published'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!form) {
        throw noForm();
      }
      const open = await openFields(db, user);
      const order = down ? 'desc' : 'asc';
      const ids = (
        await (
          await matching(id, form.published, open, search)
        )
          .select('id')
          .orderBy('createdAt', order)
          .orderBy('id', order)
          .execute()
      ).map(({ id }) => id);
      if (!ids.length) {
        throw fail(400, 'There are no entries to export.', 'no-entries');
      }
      // Before the first entry goes out, so it is also there when someone stops halfway.
      await record(db, {
        ...{
          kind: 'entry.exported',
          userId: user.id,
          address: ip,
          subject: { id, name: form.name },
        },
        details: { entries: ids.length },
      });
      const file = csv(
        { yes, no },
        await timeZone(),
      )({
        columns: asked.map((column) => ({
          ...column,
          type: column.id === 'sent' ? ('date-time' as const) : ('text' as const),
        })),
        rows: rowsOf(user, form.published, { form: { id, name: form.name }, ids, open, asked }),
      });
      await send(response, file, 'text/csv; charset=utf-8');
    },
  );

  /** Reads the entries in parts. The timelines of the contacts say it before the answers go out. */
  async function* rowsOf(
    user: User,
    published: FormContent | null,
    about: {
      form: { id: string; name: string };
      ids: string[];
      open: string[] | undefined;
      asked: { id: string }[];
    },
  ) {
    const { form, ids, open, asked } = about;
    /** Someone who sent the form more than once gets one event. */
    const told = new Set<string>();
    for (let at = 0; at < ids.length; at += batch) {
      const part = ids.slice(at, at + batch);
      const entries = await db.transaction().execute(async (transaction) => {
        const entries = await transaction
          .selectFrom('formEntries')
          .select(columns)
          .select('contactId')
          .where('id', 'in', part)
          .orderBy('id')
          .forKeyShare()
          .execute();
        const events = entries.flatMap(({ contactId }) => {
          if (!contactId || told.has(contactId)) {
            return [];
          }
          told.add(contactId);
          return [{ contactId, details: { exported: ids.length, form } }];
        });
        await addEvents(transaction, events, { kind: 'contact.exported', userId: user.id });
        return new Map(entries.map((entry) => [entry.id, entry]));
      });
      const contacts = await contactsOf(
        user,
        [...entries.values()].map(({ contactId }) => contactId),
      );
      for (const id of part) {
        const entry = entries.get(id);
        if (!entry) {
          continue;
        }
        const answers = new Map(
          showAnswers({ ...entry, published }, open).map((answer) => [answer.name, answer]),
        );
        yield asked.map(({ id: column }) => {
          if (column === 'sent') {
            return `${entry.createdAt.toISOString().slice(0, 19)}Z`;
          }
          if (column === 'contact') {
            return contacts.get(entry.contactId ?? '') ?? null;
          }
          if (column === 'page') {
            return entry.page;
          }
          if (column === 'address') {
            return entry.address;
          }
          if (column.startsWith('utm:')) {
            return entry.utm[column.slice(4)] ?? null;
          }
          const answer = answers.get(column.replace(/^answer:/, ''));
          return answer?.value === null ? null : (answer?.label ?? answer?.value ?? null);
        });
      }
    }
  }

  /** How long the entries stay. The command `form:entry:clean-up` deletes them after that. */
  router.put('/:id/entries/keep', allow('entries.delete'), async (request, response) => {
    const { id } = Form.parse(request.params);
    const { days } = Keep.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const form = await transaction
        .selectFrom('forms')
        .select('keepDays')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!form) {
        throw noForm();
      }
      if (form.keepDays === days) {
        return;
      }
      await transaction.updateTable('forms').set({ keepDays: days }).where('id', '=', id).execute();
      await write(transaction, request, 'entry.kept', id, { days });
    });
    response.json({ days });
  });

  /** For the columns and the filter. Questions that are gone come last, by their name. */
  async function questionsOf(id: string, published: FormContent | null) {
    const questions: {
      name: string;
      title: string | null;
      type: FieldType | null;
      options?: Option[];
    }[] = questionsIn(published?.blocks ?? []).map((question) => ({
      ...{ name: question.name, title: question.title, type: answerType(question) ?? null },
      ...(hasOptions(question) && { options: question.options }),
    }));
    const { rows } = await sql<{ name: string }>`
      select distinct jsonb_object_keys(answers) as name from form_entries
      where form_id = ${id} order by name`.execute(db);
    const known = new Set(questions.map(({ name }) => name));
    for (const { name } of rows) {
      if (!known.has(name)) {
        questions.push({ name, title: null, type: null });
      }
    }
    return questions;
  }

  router.get('/:id/entries/:entry', allow('entries.view'), async ({ user, params }, response) => {
    const { id, entry: entryId } = OneEntry.parse(params);
    const entry = await db
      .selectFrom('formEntries')
      .innerJoin('forms', 'forms.id', 'formId')
      .select(columns)
      .select(['contactId', 'forms.name as formName', 'published'])
      .where('formEntries.id', '=', entryId)
      .where('forms.deletedAt', 'is', null)
      .where('formId', '=', id)
      .executeTakeFirst();
    if (!entry) {
      throw noEntry();
    }
    const { createdAt, spam, address, page, utm, app, problem, contactId, formName } = entry;
    const actions = await db
      .selectFrom('formEntryActions')
      .select(['actionId as id', 'action', 'status', 'problem'])
      .where('entryId', '=', entryId)
      .orderBy('position')
      .execute();
    response.json({
      ...{ id: entryId, createdAt, spam, address, page, utm, app, problem },
      ...(spam && { campaigns: await campaignsFor(db, id, entryId) }),
      form: { id, name: formName },
      actions: await withNames(actions),
      answers: showAnswers(entry, await openFields(db, user)),
      ...contactOf(contactId, await contactsOf(user, [contactId])),
    });
  });

  /** The actions with the names of what they are about. What is gone has no name. */
  async function withNames<Row extends { action: FormAction }>(rows: Row[]) {
    const names = await namesIn(
      db,
      rows.map(({ action }) => action),
    );
    return rows.map((row) => ({ ...row, about: names.get(aboutOf(row.action) ?? '') ?? null }));
  }

  /** The same as the command `form:entry:retry`, for one entry. */
  router.post('/:id/entries/:entry/retry', allow('entries.edit'), async ({ params }, response) => {
    const { id, entry } = OneEntry.parse(params);
    const found = await db
      .selectFrom('formEntries')
      .select('id')
      .where('id', '=', entry)
      .where('formId', '=', id)
      .where(hasForm)
      .where('spam', 'is', null)
      .executeTakeFirst();
    if (!found) {
      throw noEntry();
    }
    response.json({ good: await work.retry(entry) });
  });

  /** Then it is an entry like all others, so it goes to a contact now, and its actions run. */
  router.post('/:id/entries/:entry/not-spam', allow('entries.edit'), async (request, response) => {
    const { id, entry } = OneEntry.parse(request.params);
    const choices = NotSpam.parse(request.body ?? {});
    const { createdAt } = await db.transaction().execute(async (transaction) => {
      const changed = await transaction
        .updateTable('formEntries')
        .set({ spam: null })
        .where('id', '=', entry)
        .where('formId', '=', id)
        .where(hasForm)
        .where('spam', 'is not', null)
        .returning('createdAt')
        .executeTakeFirst();
      if (!changed) {
        throw noEntry();
      }
      await work.release(transaction, entry, choices);
      await write(transaction, request, 'entry.not-spam', id);
      return changed;
    });
    await work.countAgain(id, { sent: 1, spam: -1 }, createdAt);
    await work.handle(entry);
    response.json({ id: entry });
  });

  router.delete('/:id/entries/:entry', allow('entries.delete'), async (request, response) => {
    const { id, entry } = OneEntry.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const deleted = await transaction
        .deleteFrom('formEntries')
        .where('id', '=', entry)
        .where('formId', '=', id)
        .where(hasForm)
        .returning('contactId')
        .executeTakeFirst();
      if (deleted) {
        await forgetAnonymous(transaction, [deleted.contactId]);
        await write(transaction, request, 'entry.deleted', id);
      }
    });
    response.json({ id: entry });
  });

  return router;
}

/** What there is to choose in campaigns when an entry turns out not to be spam. */
async function campaignsFor(db: Kysely<Database>, form: string, entry: string) {
  const { rows } = await sql<{ starts: boolean; hasRun: boolean }>`
    select exists (
      select from campaigns join campaign_versions on campaign_versions.id =
        case when planned_for <= now() then planned_version else live_version end
      where content #>> '{start,form}' = ${form} and (ends_at is null or ends_at > now())
    ) as starts, (
      exists (select from campaign_runs where entry_id = ${entry} and ended_at is null)
      or exists (select from campaign_kept_starts where entry_id = ${entry})
    ) as has_run`.execute(db);
  return sure(rows[0]);
}

/** Only who may see the contact gets the name and the ID. Others know that there is one. */
const contactOf = (id: string | null, contacts: Map<string, string>) => ({
  hasContact: id !== null,
  contact: id !== null && contacts.has(id) ? { id, name: sure(contacts.get(id)) } : null,
});

/** With the name of the form, and without whose entry it was, because this log stays. */
async function write(db: Kysely<Database>, request: Request, kind: Kind, id: string, details = {}) {
  const { name } = await db
    .selectFrom('forms')
    .select('name')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const about = { kind, userId: request.user.id, subject: { id, name }, address: request.ip };
  await record(db, { ...about, details });
}

/** The names of the segments, colleagues and emails that actions are about. */
export async function namesIn(db: Kysely<Database>, actions: FormAction[]) {
  const ids = actions.flatMap((action) => aboutOf(action) ?? []);
  if (!ids.length) {
    return new Map<string, string>();
  }
  const { rows } = await sql<{ id: string; name: string }>`
    select id, name from segments
      where id = any(${ids}::uuid[]) and deleted_at is null
    union all select id, name from users where id = any(${ids}::uuid[])
    union all select id, name from emails
      where id = any(${ids}::uuid[]) and deleted_at is null`.execute(db);
  return new Map(rows.map(({ id, name }) => [id, name]));
}

/** How long suspected spam stays, in days. */
const spamDays = 30;

/** The command `form:entry:clean-up`. It works in parts, so nobody waits long for it. */
export async function cleanUpEntries(
  db: Kysely<Database>,
  signal: AbortSignal,
  log: Pick<Console, 'log'>,
) {
  let total = 0;
  for (;;) {
    if (signal.aborted) {
      break;
    }
    const rows = await db.transaction().execute(async (transaction) => {
      const { rows } = await sql<{ contactId: string | null }>`
        delete from form_entries where id in (
          select form_entries.id from form_entries join forms on forms.id = form_id
          where form_entries.created_at < now() - interval '1 day' * case
            when spam is null then keep_days else least(keep_days, ${spamDays}::int) end
          limit 1000
        ) returning contact_id`.execute(transaction);
      await forgetAnonymous(
        transaction,
        rows.map(({ contactId }) => contactId),
      );
      return rows;
    });
    total += rows.length;
    if (rows.length < 1000) {
      break;
    }
  }
  if (signal.aborted) {
    log.log('Stopped. The next time goes on from here.');
  }
  log.log(total ? `Deleted ${total} entries.` : 'There was nothing to delete.');
}

const noForm = () => fail(404, 'This form does not exist.', 'no-form');
const noEntry = () => fail(404, 'This entry does not exist.', 'no-entry');
