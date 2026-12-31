import { sql, type Generated, type Kysely } from 'kysely';

import { emails } from '@vocator/emails';
import type { Database, FormActionRun, User } from '@vocator/plugin-kit/server';

import { addChange, addTagsTo, removeTagsFrom } from './contacts.ts';
import { entryAddress } from './entry-values.ts';
import { fail } from './errors.ts';
import type { FieldValue } from './field-types.ts';
import { questionsIn, type FormAction, type FormContent } from './form-content.ts';
import { openFields, showAnswers, type ShownAnswer } from './form-entries.ts';
import type { FormProblem } from './form-problems.ts';
import type { Mail } from './mail.ts';
import { isOpen } from './open-actions.ts';
import { isStoppedByTest } from './outgoing.ts';
import { findUser, notAllowed } from './permissions.ts';
import { sensitiveSegments } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { goneScores, isFinished, toPoints } from './score-changes.ts';
import { changeWithLine } from './score-points.ts';
import { segmentToFill } from './segment-import.ts';
import { chooseByHand } from './segments.ts';
import type { Sending } from './sending.ts';
import { sure } from './sure.ts';

/**
 * What Vocator does after someone sent a form. Each action of an entry has a row, from the moment that
 * the entry is saved, so nothing gets lost when Vocator stops. The actions run right away. The command
 * `form:entry:retry` tries again what failed.
 */

export type ActionStatus = 'waiting' | 'running' | 'done' | 'failed' | 'skipped';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    formEntryActions: {
      entryId: string;
      actionId: string;
      position: number;
      action: FormAction;
      status: Generated<ActionStatus>;
      /** A code that the screens have words for. */
      problem: string | null;
      addedAt: Generated<Date>;
      ranAt: Date | null;
    };
  }
}

interface About {
  form: { id: string; name: string };
  entry: { id: string; createdAt: Date };
  contactId: string | null;
}

interface ActionKind {
  /** Without a contact, there is nothing to do. */
  needsContact: boolean;
  /** Also for an anonymous contact, who gets no emails and is in no segment. */
  takesAnonymous?: boolean;
  /** The visitor waits for it, so it only works in the database. */
  quick: boolean;
  /**
   * It only sends an email, so it gets no transaction. That would keep a connection busy until the mail
   * server answers, while sending needs more of them.
   */
  sends?: boolean;
  /** Gets a transaction, unless it `sends`. An error undoes all of it. */
  run(db: Kysely<Database>, about: About, action: FormAction): Promise<unknown>;
}

/** A field that someone fills in for an action of a plugin. */
export interface PluginActionField {
  key: string;
  required: boolean;
}

interface PluginAction {
  permission?: string;
  needsContact: boolean;
  fields: PluginActionField[];
  run: FormActionRun;
}

interface Tools {
  db: Kysely<Database>;
  mail: Mail;
  sending: Sending;
  publicUrl: string;
  rules: PluginRules;
  timeZone: (from?: Kysely<Database>) => Promise<string>;
}

export type FormActions = ReturnType<typeof createFormActions>;

