import { Router, type Request } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { forgetAnonymous } from './anonymous-contacts.ts';
import { putInBin, type BinKind } from './bin.ts';
import { byPerson } from './by.ts';
import { refuseWhileLive } from './campaign-uses.ts';
import { copyCategories } from './category-links.ts';
import { possibleColleagues } from './colleagues.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import type { FormActions } from './form-actions.ts';
import { FormContent, formLeaves, newForm, picturesIn, questionsIn } from './form-content.ts';
import type { FormCounts } from './form-counts.ts';
import { findFormProblems, type FormProblem } from './form-problems.ts';
import type { PluginQuestions } from './form-questions.ts';
import type { FormLook } from './form-style.ts';
import { countries } from './fuzzy.ts';
import { findPictures, missesFile, sitesOf } from './media-files.ts';
import { findFormUses } from './page-forms.ts';
import type { Maker } from './plugin-blocks.ts';
import { readFormFields } from './read-form-fields.ts';
import { sure } from './sure.ts';
import { defaultTheme, formLookOf } from './themes.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    forms: {
      id: Generated<string>;
      name: string;
      /** What it is for. Only colleagues see it. */
      description: Generated<string>;
      draft: FormContent;
      revision: string;
      /** What visitors get. */
      published: FormContent | null;
      publishedRevision: string | null;
      publishedAt: Date | null;
      /** The look of the theme as it was then. Empty without a theme. */
      publishedLook: ColumnType<FormLook | null, string | null | undefined, string | null>;
      /** Whether it takes entries from HTML that someone wrote. */
      ownHtml: Generated<boolean>;
      /** After how many days its entries are deleted. Empty keeps them. */
      keepDays: number | null;
      /** Since when it is in the bin. */
      deletedAt: ColumnType<Date | null, never, Date | null>;
      createdBy: string | null;
      createdAt: Generated<Date>;
      changedBy: string | null;
      changedAt: Generated<Date>;
    };
  }
}

const Id = z.object({ id: z.uuid() });
const Named = z.object({ name: Words(200).pipe(z.string().trim().min(1)) });
const Description = Words(500).pipe(z.string().trim());
const NewForm = Named.extend({ description: Description.optional() });
const Described = z.object({ description: Description });
const Period = z.object({ days: z.enum(['7', '30', '90']).default('30').transform(Number) });
const Revision = z.string().regex(/^[0-9a-f]{32}$/);
const ofRevision = z.object({ revision: Revision });
/** The same as for the draft of an email. */
const Draft = z.object({
  content: FormContent,
  from: z.array(Revision).min(1).max(100),
  to: Revision,
});

const OwnHtml = z.object({ ownHtml: z.boolean() });

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  questions: PluginQuestions;
  actions: FormActions;
  counts: FormCounts;
  /** Which ones may show the forms. Without any, that is every website. */
  websites: () => Promise<string[]>;
  maker: Maker;
}

