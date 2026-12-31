import { Router } from 'express';
import { sql, type ColumnType, type Generated, type Kysely, type RawBuilder } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { Email } from './auth.ts';
import { putInBin, type BinKind } from './bin.ts';
import { byPerson } from './by.ts';
import { readFollowed } from './campaign-responses.ts';
import { refuseWhileLive } from './campaign-uses.ts';
import { copyCategories } from './category-links.ts';
import { openCovers } from './email-blocks/old-cover.ts';
import {
  Content,
  dataFields,
  findProblems,
  isGoodAddress,
  leavesOf,
  patternsIn,
  Words,
  type KnownFields,
  type Part,
  type Person,
  type Problem,
} from './email-content.ts';
import type { EmailFollowing } from './email-following.ts';
import { mayEmail } from './email-limits.ts';
import {
  asTag,
  fieldsIn,
  fill,
  fillHtml,
  fillSubject,
  findMistake,
  findPluginProblems,
  toMjml,
  type Pieces,
} from './email-render.ts';
import { askPlugins, findWarnings, readOpenForms, type EmailCheck } from './email-warnings.ts';
import { hideAnswers, readEntryValues } from './entry-values.ts';
import { fail } from './errors.ts';
import { dropHtml, findHtml, finish, keepHtml, listHtml, lockHtml } from './finished-html.ts';
import { previewHeaders } from './headers.ts';
import { isInBroadcast } from './in-broadcast.ts';
import { fixesInDraft } from './link-fixes.ts';
import type { Mail } from './mail.ts';
import { exampleCode, linksFor, readKnown, readSample } from './merge-sources.ts';
import { hidden, hideSensitive, readPerson, visibleContact } from './merge-values.ts';
import { withSources } from './old-fields.ts';
import { readContent, withPatterns } from './pattern-blocks.ts';
import { findPatternProblems } from './patterns.ts';
import { notAllowed } from './permissions.ts';
import { findGone, keepPictures, picturesOf } from './pictures.ts';
import type { Maker } from './plugin-blocks.ts';
import { lockRules, segmentsWithEmail } from './segment-uses.ts';
import { startContent, themeOf, type UsedTheme } from './themes.ts';
import { withLineIfNeeded, type CurrentLine } from './unsubscribe-line.ts';
import { emailKinds, type EmailKind } from './unsubscribing.ts';
import { renameCampaign, startUtm } from './utm.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    emails: {
      id: Generated<string>;
      name: string;
      draft: Content;
      revision: string;
      publishedRevision: string | null;
      createdBy: string | null;
      createdAt: Generated<Date>;
      changedBy: string | null;
      changedAt: Generated<Date>;
      /** Nobody can change it later. */
      kind: ColumnType<EmailKind, EmailKind | undefined, never>;
      /** It is in the bin. */
      deletedAt: ColumnType<Date | null, never, Date | RawBuilder<Date> | null>;
    };
    /** What was published. PostgreSQL refuses every change. */
    emailVersions: {
      id: Generated<string>;
      emailId: string;
      number: number;
      content: ColumnType<Content, Content, never>;
      /** As it was then. Empty without a theme. */
      theme: UsedTheme | null;
      note: string;
      makerId: string | null;
      makerName: string;
      createdAt: Generated<Date>;
    };
  }
}