export function createFormActions({ db, mail, sending, publicUrl, rules, timeZone }: Tools) {
  const plugins = new Map<string, PluginAction>();
  const pluginOf = (action: FormAction) =>
    action.type === 'plugin' ? plugins.get(`${action.plugin}/${action.action}`) : undefined;

  const kinds: {
    [Type in Exclude<FormAction['type'], 'plugin'>]: Omit<ActionKind, 'run'> & {
      run(
        db: Kysely<Database>,
        about: About,
        action: Extract<FormAction, { type: Type }>,
      ): Promise<unknown>;
    };
  } = {
    tags: {
      ...{ needsContact: true, takesAnonymous: true, quick: true },
      async run(db, { form, entry, contactId }, { add, remove }) {
        const removedTags = await removeTagsFrom(db, sure(contactId), remove);
        const addedTags = await addTagsTo(db, sure(contactId), add);
        if (!addedTags.length && !removedTags.length) {
          return;
        }
        await db
          .updateTable('contacts')
          .set({ changedAt: sql`now()` })
          .where('id', '=', sure(contactId))
          .execute();
        const why = { form: { ...form, entry: entry.id } };
        await addChange(db, sure(contactId), { addedTags, removedTags }, undefined, why);
      },
    },
    segment: {
      ...{ needsContact: true, quick: true },
      async run(db, { form, entry, contactId }, { segment: id, way }) {
        // An update that runs now would otherwise not see it, and turn it back.
        const segment =
          id &&
          (await db
            .selectFrom('segments')
            .select(['id', 'name'])
            .where('id', '=', id)
            .where('deletedAt', 'is', null)
            .forUpdate()
            .executeTakeFirst());
        if (!segment) {
          throw fail(404, 'This segment does not exist.', 'no-segment');
        }
        // What a colleague or an app chose for this person stays.
        const chosen = await db
          .selectFrom('segmentChoices')
          .select('included')
          .where('segmentId', '=', id)
          .where('contactId', '=', sure(contactId))
          .where((where) =>
            where.or([where('chosenBy', 'is not', null), where('chosenApp', 'is not', null)]),
          )
          .executeTakeFirst();
        if (chosen) {
          return;
        }
        await chooseByHand(
          db,
          { ...segment, sensitive: await sensitiveSegments(db, rules) },
          sure(contactId),
          way,
          { form: { ...form, entry: entry.id } },
        );
      },
    },
    score: {
      ...{ needsContact: true, quick: true },
      async run(db, { entry, contactId }, { changes }) {
        if (
          (await goneScores(db, changes)).length === new Set(changes.map((one) => one.score)).size
        ) {
          throw fail(404, 'These scores do not exist.', 'no-score');
        }
        await changeWithLine(
          db,
          sure(contactId),
          toPoints(changes),
          { kind: 'form.sent', about: ['form', 'entry'], id: entry.id },
          await timeZone(db),
        );
      },
    },
    colleague: {
      ...{ needsContact: false, quick: false, sends: true },
      async run(db, { form, entry }, { user: id, answers, language }) {
        const user = id && (await findUser(db, id));
        // The email is about an entry, so it only goes to someone who may see those.
        if (!user || !user.may('entries.view')) {
          throw fail(404, 'Nobody can get this email.', 'no-colleague');
        }
        if (!(await mail.canSend())) {
          throw fail(409, 'There is no mail server.', 'no-mail');
        }
        const shown = answers ? await answersFor(db, entry.id) : [];
        const email = await emails(language).formSent({
          ...{ name: user.name, form: form.name, at: entry.createdAt, timeZone: await timeZone() },
          answers: shown.map((answer) => ({
            name: answer.title ?? answer.name,
            value: wordsOf(answer, language),
          })),
          link: `${publicUrl}/auth/forms/${form.id}/entries/${entry.id}`,
        });
        const { isHeld } = await mail.send({ to: user.email, ...email });
        if (isHeld) {
          throw heldByTest();
        }
      },
    },
    person: {
      ...{ needsContact: true, quick: false, sends: true },
      async run(db, { form, entry, contactId }, { id: actionId, email: emailId }) {
        const email =
          emailId &&
          (await db
            .selectFrom('emails')
            .select('publishedRevision')
            .where('id', '=', emailId)
            .where('deletedAt', 'is', null)
            .executeTakeFirst());
        if (!email) {
          throw fail(404, 'This email does not exist.', 'no-email');
        }
        if (!email.publishedRevision) {
          throw fail(409, 'Publish this email first.', 'not-published');
        }
        if (!(await mail.canSend())) {
          throw fail(409, 'There is no mail server.', 'no-mail');
        }
        const address = await entryAddress(db, entry.id);
        if (!address) {
          throw fail(400, 'The entry has no email address.', 'no-address');
        }
        const { status, problem } = await sending.send({
          ...{
            contactId: sure(contactId),
            emailId,
            address,
            once: `entry:${entry.id}:${actionId}`,
          },
          source: { type: 'form', ...form, entry: entry.id },
        });
        // One that waits is for `email:send`, which goes on trying.
        if (status === 'failed') {
          throw fail(400, 'The email was refused.', 'not-sent');
        }
        if (problem === 'test-mode') {
          throw heldByTest();
        }
        if (status === 'held') {
          throw fail(409, 'The email was held back.', 'held');
        }
      },
    },
  };

  function kindOf(action: FormAction): ActionKind | undefined {
    if (action.type !== 'plugin') {
      return kinds[action.type] as ActionKind;
    }
    const plugin = pluginOf(action);
    return (
      plugin && {
        ...{ needsContact: plugin.needsContact, quick: false },
        run: async (db, about) => {
          const { entry, form, contactId } = about;
          const shown = await answersFor(db, entry.id);
          await plugin.run(db, {
            ...{ form, entry, contactId, settings: action.settings },
            answers: Object.fromEntries(shown.map(({ name, value }) => [name, sure(value)])),
          });
          if (!contactId) {
            return;
          }
          // So the timeline also says which form it was, for what the plugin added there just now.
          const why = JSON.stringify({ form: { ...form, entry: entry.id } });
          await sql`
            update contact_events set details = details || ${why}::jsonb
            where contact_id = ${contactId} and xmin = pg_current_xact_id()::xid
              and starts_with(kind, ${`${action.plugin}:`})`.execute(db);
        },
      }
    );
  }

  /** Does what still has to happen for an entry. Two that do this at the same time share the work. */
  async function run(entryId: string, which?: 'quick' | 'slow') {
    const entry = await db
      .selectFrom('formEntries')
      .innerJoin('forms', 'forms.id', 'formId')
      .leftJoin('contacts', 'contacts.id', 'contactId')
      .select(['formEntries.id', 'formEntries.createdAt', 'contactId', 'known'])
      .select(['problem', 'spam'])
      .select(['forms.id as formId', 'forms.name'])
      .where('formEntries.id', '=', entryId)
      .where('forms.deletedAt', 'is', null)
      .executeTakeFirst();
    if (!entry || entry.spam) {
      return true;
    }
    const { id, createdAt, problem, formId, name } = entry;
    const rows = await db
      .selectFrom('formEntryActions')
      .select(['actionId', 'action'])
      .where('entryId', '=', id)
      .where(isOpen)
      .orderBy('position')
      .execute();
    let good = true;
    for (const { actionId, action } of rows) {
      const kind = kindOf(action);
      // A plugin only gets people whom Vocator knows.
      const contactId = entry.known || kind?.takesAnonymous ? entry.contactId : null;
      const about = { form: { id: formId, name }, entry: { id, createdAt }, contactId };
      if (which && (which === 'quick') !== Boolean(kind?.quick)) {
        continue;
      }
      // The contact can still come, when that is tried again.
      if (kind?.needsContact && !contactId && problem === 'failed') {
        continue;
      }
      if (!(await claim(id, actionId))) {
        continue;
      }
      const end = (db: Kysely<Database>, status: ActionStatus, problem: string | null = null) =>
        db
          .updateTable('formEntryActions')
          .set({ status, problem })
          .where('entryId', '=', id)
          .where('actionId', '=', actionId)
          .execute();
      if (kind?.needsContact && !contactId) {
        await end(db, 'skipped', entry.contactId ? 'anonymous' : 'no-contact');
        continue;
      }
      try {
        if (!kind) {
          throw fail(404, 'The plugin of this action is not there.', 'no-plugin');
        }
        if (kind.sends) {
          await kind.run(db, about, action);
          await end(db, 'done');
        } else {
          await db.transaction().execute(async (transaction) => {
            await kind.run(transaction, about, action);
            await end(transaction, 'done');
          });
        }
      } catch (error) {
        const { code = '' } = isStoppedByTest(error) ? heldByTest() : (error as { code?: string });
        if (final.includes(code)) {
          await end(db, 'skipped', code);
          continue;
        }
        good = false;
        const isKnown = canChange.includes(code);
        if (!isKnown) {
          console.error(`An action after the entry ${id} failed.`, error);
        }
        await end(db, 'failed', isKnown ? code : 'failed');
      }
    }
    return good;
  }

  /** So nothing happens twice. When Vocator stopped halfway, it is open again after ten minutes. */
  const claim = async (entryId: string, actionId: string) =>
    Boolean(
      await db
        .updateTable('formEntryActions')
        .set({ status: 'running', ranAt: sql<Date>`clock_timestamp()` })
        .where('entryId', '=', entryId)
        .where('actionId', '=', actionId)
        .where(isOpen)
        .returning('actionId')
        .executeTakeFirst(),
    );

  return {
    add: (plugin: string, key: string, action: PluginAction) =>
      void plugins.set(`${plugin}/${key}`, action),

    /** Writes down what has to happen for an entry. Give it the transaction of the entry. */
    async plan(db: Kysely<Database>, entryId: string, { actions = [] }: FormContent) {
      if (!actions.length) {
        return;
      }
      await db
        .insertInto('formEntryActions')
        .values(
          actions.map((action, position) => ({
            ...{ entryId, actionId: action.id, position, action: JSON.stringify(action) as never },
          })),
        )
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    },
    run,

    /** What someone still has to fill in, and what is gone since they chose it. */
    async findProblems(db: Kysely<Database>, content: FormContent) {
      const problems: FormProblem[] = [];
      for (const action of content.actions ?? []) {
        const at = `action-${action.id}`;
        const problem = await problemOf(db, action, content);
        if (problem) {
          problems.push({ at, problem, ...pluginDetail(action, problem) });
        }
      }
      return problems;
    },

    /** Refuses what is new in this version, when this person may not do that themselves. */
    async check(db: Kysely<Database>, user: User, next: FormContent, last: FormContent | null) {
      const before = new Set((last?.actions ?? []).map((action) => JSON.stringify(action)));
      for (const action of next.actions ?? []) {
        if (before.has(JSON.stringify(action))) {
          continue;
        }
        if (action.type === 'segment') {
          await segmentToFill(db, user, rules, action.segment);
        }
        const permission =
          action.type === 'person'
            ? 'emails.send'
            : action.type === 'score'
              ? 'scores.view'
              : pluginOf(action)?.permission;
        if (permission && !user.may(permission)) {
          throw notAllowed();
        }
      }
    },
  };

  /**
   * What is wrong with an action before the form can go live: not finished, or something in it is
   * gone.
   */
  async function problemOf(db: Kysely<Database>, action: FormAction, { blocks }: FormContent) {
    if (action.type === 'tags') {
      return action.add.length + action.remove.length ? undefined : 'action';
    }
    if (action.type === 'segment') {
      if (!action.segment) {
        return 'action';
      }
      const found = await db
        .selectFrom('segments')
        .select('id')
        .where('id', '=', action.segment)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      return found ? undefined : 'action-gone';
    }
    if (action.type === 'score') {
      if (!isFinished(action.changes)) {
        return 'action';
      }
      return (await goneScores(db, action.changes)).length ? 'action-gone' : undefined;
    }
    if (action.type === 'colleague') {
      if (!action.user) {
        return 'action';
      }
      return (await findUser(db, action.user))?.may('entries.view') ? undefined : 'action-gone';
    }
    if (action.type === 'person') {
      if (!action.email) {
        return 'action';
      }
      const email = await db
        .selectFrom('emails')
        .select('publishedRevision')
        .where('id', '=', action.email)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!email) {
        return 'action-gone';
      }
      if (!email.publishedRevision) {
        return 'action-unpublished';
      }
      return questionsIn(blocks).some(({ field }) => field === 'email')
        ? undefined
        : 'action-address';
    }
    const plugin = pluginOf(action);
    if (!plugin) {
      return 'plugin';
    }
    const isMissing = plugin.fields.some(
      ({ key, required }) => required && !action.settings[key]?.trim(),
    );
    return isMissing ? 'action' : undefined;
  }
}