/** The routes of forms, at `/auth/api/forms`. */
export function formsRouter(options: Options) {
  const { db, allow, questions, actions, counts, websites, maker } = options;
  const router = Router();

  router.get('/', allow('forms.view'), async ({ user }, response) => {
    const forms = await db
      .selectFrom('forms')
      .leftJoin('users', 'users.id', 'forms.changedBy')
      .select(['forms.id', 'forms.name', 'changedAt', 'publishedAt', 'users.name as changedBy'])
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select(sql<boolean>`published is not null`.as('published'))
      .where('forms.deletedAt', 'is', null)
      .$if(user.may('entries.view'), (query) =>
        query.select(({ selectFrom }) =>
          selectFrom('formEntries')
            .select(sql<number>`count(*)::int`.as('count'))
            .whereRef('formId', '=', 'forms.id')
            .where('spam', 'is', null)
            .as('entries'),
        ),
      )
      .orderBy((row) => row.fn('lower', ['forms.name']))
      .orderBy('forms.id')
      .execute();
    response.json(forms);
  });

  router.post('/', allow('forms.edit'), async (request, response) => {
    const { name, description } = NewForm.parse(request.body);
    const language = request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en';
    const id = await db.transaction().execute(async (transaction) => {
      const draft = { ...newForm(language), ...(await defaultTheme(transaction)) };
      const id = await add(transaction, request, name, draft, { description });
      await write(transaction, request, 'form.made', { id, name });
      return id;
    });
    response.status(201).json({ id });
  });

  // Before the routes with an id. Someone who makes forms does not have to see contacts for this.
  router.get('/fields', allow('forms.view'), async (_request, response) => {
    response.json({ fields: await readFormFields(db), countries });
  });

  /** What an action can be about. Whoever makes a form does not have to see users for this. */
  router.get('/action-choices', allow('forms.edit'), async ({ user }, response) => {
    const names = (table: 'segments' | 'tags') =>
      db
        .selectFrom(table)
        .select(['id', 'name'])
        .orderBy((row) => row.fn('lower', ['name']));
    const tags = user.may('contacts.view') ? await names('tags').execute() : [];
    response.json({
      segments: user.may('segments.view')
        ? await names('segments').where('deletedAt', 'is', null).execute()
        : [],
      tags: tags.map(({ name }) => name),
      colleagues: await possibleColleagues(db),
      scores: user.may('scores.view')
        ? await db.selectFrom('scores').select(['id', 'title as name']).orderBy('id').execute()
        : [],
      // An action always sends the newest version, so a draft is no choice.
      emails: user.may('emails.send')
        ? await db
            .selectFrom('emails')
            .select(['id', 'name'])
            .where('publishedRevision', 'is not', null)
            .where('deletedAt', 'is', null)
            .orderBy((row) => row.fn('lower', ['name']))
            .execute()
        : [],
    });
  });

  /** How many people saw it, started and sent it in the last days. */
  router.get('/:id/results', allow('forms.view'), async ({ params, query }, response) => {
    const { id } = Id.parse(params);
    await check(id);
    response.json(await counts.read(id, Period.parse(query).days));
  });

  router.get('/:id', allow('forms.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const form = await db
      .selectFrom('forms')
      .leftJoin('users', 'users.id', 'forms.changedBy')
      .select(['forms.id', 'forms.name', 'forms.description', 'draft', 'revision'])
      .select(['published', 'publishedRevision', 'publishedAt', 'ownHtml'])
      .select(['changedAt', 'changedBy as changedById', 'users.name as changedBy'])
      .where('forms.id', '=', id)
      .where('forms.deletedAt', 'is', null)
      .executeTakeFirst();
    if (!form) {
      throw noForm();
    }
    response.json({
      ...{ ...form, problems: await problemsOf(db, form.draft) },
      /** Where visitors get it. */
      address: `${maker.publicUrl}/e/forms/${id}`,
      script: `${maker.publicUrl}/e/form.js`,
      /** Which websites may show all forms. Whoever places one has to know, also without the settings. */
      websites: await websites(),
    });
  });

  /** The landing pages and patterns with this form. The names are only for who may see those. */
  router.get('/:id/uses', allow('forms.view'), async ({ params, user }, response) => {
    const { id } = Id.parse(params);
    await check(id);
    const uses = await findFormUses(db, id);
    const shown = uses.filter(({ kind }) => user.may(`${kind}s.view`));
    response.json({ uses: shown, hidden: uses.length - shown.length });
  });

  // The draft saves by itself, so this is not in the activity log.
  router.put('/:id', allow('forms.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { content, from, to } = Draft.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const form = await transaction
        .selectFrom('forms')
        .select(['revision', 'published'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!form) {
        throw noForm();
      }
      if (!from.includes(form.revision)) {
        throw draftChanged();
      }
      if (form.published) {
        checkNames(form.published, content);
      }
      await transaction
        .updateTable('forms')
        .set({ draft: content, revision: to })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
    });
    response.json({ problems: await problemsOf(db, content) });
  });

  router.put('/:id/name', allow('forms.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { name } = Named.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('forms')
        .select('name')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noForm();
      }
      if (old.name === name) {
        return;
      }
      await transaction
        .updateTable('forms')
        .set({ name, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      await write(transaction, request, 'form.renamed', { id, name }, { name: [old.name, name] });
    });
    response.json({ id });
  });

  router.put('/:id/description', allow('forms.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { description } = Described.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('forms')
        .select(['name', 'description'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noForm();
      }
      if (old.description === description) {
        return;
      }
      await transaction.updateTable('forms').set({ description }).where('id', '=', id).execute();
      await write(transaction, request, 'form.described', { id, name: old.name });
    });
    response.json({ description });
  });

  /** Whether it takes entries from other HTML. That counts without publishing again. */
  router.put('/:id/own-html', allow('forms.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { ownHtml } = OwnHtml.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('forms')
        .select(['name', 'ownHtml'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noForm();
      }
      if (old.ownHtml === ownHtml) {
        return;
      }
      await transaction.updateTable('forms').set({ ownHtml }).where('id', '=', id).execute();
      await write(transaction, request, 'form.own-html', { id, name: old.name }, { ownHtml });
    });
    response.json({ ownHtml });
  });

  /** The copy starts as a draft, with what is in the draft of this one. */
  router.post('/:id/copy', allow('forms.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params);
    const { name } = Named.parse(request.body);
    const id = await db.transaction().execute(async (transaction) => {
      const form = await transaction
        .selectFrom('forms')
        .select(['name', 'description', 'draft', 'ownHtml', 'keepDays'])
        .where('id', '=', from)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!form) {
        throw noForm();
      }
      const id = await add(transaction, request, name, form.draft, form);
      await copyCategories(transaction, 'forms', from, id);
      await write(transaction, request, 'form.copied', { id, name }, { from: form.name });
      return id;
    });
    response.status(201).json({ id });
  });

  /** Of two people who publish at the same time, the second hears that nothing is new. */
  router.post('/:id/publish', allow('forms.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision } = ofRevision.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      // Nobody deletes a contact field between the check and the end of this.
      await sql`lock table contact_fields in share mode`.execute(transaction);
      const form = await transaction
        .selectFrom('forms')
        .select(['name', 'draft', 'revision', 'published', 'publishedRevision'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!form) {
        throw noForm();
      }
      if (form.revision !== revision) {
        throw draftChanged();
      }
      if (form.publishedRevision === revision) {
        throw fail(409, 'Nothing changed since you published it.', 'nothing-new');
      }
      if ((await problemsOf(transaction, form.draft)).length) {
        throw fail(400, 'This form is not finished.', 'form-not-finished');
      }
      await actions.check(transaction, request.user, form.draft, form.published);
      const look = form.draft.theme ? await formLookOf(transaction, form.draft) : null;
      await transaction
        .updateTable('forms')
        .set({ published: form.draft, publishedRevision: revision, publishedAt: new Date() })
        .set({ publishedLook: look && JSON.stringify(look) })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .execute();
      await write(transaction, request, 'form.published', { id, name: form.name });
    });
    response.json({ id });
  });

  /** Throws the draft away, and starts again from what visitors get. */
  router.post('/:id/discard', allow('forms.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision } = ofRevision.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const form = await transaction
        .selectFrom('forms')
        .select(['name', 'published', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!form?.published) {
        throw noForm();
      }
      if (form.revision !== revision) {
        throw draftChanged();
      }
      if (form.publishedRevision === revision) {
        return;
      }
      // A new one for both, so an editor that is still open cannot save over it without knowing.
      const next = newRevision();
      await transaction
        .updateTable('forms')
        .set({ draft: form.published, revision: next, publishedRevision: next })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .execute();
      await write(transaction, request, 'form.discarded', { id, name: form.name });
    });
    response.json({ id });
  });

  router.delete('/:id', allow('forms.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      // Nobody can send it any more from here on.
      const form = await transaction
        .selectFrom('forms')
        .select(['name', 'createdBy'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!form) {
        return;
      }
      await refuseWhileLive(transaction, { type: 'form', id });
      const entry = await transaction
        .selectFrom('formEntries')
        .select('id')
        .where('formId', '=', id)
        .executeTakeFirst();
      if (entry && !request.user.may('entries.delete')) {
        const text = 'This form has entries, and you may not delete those.';
        throw fail(403, text, 'form-has-entries');
      }
      const { name, createdBy } = form;
      await transaction
        .updateTable('forms')
        .set({ deletedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      const item = { kind: 'form', id, name, ownerId: createdBy };
      await putInBin(transaction, item, byPerson(request));
      await write(transaction, request, 'form.deleted', { id, name });
    });
    response.json({ id });
  });

  async function check(id: string) {
    const form = await db
      .selectFrom('forms')
      .select('id')
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!form) {
      throw noForm();
    }
  }

  const problemsOf = (db: Kysely<Database>, content: FormContent) =>
    problemsIn(db, content, { questions, actions, maker });

  return router;
}