/** Several emails, with a comma between them. */
const LinksOf = z.object({
  emails: z
    .string()
    .transform((ids) => ids.split(','))
    .pipe(z.array(z.uuid()).max(100)),
});
const Id = z.object({ id: z.uuid() });
const Named = z.object({ name: Words(200).pipe(z.string().trim().min(1)) });
const NewEmail = Named.extend({
  template: z.uuid().optional(),
  /** Only without a template, which has its own. With `null`, it is the look of Vocator itself. */
  theme: z.uuid().nullable().optional(),
  kind: z.enum(emailKinds).default('marketing'),
});
/** Without a kind, it is the one of the email that someone copies. */
const Copy = Named.extend({ kind: z.enum(emailKinds).optional() });
const Revision = z.string().regex(/^[0-9a-f]{32}$/);
const Draft = Named.extend({
  content: Content,
  /**
   * The revisions that this may replace. More than one when no answer came to an earlier save, so
   * the browser cannot know whether it worked.
   */
  from: z.array(Revision).min(1).max(100),
  /** What this one is called from now on. */
  to: Revision,
});
const Publish = z.object({
  revision: Revision,
  note: Words(200).default(''),
  /** The keys of the warnings that someone saw. */
  seen: z.array(z.string().max(200)).max(1000).default([]),
});
const PutBack = z.object({ revision: Revision, version: z.uuid() });
/** Which version. Without one, it is the draft. */
const Which = z.object({ version: z.union([z.uuid(), z.literal('newest')]).optional() });
const ForContact = Which.extend({ contact: z.uuid() });
const Preview = Which.extend({
  /** With `tags`, the merge tags themselves show. */
  person: z.enum(['tags', 'sample', 'nobody']).default('tags'),
  contact: z.uuid().optional(),
});
const Test = Which.extend({
  to: Email,
  /** An entry of a form, for the answers. Without it, there are examples. */
  entry: z.uuid().optional(),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  /** The address of this Vocator, for the pictures in an email. */
  maker: Maker;
  mail: Mail;
  timeZone: () => Promise<string>;
  currentLine: CurrentLine;
  following: EmailFollowing['current'];
  /** What plugins look at before someone publishes an email. */
  checks: EmailCheck[];
}

/** The routes to write emails, at `/auth/api/emails`. The emails of Vocator itself are in `emails/`. */
export function emailsRouter(options: Options) {
  const { db, allow, maker, mail, timeZone, currentLine, following, checks } = options;
  const router = Router();
  const { sources, values } = maker.plugins;
  /** Who an email is shown for. With `nobody`, only the words for an empty field show. */
  const findPeople = async () => ({
    sample: await readSample(db, sources, maker.publicUrl),
    nobody: linksFor(maker.publicUrl, exampleCode),
  });

  router.get('/', allow('emails.view'), async (_request, response) => {
    const emails = await db
      .selectFrom('emails')
      .leftJoin('users', 'users.id', 'emails.changedBy')
      .select(['emails.id', 'emails.name', 'kind', 'changedAt', 'users.name as changedBy'])
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select((row) =>
        row
          .selectFrom('emailVersions')
          .select((version) => version.fn.max('number').as('number'))
          .whereRef('emailId', '=', 'emails.id')
          .as('version'),
      )
      .where('emails.deletedAt', 'is', null)
      .orderBy('changedAt', 'desc')
      .execute();
    response.json(emails);
  });

  router.post('/', allow('emails.edit'), async (request, response) => {
    const { name, template, theme, kind } = NewEmail.parse(request.body);
    const id = await db.transaction().execute(async (transaction) => {
      const start = await startContent(transaction, template, theme);
      const { clicks } = await following();
      const content = {
        ...{ ...start.content, utm: startUtm(name, start.content.utm) },
        clicks: clicks ? undefined : false,
      };
      const id = await insert(transaction, { name, kind }, content, request.user);
      await record(transaction, {
        kind: 'email.made',
        userId: request.user.id,
        subject: { id, name },
        details: { ...(start.name && { template: start.name }) },
        address: request.ip,
      });
      return id;
    });
    response.status(201).json({ id });
  });

  /** The addresses in the newest version of these emails, for a rule about a click. */
  router.get('/links', allow('signed-in'), async ({ user, query }, response) => {
    // A campaign shows them too, also to who does not see emails.
    if (!user.may('emails.view') && !user.may('campaigns.view')) {
      throw notAllowed();
    }
    const { emails } = LinksOf.parse(query);
    const settings = await following();
    const found = await Promise.all(emails.map((id) => readFollowed(db, id, settings)));
    response.json([...new Set(found.flatMap((email) => email?.links ?? []))]);
  });

  router.get('/:id', allow('emails.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const email = await db
      .selectFrom('emails')
      .leftJoin('users', 'users.id', 'emails.changedBy')
      .select(['emails.id', 'emails.name', 'draft', 'revision', 'publishedRevision', 'changedAt'])
      .select(['kind', 'changedBy as changedById', 'users.name as changedBy'])
      .select(
        sql<boolean>`exists (
          select from sent_emails where email_id = emails.id and status in ('sent', 'unclear')
        )`.as('wasSent'),
      )
      .where('emails.id', '=', id)
      .where('emails.deletedAt', 'is', null)
      .executeTakeFirst();
    if (!email) {
      throw noEmail();
    }
    const versions = await db
      .selectFrom('emailVersions')
      .select(['id', 'number', 'note', 'makerName as maker', 'createdAt'])
      .select((row) => row.ref('content', '->').key('subject').$castTo<Part[]>().as('subject'))
      .select((row) => row.ref('content', '->').key('preview').$castTo<Part[]>().as('preview'))
      .where('emailId', '=', id)
      .orderBy('number', 'desc')
      .execute();
    const draft = await readContent(db, email.draft);
    const problems = await allProblemsOf(draft);
    const senders = await mail.senders();
    response.json({
      ...{ ...email, draft, problems },
      versions: versions.map(({ subject, preview, ...version }) => ({
        ...version,
        ...withSources({ subject, preview }),
      })),
      people: await findPeople(),
      senders: senders.all,
      /** Who it comes from when it does not choose a sender itself. */
      usualSender: senders[email.kind] ?? null,
      /** How opens count when the email itself says nothing about it. */
      usualOpens: (await following()).opens,
    });
  });

  // The draft saves by itself, so this is not in the activity log.
  router.put('/:id', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { name, content, from, to } = Draft.parse(request.body);
    await checkSize(db, content);
    // One statement, so of two people who save at the same moment only one succeeds.
    const saved = await db
      .updateTable('emails')
      .set({ name, draft: content, revision: to })
      .set({ changedBy: request.user.id, changedAt: sql`now()` })
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .where('revision', 'in', from)
      .returning('id')
      .executeTakeFirst();
    if (!saved) {
      const email = await db
        .selectFrom('emails')
        .select('id')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      throw email ? draftChanged() : noEmail();
    }
    response.json({ problems: await allProblemsOf(content) });
  });

  router.post('/:id/copy', allow('emails.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params);
    const { name, kind } = Copy.parse(request.body);
    const id = await db.transaction().execute(async (transaction) => {
      const email = await transaction
        .selectFrom('emails')
        .select(['name', 'draft', 'kind'])
        .where('id', '=', from)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!email) {
        throw noEmail();
      }
      const draft = renameCampaign(email.draft, email.name, name);
      const id = await insert(transaction, { name, kind: kind ?? email.kind }, draft, request.user);
      await copyCategories(transaction, 'emails', from, id);
      await record(transaction, {
        kind: 'email.copied',
        userId: request.user.id,
        subject: { id, name },
        details: { copyOf: email.name },
        address: request.ip,
      });
      return id;
    });
    response.status(201).json({ id });
  });

  const findSurroundings = async () => ({
    publicUrl: maker.publicUrl,
    line: await currentLine(),
    following: await following(),
    sample: await readSample(db, sources, maker.publicUrl),
    forms: await readOpenForms(db),
  });
  type Surroundings = Awaited<ReturnType<typeof findSurroundings>>;

  /** What plugins say about the draft. */
  async function warningsOfPlugins(id: string, surroundings: Surroundings) {
    if (!checks.length) {
      return [];
    }
    const { draft, ...email } = await findDraft(db, maker, id);
    return askPlugins(checks, { ...email, id, draft }, surroundings);
  }

  /** What to look at before publishing the draft. */
  router.get('/:id/warnings', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const surroundings = await findSurroundings();
    const { content, ...email } = await findDraft(db, maker, id);
    response.json([
      ...findWarnings(email, content.blocks, surroundings),
      ...(await askPlugins(checks, { ...email, id }, surroundings)),
    ]);
  });

  router.post('/:id/publish', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision, note, seen } = Publish.parse(request.body);
    // Before the transaction, so nobody waits for a plugin, and its mistakes undo nothing.
    const surroundings = await findSurroundings();
    const ofPlugins = await warningsOfPlugins(id, surroundings);
    const version = await db.transaction().execute(async (transaction) => {
      await lockHtml(transaction, 'one');
      const email = await lock(transaction, id, revision);
      if (email.publishedRevision === revision) {
        throw fail(409, 'Nothing changed since the last version.', 'nothing-new');
      }
      const problems = [
        ...(await problemsOf(email.draft, maker, await readKnown(transaction, sources))),
        ...(await findPatternProblems(transaction, email.draft, maker)),
      ];
      if (problems.length) {
        throw fail(400, 'This email is not finished.', 'not-finished');
      }
      const used = await themeOf(transaction, email.draft);
      const { content, html, plain } = await finish(transaction, email.draft, used, maker);
      // A synced pattern or a setting can be different since someone looked.
      const warnings = findWarnings({ ...email, html, plain }, content.blocks, surroundings);
      if ([...warnings, ...ofPlugins].some(({ keys }) => keys.some((key) => !seen.includes(key)))) {
        throw fail(409, 'This email has warnings that nobody saw yet.', 'new-warnings');
      }
      const version = await transaction
        .insertInto('emailVersions')
        .values({
          emailId: id,
          // The email is locked, so nobody else gets this number.
          number: (await newestNumber(transaction, id)) + 1,
          content: email.draft,
          theme: email.draft.theme ? used : null,
          note: note.trim(),
          makerId: request.user.id,
          makerName: request.user.name,
        })
        .returning(['id', 'number'])
        .executeTakeFirstOrThrow();
      await keepHtml(transaction, version.id, { html, plain });
      await keepPictures(transaction, version.id, { content, html });
      await transaction
        .updateTable('emails')
        .set({ publishedRevision: revision })
        .where('id', '=', id)
        .execute();
      await record(transaction, {
        kind: 'email.published',
        userId: request.user.id,
        subject: { id, name: email.name },
        details: { version: version.number, ...(note.trim() && { note: note.trim() }) },
        address: request.ip,
      });
      return version;
    });
    response.status(201).json(version);
  });

  router.post('/:id/put-back', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision, version } = PutBack.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const email = await lock(transaction, id, revision);
      const old = await transaction
        .selectFrom('emailVersions')
        .select(['number', 'content'])
        .where('id', '=', version)
        .where('emailId', '=', id)
        .executeTakeFirst();
      if (!old) {
        throw noVersion();
      }
      const next = newRevision();
      const isNewest = old.number === (await newestNumber(transaction, id));
      await fixesInDraft(transaction, version);
      await transaction
        .updateTable('emails')
        .set({ draft: openCovers(withSources(old.content)), revision: next })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        // Then the draft is the same as what was published last, so there is nothing to publish.
        .set(isNewest ? { publishedRevision: next } : {})
        .where('id', '=', id)
        .execute();
      await record(transaction, {
        kind: 'email.restored',
        userId: request.user.id,
        subject: { id, name: email.name },
        details: { version: old.number },
        address: request.ip,
      });
    });
    response.json({ id });
  });

  /** The segments with a rule about it, which have to change before someone can delete it. */
  router.get('/:id/segments', allow('emails.delete'), async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    const segments = await segmentsWithEmail(db, id);
    // Without their names for who may not see segments.
    const shown = user.may('segments.view') ? segments : [];
    response.json({ count: segments.length, segments: shown });
  });

  /** It goes in the bin. What people got of it keeps working. */
  router.delete('/:id', allow('emails.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      // Before anything else about rules, so nobody makes one about it in the meantime.
      await lockRules(transaction);
      const email = await transaction
        .selectFrom('emails')
        .select('name')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        // A broadcast that someone plans at this moment counts too.
        .forUpdate()
        .executeTakeFirst();
      if (!email) {
        return;
      }
      if (await isInBroadcast(transaction, { email: id })) {
        throw fail(409, 'Stop the broadcast of this email first.', 'email-in-broadcast');
      }
      // Without it, "never received this email" would suddenly be everyone.
      if ((await segmentsWithEmail(transaction, id)).length) {
        throw fail(409, 'A segment has a rule about this email.', 'email-in-segment');
      }
      await refuseWhileLive(transaction, { type: 'email', id });
      await transaction
        .updateTable('emails')
        .set({ deletedAt: sql<Date>`now()` })
        .where('id', '=', id)
        .execute();
      await putInBin(transaction, { kind: 'email', id, name: email.name }, byPerson(request));
      await record(transaction, {
        kind: 'email.deleted',
        userId: request.user.id,
        subject: { id, name: email.name },
        address: request.ip,
      });
    });
    response.json({ id });
  });

  // A page of its own, for in a frame.
  router.get('/:id/preview', allow('emails.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { version, person, contact } = Preview.parse(request.query);
    const { html, data } = await withLineIfNeeded(
      await findEmail(db, maker, id, version),
      currentLine,
    );
    const shown = contact
      ? await findPerson(request.user, contact, fieldsIn(html))
      : person === 'tags'
        ? asTag
        : { ...(await findPeople())[person], ...(person === 'sample' && dataFields({ data })) };
    response.set(previewHeaders).type('html').send(fillHtml(html, shown));
  });

  /** What the inbox of a contact shows. */
  router.get('/:id/inbox', allow('emails.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { version, contact } = ForContact.parse(request.query);
    const { subject, preview, html } = await findEmail(db, maker, id, version);
    const used = [subject, preview].flatMap((parts) =>
      fieldsIn(parts.map((part) => (part.type === 'text' ? part.text : part))),
    );
    const person = await findPerson(request.user, contact, [...used, ...fieldsIn(html)]);
    response.json({
      /** Whether something in the email is hidden for this person. */
      hides: Object.values(person).includes(hidden),
      subject: fillSubject(subject, person),
      preview: fillSubject(preview, person),
    });
  });

  /** The details of a contact that this person may see, without what is sensitive for them. */
  async function findPerson(user: User, contact: string, used: string[]) {
    const contactId = await visibleContact(db, contact, user);
    const person = await readPerson(db, contactId, used, { values, timeZone });
    const links = linksFor(maker.publicUrl, exampleCode);
    return { ...(await hideSensitive(db, person, used, user)), ...links };
  }

  /** To use somewhere else, where nobody fills in the fields. So it has the fallbacks. */
  router.get('/:id/html', allow('emails.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { version } = Which.parse(request.query);
    const { html } = await findEmail(db, maker, id, version);
    response.json({ html: fillHtml(html, {}) });
  });

  /** The saved draft as MJML, to go on in code. */
  router.get('/:id/mjml', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const email = await db
      .selectFrom('emails')
      .select('draft')
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!email) {
      throw noEmail();
    }
    const draft = await readContent(db, email.draft);
    if (draft.mjml !== undefined) {
      return void response.json({ mjml: draft.mjml });
    }
    const { theme, css } = await themeOf(db, draft);
    // Code cannot follow a pattern, so this has what is in it now.
    const all = await withPatterns(db, draft);
    const pictures = await picturesOf(db, all);
    const mjml = await toMjml(all, { ...theme, css }, { ...maker, pictures });
    response.json({ mjml });
  });

  router.post('/:id/test', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { to, version, entry } = Test.parse(request.body);
    if (entry && !request.user.may('entries.view')) {
      throw notAllowed();
    }
    if (!(await mail.canSend())) {
      throw fail(409, 'This Vocator cannot send email yet.', 'cannot-email');
    }
    if (!(await mail.mayReach(to))) {
      throw notInTestMode();
    }
    const { name, kind, sender, subject, replyTo, data, html, plain, number } =
      await withLineIfNeeded(await findEmail(db, maker, id, version), currentLine);
    if (!(await mayEmail(db, request.user.id, 'test'))) {
      throw fail(429, 'You can send 20 tests in an hour.', 'too-many-tests');
    }
    const sample = { ...(await findPeople()).sample, ...dataFields({ data }) };
    const person = entry
      ? await withAnswers(request.user, entry, sample, [
          html,
          plain,
          subject.map((part) => (part.type === 'text' ? part.text : part)),
        ])
      : sample;
    try {
      await mail.send({
        to,
        ...{ sender, kind },
        subject: `[Test] ${fillSubject(subject, person)}`.trim(),
        html: fillHtml(html, person),
        text: fill(plain, person),
        attachments: [],
        // A draft can have half an address.
        ...(replyTo && isGoodAddress(replyTo.trim()) && { replyTo: replyTo.trim() }),
      });
    } catch (error) {
      console.error('Could not send a test.', error);
      throw fail(400, 'The email could not be sent.', 'not-sent');
    }
    await record(db, {
      kind: 'email.tested',
      userId: request.user.id,
      subject: { id, name },
      details: { to, ...(number && { version: number }), ...(entry && { answers: true }) },
      address: request.ip,
    });
    response.json({ id });
  });

  /** The made-up person with the real answers of an entry. What is not answered is empty, as for them. */
  async function withAnswers(user: User, entry: string, sample: Person, pieces: Pieces[]) {
    const answers = await readEntryValues(db, entry, await timeZone());
    if (!answers) {
      throw fail(404, 'This entry does not exist.', 'no-entry');
    }
    const used = pieces.flatMap(fieldsIn);
    const rest = Object.entries(sample).filter(([id]) => !id.startsWith('entry:'));
    const person = { ...Object.fromEntries(rest), ...answers };
    return hideAnswers(db, person, { entry, used, user });
  }

  /** Also the patterns and pictures that are gone. Publishing finds pictures in `keepPictures`. */
  const allProblemsOf = async (content: Content) => {
    const order = content.blocks.flatMap((block) =>
      [block, ...leavesOf([block])].map(({ id }) => id),
    );
    // What is about the whole email has no block, so it comes first.
    const placeOf = ({ at }: Problem) => order.findIndex((id) => at === id || at === `${id}-link`);
    const problems = [
      ...(await problemsOf(content, maker, await readKnown(db, sources))),
      ...(await findPatternProblems(db, content, maker)),
      ...(await findGone(db, content)),
    ];
    return problems.sort((one, other) => placeOf(one) - placeOf(other));
  };

  return router;
}