/** What someone can solve, so trying again helps. */
const canChange = [
  'no-segment',
  'no-colleague',
  'no-mail',
  'no-plugin',
  'no-email',
  'not-published',
];
/** Trying again gives the same. The timeline of the contact says more about the last two. */
const final = ['no-score', 'no-address', 'too-many-replies', 'test-mode', 'not-sent', 'held'];

const heldByTest = () => fail(409, 'Test mode is on, so nothing was sent.', 'test-mode');

const pluginDetail = (action: FormAction, problem: string) =>
  action.type === 'plugin' && problem === 'plugin'
    ? { detail: action.pluginName || action.plugin }
    : {};

/** The answers without those for sensitive contact fields. Emails and plugins never get those. */
async function answersFor(db: Kysely<Database>, entryId: string): Promise<ShownAnswer[]> {
  const entry = await db
    .selectFrom('formEntries')
    .innerJoin('forms', 'forms.id', 'formId')
    .select(['answers', 'labels', 'consents', 'fields', 'notKept', 'whyNotKept', 'published'])
    .where('formEntries.id', '=', entryId)
    .executeTakeFirstOrThrow();
  const open = await openFields(db, { may: () => false });
  return showAnswers(entry, open).filter(({ value }) => value !== null);
}

/** An answer in the words of an email. */
function wordsOf({ value, label, country, type }: ShownAnswer, language: 'en' | 'nl') {
  const plain = (value: FieldValue) => (Array.isArray(value) ? value.join(', ') : String(value));
  if (typeof value === 'boolean') {
    return { en: { yes: 'Yes', no: 'No' }, nl: { yes: 'Ja', no: 'Nee' } }[language][
      value ? 'yes' : 'no'
    ];
  }
  if (country) {
    return new Intl.DisplayNames(language, { type: 'region' }).of(String(value)) ?? '';
  }
  if (type === 'date') {
    return Temporal.PlainDate.from(String(value)).toLocaleString(language, { dateStyle: 'long' });
  }
  if (typeof value === 'number') {
    return value.toLocaleString(language);
  }
  return plain(label ?? sure(value));
}