type ProblemTools = Pick<Options, 'questions' | 'actions' | 'maker'>;

const problemsIn = async (
  db: Kysely<Database>,
  content: FormContent,
  { questions, actions, maker }: ProblemTools,
): Promise<FormProblem[]> => [
  ...findFormProblems(content, await readFormFields(db), questions.baseOf),
  ...questions.findProblems(content.blocks),
  ...(await findGone(db, content, maker)),
  ...(await actions.findProblems(db, content)),
];

/** The published forms that miss something now, which was there when someone published them. */
export async function brokenForms(db: Kysely<Database>, tools: ProblemTools) {
  const forms = await db
    .selectFrom('forms')
    .select(['id', 'name', 'published'])
    .where('published', 'is not', null)
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const broken: { id: string; name: string }[] = [];
  for (const { id, name, published } of forms) {
    if ((await problemsIn(db, sure(published), tools)).length) {
      broken.push({ id, name });
    }
  }
  return broken;
}

/** Its entries wait with it. Whoever may restore it does not see them there. */
export const formInBin: BinKind = {
  ...{ id: 'form', permission: 'forms.delete' },
  async restore(db, id) {
    await db.updateTable('forms').set({ deletedAt: null }).where('id', '=', id).execute();
  },
  async erase(db, id) {
    const anonymous = await db
      .selectFrom('formEntries')
      .innerJoin('contacts', 'contacts.id', 'contactId')
      .select('contactId')
      .distinct()
      .where('formId', '=', id)
      .where('known', '=', false)
      .execute();
    await db.deleteFrom('forms').where('id', '=', id).execute();
    await forgetAnonymous(
      db,
      anonymous.map(({ contactId }) => contactId),
    );
  },
};