/** The finished draft or version. */
export async function findEmail(db: Kysely<Database>, maker: Maker, id: string, version?: string) {
  if (version === 'newest') {
    const newest = await db
      .selectFrom('emailVersions')
      .select('id')
      .where('emailId', '=', id)
      .orderBy('number', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (!newest) {
      throw noVersion();
    }
    version = newest.id;
  }
  if (version) {
    const found = await db
      .selectFrom('emailVersions')
      .innerJoin('emails', 'emails.id', 'emailId')
      .select(['name', 'kind', 'number', 'content'])
      .where('emailVersions.id', '=', version)
      .where('emailId', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!found) {
      throw noVersion();
    }
    const { subject, preview, replyTo, sender, data } = withSources(found.content);
    return { ...found, subject, preview, replyTo, sender, data, ...(await findHtml(db, version)) };
  }
  const { name, kind, draft, html, plain } = await findDraft(db, maker, id);
  const { subject, preview, replyTo, sender, data } = draft;
  const about = { name, kind, number: undefined, subject, preview, replyTo, sender, data };
  return { ...about, html, plain };
}

/** The draft and its HTML. `content` also has what is in its synced patterns. */
async function findDraft(db: Kysely<Database>, maker: Maker, id: string) {
  const email = await db
    .selectFrom('emails')
    .select(['name', 'kind', 'draft'])
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (!email) {
    throw noEmail();
  }
  const { name, kind } = email;
  const draft = await readContent(db, email.draft);
  const { content, html, plain } = await finish(db, draft, await themeOf(db, draft), maker);
  return { name, kind, draft, content, html, plain };
}

/** Also what MJML says about code that someone wrote. */
async function problemsOf(
  content: Content,
  { plugins }: Maker,
  known: KnownFields,
): Promise<Problem[]> {
  const problems = [
    ...findProblems(content, known),
    ...(await findPluginProblems(content, plugins)),
  ];
  const detail = await findMistake(content, plugins);
  return detail ? [...problems, { at: 'mjml', problem: 'code', detail }] : problems;
}

/** With what is in its synced patterns, an email has the same limits. */
async function checkSize(db: Kysely<Database>, content: Content) {
  if (!patternsIn(content.blocks).length) {
    return;
  }
  if (Content.safeParse(await withPatterns(db, content)).success) {
    return;
  }
  throw fail(400, 'This email is too long with its patterns.', 'too-large');
}

/** An email in the bin has everything that belongs to it, also its versions and results. */
export const emailInBin: BinKind = {
  ...{ id: 'email', permission: 'emails.delete' },
  async restore(db, id) {
    await db.updateTable('emails').set({ deletedAt: null }).where('id', '=', id).execute();
  },
  async erase(db, id) {
    await lockHtml(db, 'all');
    const html = await listHtml(db, id);
    await db.deleteFrom('emails').where('id', '=', id).execute();
    await dropHtml(db, html);
  },
};

/** For a query that shows which email something was about. It is empty when that is in the bin. */
export const liveEmailId = (column: string) =>
  sql<string | null>`(
    select live.id from emails live where live.id = ${sql.ref(column)} and live.deleted_at is null
  )`;

export const newRevision = () => crypto.randomUUID().replaceAll('-', '');

async function insert(
  db: Kysely<Database>,
  about: { name: string; kind: EmailKind },
  draft: Content,
  user: User,
) {
  const { id } = await db
    .insertInto('emails')
    .values({ ...about, draft, revision: newRevision(), createdBy: user.id, changedBy: user.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** Keeps others from changing the email until the transaction is done. */
async function lock(transaction: Kysely<Database>, id: string, revision: string) {
  const email = await transaction
    .selectFrom('emails')
    .select(['name', 'kind', 'draft', 'revision', 'publishedRevision'])
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!email) {
    throw noEmail();
  }
  // Someone publishes or replaces only what they saw.
  if (email.revision !== revision) {
    throw draftChanged();
  }
  return { ...email, draft: await readContent(transaction, email.draft) };
}

async function newestNumber(db: Kysely<Database>, emailId: string) {
  const newest = await db
    .selectFrom('emailVersions')
    .select((row) => row.fn.max('number').as('number'))
    .where('emailId', '=', emailId)
    .executeTakeFirst();
  return newest?.number ?? 0;
}

/** For the test of an email, because nobody would see why it never arrives. */
export const notInTestMode = () =>
  fail(409, 'Test mode is on, and this address is not allowed.', 'test-mode');

export const noEmail = () => fail(404, 'This email does not exist.', 'no-email');
const noVersion = () => fail(404, 'This version does not exist.', 'no-version');
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed');