async function add(
  db: Kysely<Database>,
  { user }: Request,
  name: string,
  draft: FormContent,
  more: { description?: string; ownHtml?: boolean; keepDays?: number | null } = {},
) {
  const { description, ownHtml, keepDays } = more;
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name, description, draft, ownHtml, keepDays, revision: newRevision() },
      ...{ createdBy: user.id, changedBy: user.id },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** Emails and other systems know an answer by its name, so that stays the same after publishing. */
function checkNames(published: FormContent, content: FormContent) {
  const names = new Map(questionsIn(published.blocks).map(({ id, name }) => [id, name]));
  for (const { id, name } of questionsIn(content.blocks)) {
    const fixed = names.get(id);
    if (fixed === undefined || fixed === name) {
      continue;
    }
    throw fail(400, `The name "${fixed}" cannot change any more.`, 'question-name-fixed');
  }
}

/** The places with a picture that is gone, or a link to a file that is. */
async function findGone(
  db: Kysely<Database>,
  { blocks, sending, after }: FormContent,
  maker: Maker,
): Promise<FormProblem[]> {
  const shown = picturesIn({ blocks, sending });
  const found = await findPictures(
    db,
    shown.map(({ picture }) => picture),
  );
  const problems: FormProblem[] = shown.flatMap(({ at, picture }) =>
    found.get(picture)?.isThere ? [] : [{ at, problem: 'gone' as const }],
  );
  const sites = await sitesOf(maker);
  const texts = [
    ...formLeaves(blocks).map((block) => ({ at: block.id, value: block as unknown })),
    after.type === 'page'
      ? { at: 'after-link', value: after.link }
      : { at: 'after-text', value: after.text },
  ];
  for (const { at, value } of texts) {
    if (await missesFile(db, value, sites)) {
      problems.push({ at, problem: 'file-gone' });
    }
  }
  return problems;
}

const newRevision = () => crypto.randomUUID().replaceAll('-', '');

const write = (
  db: Kysely<Database>,
  request: Request,
  kind: Kind,
  subject: { id: string; name: string },
  details = {},
) => record(db, { kind, userId: request.user.id, subject, details, address: request.ip });

const noForm = () => fail(404, 'This form does not exist.', 'no-form');
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed');
