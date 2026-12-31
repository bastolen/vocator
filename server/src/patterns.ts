import { Router, type Request, type Response } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { putInBin, type BinKind } from './bin.ts';
import { byPerson } from './by.ts';
import {
  leavesOf,
  Content,
  findBlockProblems,
  patternsIn,
  PatternContent,
  Words,
  type Block,
  type Problem,
} from './email-content.ts';
import { fillHtml, findPluginProblems } from './email-render.ts';
import { ownLook } from './email-style.ts';
import { fail } from './errors.ts';
import { finish, keepHtml, lockHtml } from './finished-html.ts';
import { guard } from './guards.ts';
import { previewHeaders } from './headers.ts';
import { readKnown, readPageKnown } from './merge-sources.ts';
import { withSources } from './old-fields.ts';
import { newPage } from './page-content.ts';
import { findMissingForms } from './page-forms.ts';
import { findPagePluginProblems, isOnlyForPages, limitsOf } from './page-plugins.ts';
import { makePage, renewPages } from './pages.ts';
import { findBlocks, withPatterns, readContent } from './pattern-blocks.ts';
import { notAllowed } from './permissions.ts';
import { findGone, keepPatternPictures, keepPictures } from './pictures.ts';
import type { Maker, PluginBlocks } from './plugin-blocks.ts';
import { listReady } from './ready-patterns.ts';
import { sure } from './sure.ts';
import { startContent, themeOf, type UsedTheme } from './themes.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    patterns: {
      id: Generated<string>;
      name: string;
      /** Empty for one without a category. */
      category: Generated<string>;
      /** Emails point to a synced pattern. Of a normal one, they get the blocks themselves. */
      synced: ColumnType<boolean, boolean, never>;
      draft: PatternContent;
      revision: string;
      /** The live version: what emails show, or what someone inserts of a normal one. */
      published: PatternContent | null;
      publishedRevision: string | null;
      createdBy: string | null;
      createdAt: Generated<Date>;
      changedBy: string | null;
      changedAt: Generated<Date>;
      deletedAt: ColumnType<Date | null, never, Date | null>;
    };
    patternPictures: { patternId: string; pictureId: string };
  }
}

const Id = z.object({ id: z.uuid() });
const Named = z.object({
  name: Words(200).pipe(z.string().trim().min(1)),
  category: Words(60).pipe(z.string().trim()).optional(),
});
const Ready = z.object({ id: z.union([z.uuid(), z.string().regex(/^[\w-]+:[\w-]+$/)]) });
const Revision = z.string().regex(/^[0-9a-f]{32}$/);
const NewPattern = Named.extend({
  synced: z.boolean(),
  /** Without it, the pattern starts empty. */
  content: PatternContent.refine(({ blocks }) => blocks.length > 0).optional(),
});
/** The same as for the draft of an email. */
const Draft = z.object({
  content: PatternContent,
  from: z.array(Revision).min(1).max(100),
  to: Revision,
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  maker: Maker;
}

/** Whoever sees an email or a page needs what is in its synced patterns. */
const reader = guard(({ user }) => {
  const rights = ['emails.view', 'pages.view', 'patterns.view'] as const;
  if (!rights.some((right) => user.may(right))) {
    throw notAllowed();
  }
});

/** The category as another pattern has it, so "Headers" and "headers" are not two of them. */
async function sameCategory(db: Kysely<Database>, category: string, except?: string) {
  if (!category) {
    return '';
  }
  const same = await db
    .selectFrom('patterns')
    .select('category')
    .where((row) => row(row.fn('lower', ['category']), '=', row.fn('lower', [row.val(category)])))
    .where('deletedAt', 'is', null)
    .$if(except !== undefined, (query) => query.where('id', '!=', sure(except)))
    .orderBy('id')
    .executeTakeFirst();
  return same?.category ?? category;
}

/** The routes of patterns, at `/auth/api/patterns`. */
export function patternsRouter({ db, allow, maker }: Options) {
  const router = Router();

  router.get('/', allow('patterns.view'), async (_request, response) => {
    const patterns = await db
      .selectFrom('patterns')
      .leftJoin('users', 'users.id', 'patterns.changedBy')
      .select(['patterns.id', 'patterns.name', 'category', 'synced', 'changedAt'])
      .select('users.name as changedBy')
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select(sql<boolean>`published is not null`.as('published'))
      .select(
        // A row with a cover in it does not fit in another cover, so that counts too.
        sql<Block['type'][]>`
          jsonb_path_query_array(published, '$.blocks[*].type') || jsonb_path_query_array(
            published, '$.blocks[*].columns[*].blocks[*].type ? (@ == "cover")'
          )`.as('types'),
      )
      .select(sql<boolean>`coalesce(${hasPattern('published')}, false)`.as('hasSynced'))
      .select(sql<Block[] | null>`published->'blocks'`.as('blocks'))
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['patterns.name']))
      .orderBy('patterns.id')
      .execute();
    const onPages = await readPageKnown(db, maker.plugins.sources);
    const uses = await findUses(db);
    const count = (id: string, is: (use: Use) => boolean) =>
      new Set(uses.flatMap((use) => (use.pattern === id && is(use) ? [use.id] : []))).size;
    response.json(
      patterns.map(({ blocks, ...pattern }) => ({
        ...pattern,
        ...limitsOf(blocks ?? [], maker.plugins, onPages),
        emails: count(pattern.id, isEmail),
        pages: count(pattern.id, isPage),
      })),
    );
  });

  router.post('/', allow('patterns.edit'), async (request, response) => {
    const { name, category = '', synced, content } = NewPattern.parse(request.body);
    if (synced && !request.user.may('emails.edit')) {
      throw notAllowed();
    }
    // Made of blocks in an email, it is live right away. That email shows a synced one now.
    const published = content ?? null;
    if (synced && published) {
      await checkSynced(db, published, maker);
    }
    const revision = crypto.randomUUID().replaceAll('-', '');
    const id = await db.transaction().execute(async (transaction) => {
      const { id } = await transaction
        .insertInto('patterns')
        .values({
          category: await sameCategory(transaction, category),
          ...{ name, synced, draft: content ?? emptyPattern(), revision },
          ...{ published, publishedRevision: published && revision },
          ...{ createdBy: request.user.id, changedBy: request.user.id },
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (published) {
        await keepPatternPictures(transaction, id, published);
      }
      await write(transaction, request, 'pattern.made', { id, name }, { synced });
      return id;
    });
    response.status(201).json({ id });
  });

  // Before the routes with an id. These came with a theme or a plugin, and nobody can change them.
  router.get('/ready', allow('patterns.view'), async ({ user }, response) => {
    const patterns = await listReady(db, maker.plugins.patterns);
    const onPages = await readPageKnown(db, maker.plugins.sources);
    response.json(
      patterns
        .filter(({ needs }) => needs.every((permission) => user.may(permission)))
        .map(({ id, about, from, fromNames, theme = null, blocks }) => ({
          ...{ id, ...about, from, fromNames, theme },
          types: [
            ...blocks.map(({ type }) => type),
            ...(leavesOf(blocks).some(({ type }) => type === 'cover') ? ['cover'] : []),
          ],
          ...limitsOf(blocks, maker.plugins, onPages),
        })),
    );
  });

  async function findReady({ params }: Request) {
    const { id } = Ready.parse(params);
    const [pattern] = await listReady(db, maker.plugins.patterns, id);
    if (!pattern) {
      throw noPattern();
    }
    return pattern;
  }

  router.get('/ready/:id/blocks', reader, async (request, response) => {
    const { id, about, blocks } = await findReady(request);
    response.json({ id, name: about.name, synced: false, blocks, deleted: false });
  });

  router.get('/ready/:id/preview', allow('patterns.view'), async (request, response) => {
    const { blocks, theme } = await findReady(request);
    await sendPreview(response, {
      ...(await startContent(db)).content,
      blocks,
      ...(theme && { theme }),
    });
  });

  async function sendPreview(response: Response, content: Content) {
    // In an email, a menu would not show.
    const { theme, style, blocks } = content;
    const { html } = isOnlyForPages(blocks, maker.plugins)
      ? await makePage(db, { ...newPage('', 'en'), theme, style, blocks }, maker.plugins)
      : await finish(db, content, await themeOf(db, content), maker);
    response.set(previewHeaders).type('html').send(fillHtml(html, {}));
  }

  router.get('/:id', allow('patterns.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const pattern = await db
      .selectFrom('patterns')
      .leftJoin('users', 'users.id', 'patterns.changedBy')
      .select(['patterns.id', 'patterns.name', 'category', 'synced', 'draft'])
      .select(['revision', 'publishedRevision'])
      .select(['changedAt', 'changedBy as changedById', 'users.name as changedBy'])
      .where('patterns.id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!pattern) {
      throw noPattern();
    }
    const draft = await readContent(db, pattern.draft);
    // What someone sees while they write: the look of a new email.
    const { theme, style } = (await startContent(db)).content;
    const look = { theme, style };
    response.json({ ...pattern, draft, look, problems: await problemsOf(draft) });
  });

  /** What an email gets. Also of a deleted one, for an editor that was open already. */
  router.get('/:id/blocks', reader, async (request, response) => {
    const { id } = Id.parse(request.params);
    const pattern = await db
      .selectFrom('patterns')
      .select(['id', 'name', 'synced', 'draft', 'published', 'deletedAt'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!pattern) {
      throw noPattern();
    }
    const { name, synced, draft, published, deletedAt } = pattern;
    const { blocks } = await readContent(db, published ?? draft);
    response.json({ id, name, synced, blocks, deleted: deletedAt !== null });
  });

  /** A page of its own, for in a frame. A pattern has no theme, so this is the one of new emails. */
  router.get('/:id/preview', allow('patterns.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { version } = z.object({ version: z.literal('live').optional() }).parse(request.query);
    const pattern = await db
      .selectFrom('patterns')
      .select(['draft', 'published'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    const shown = version ? pattern?.published : pattern?.draft;
    if (!shown) {
      throw noPattern();
    }
    const { blocks } = await readContent(db, shown);
    await sendPreview(response, { ...(await startContent(db)).content, blocks });
  });

  router.get('/:id/uses', allow('patterns.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const uses = await findUses(db, id);
    const pages = new Map(uses.filter(isPage).map(({ id, name }) => [id, name]));
    const only = (kind: Use['kind']) =>
      uses.flatMap((use) => (use.kind === kind ? [{ id: use.id, name: use.name }] : []));
    const emails = new Map(uses.filter(isEmail).map(({ id, name }) => [id, name]));
    response.json({
      emails: [...emails].map(([id, name]) => ({
        ...{ id, name },
        draft: uses.some((use) => use.kind === 'draft' && use.id === id),
        version: uses.find((use) => use.kind === 'version' && use.id === id)?.number ?? null,
      })),
      pages: [...pages].map(([id, name]) => ({
        ...{ id, name },
        published: uses.some((use) => use.kind === 'live-page' && use.id === id),
      })),
      templates: only('template'),
      patterns: only('pattern'),
    });
  });

  // The draft saves by itself, so this is not in the activity log.
  router.put('/:id', allow('patterns.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { content, from, to } = Draft.parse(request.body);
    const saved = await db
      .updateTable('patterns')
      .set({ draft: content, revision: to })
      .set({ changedBy: request.user.id, changedAt: sql`now()` })
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .where('revision', 'in', from)
      .where((row) => row.or([row('synced', '=', false), row.val(!hasInside(content))]))
      .returning('id')
      .executeTakeFirst();
    if (!saved) {
      const pattern = await db
        .selectFrom('patterns')
        .select('revision')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!pattern) {
        throw noPattern();
      }
      throw from.includes(pattern.revision) ? patternInside() : draftChanged();
    }
    response.json({ problems: await problemsOf(content) });
  });

  router.put('/:id/name', allow('patterns.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { name, category: wanted } = Named.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('patterns')
        .select(['name', 'category'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noPattern();
      }
      const category =
        wanted === undefined ? old.category : await sameCategory(transaction, wanted, id);
      if (old.name === name && old.category === category) {
        return;
      }
      await transaction
        .updateTable('patterns')
        .set({ name, category, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      if (old.name === name) {
        return;
      }
      await write(
        transaction,
        request,
        'pattern.renamed',
        { id, name },
        { name: [old.name, name] },
      );
    });
    response.json({ id });
  });

  /**
   * Makes the draft the live version. Emails have their own copy of a normal pattern. For a synced one,
   * this makes new finished HTML for every email that people get now with it. It is one
   * transaction, so all emails have the new one, or none has. Of two people who publish at the same
   * time, the second waits, and then hears that the draft is another one or that nothing is new.
   */
  router.post('/:id/publish', allow('patterns.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision } = z.object({ revision: Revision }).parse(request.body);
    const changed = await db.transaction().execute(async (transaction) => {
      await lockHtml(transaction, 'all');
      const pattern = await transaction
        .selectFrom('patterns')
        .select(['name', 'synced', 'draft', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!pattern) {
        throw noPattern();
      }
      const { synced } = pattern;
      if (synced && !request.user.may('emails.edit')) {
        throw notAllowed();
      }
      if (pattern.revision !== revision) {
        throw draftChanged();
      }
      if (pattern.publishedRevision === revision) {
        throw fail(409, 'Nothing changed since you published it.', 'nothing-new');
      }
      const content = pattern.draft;
      if (synced) {
        await checkSynced(transaction, content, maker);
        const uses = await findUses(transaction, id);
        if (uses.some((use) => use.kind === 'live-page') && !request.user.may('pages.edit')) {
          throw notAllowed();
        }
        const inEmail = uses.some((use) => isEmail(use) || use.kind === 'template');
        if (inEmail && isOnlyForPages(content.blocks, maker.plugins)) {
          throw onlyForPages();
        }
      }
      // Someone can fill in the rest of a normal one in each email.
      else if (!content.blocks.length) {
        throw notFinished();
      }
      await transaction
        .updateTable('patterns')
        .set({ published: content, publishedRevision: revision })
        .where('id', '=', id)
        .execute();
      await keepPatternPictures(transaction, id, content);
      const emails = synced ? await renewEmails(transaction, id, maker) : 0;
      const pages = synced ? await renewPages(transaction, id, maker.plugins) : 0;
      const details = { ...(emails && { emails }), ...(pages && { pages }) };
      await write(transaction, request, 'pattern.published', { id, name: pattern.name }, details);
      return { emails, pages };
    });
    response.json(changed);
  });

  /** Throws the draft away, and starts again from what emails show. */
  router.post('/:id/discard', allow('patterns.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision } = z.object({ revision: Revision }).parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const pattern = await transaction
        .selectFrom('patterns')
        .select(['name', 'published', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!pattern?.published) {
        throw noPattern();
      }
      if (pattern.revision !== revision) {
        throw draftChanged();
      }
      if (pattern.publishedRevision === revision) {
        return;
      }
      // A new one for both, so an editor that is still open cannot save over it without knowing.
      const next = crypto.randomUUID().replaceAll('-', '');
      await transaction
        .updateTable('patterns')
        .set({ draft: pattern.published, revision: next, publishedRevision: next })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      await write(transaction, request, 'pattern.discarded', { id, name: pattern.name });
    });
    response.json({ id });
  });

  /**
   * Nobody can choose it any more. Whatever still points to it gets its last blocks as normal ones
   * when Vocator reads it, see `readContent`. So nothing has to change in the drafts that people
   * have open, or in versions, which never change.
   */
  router.delete('/:id', allow('patterns.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const pattern = await transaction
        .updateTable('patterns')
        .set({ deletedAt: sql<Date>`now()` })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .returning(['name', 'createdBy'])
        .executeTakeFirst();
      if (!pattern) {
        return;
      }
      // Its pictures are now as those of normal blocks. Versions keep their own.
      await transaction.deleteFrom('patternPictures').where('patternId', '=', id).execute();
      const { name, createdBy } = pattern;
      const item = { kind: 'pattern', id, name, ownerId: createdBy };
      await putInBin(transaction, item, byPerson(request));
      await removeUnused(transaction);
      await write(transaction, request, 'pattern.deleted', { id, name });
    });
    response.json({ id });
  });

  const problemsOf = async ({ blocks }: PatternContent) => [
    ...(await findMissingForms(db, blocks)),
    ...findBlockProblems(blocks, await readKnown(db, maker.plugins.sources)),
    ...(await pluginProblemsOf(blocks, maker.plugins)),
    ...(await findPatternProblems(db, { blocks }, maker)),
    ...(await findGone(db, { blocks })),
  ];

  return router;
}

/** What still points to it follows it again. */
export const patternInBin: BinKind = {
  ...{ id: 'pattern', permission: 'patterns.delete' },
  async restore(db, id) {
    const { published } = await db
      .updateTable('patterns')
      .set({ deletedAt: null })
      .where('id', '=', id)
      .returning('published')
      .executeTakeFirstOrThrow();
    if (published) {
      await keepPatternPictures(db, id, published);
    }
  },
  erase: (db, id) => removeUnused(db, id),
};

/**
 * Removes the deleted patterns that nothing uses any more, also the ones from before. Not from the
 * bin, and not from today, because someone can still undo in an open editor. `erased` goes right away.
 */
async function removeUnused(db: Kysely<Database>, erased?: string) {
  const uses = (content: string) =>
    sql`${sql.raw(content)}->'blocks' @> jsonb_build_array(jsonb_build_object('pattern', patterns.id::text))`;
  await sql`
    delete from patterns where deleted_at is not null
      and (deleted_at < now() - interval '1 day' or id = ${erased ?? null}::uuid)
      and not exists (select from bin_items where kind = 'pattern' and item_id = patterns.id::text)
      and not exists (select from emails where ${uses('draft')})
      and not exists (select from email_versions where ${uses('content')})
      and not exists (select from email_templates where ${uses('content')})
      and not exists (select from pages where ${uses('draft')} or ${uses('published')})
      and not exists (
        select from patterns other where ${uses('other.draft')} or ${uses('other.published')}
      )`.execute(db);
}

/** Makes the published emails with this pattern again. Gives how many have other HTML now. */
export async function renewEmails(transaction: Kysely<Database>, id: string, maker: Maker) {
  const place = JSON.stringify([{ type: 'pattern', pattern: id }]);
  const { rows: drafts } = await sql<{ content: Content }>`
    select draft as content from emails
    where deleted_at is null and draft->'mjml' is null and draft->'blocks' @> ${place}::jsonb`.execute(
    transaction,
  );
  // The next change of such a draft would be refused, and nobody would know why.
  for (const { content } of drafts) {
    checkLimits(await withPatterns(transaction, content));
  }

  // As it was published, so without what someone changed in the draft after that.
  // Someone can restore an email in the bin, so it changes too.
  const { rows: versions } = await sql<{
    id: string;
    content: Content;
    theme: UsedTheme | null;
    inBin: boolean;
  }>`
    select newest.id, content, theme, deleted_at is not null as in_bin
    from (${newestVersions}) newest join emails on emails.id = email_id
    where content->'mjml' is null and content->'blocks' @> ${place}::jsonb`.execute(transaction);
  let count = 0;
  for (const version of versions) {
    const theme = version.theme ?? { theme: ownLook, css: '' };
    const made = await finish(transaction, withSources(version.content), theme, maker);
    // Nobody sees why something in the bin would stop them, so that keeps what it has.
    if (version.inBin && (made.leftOut.length || !fits(made.content))) {
      continue;
    }
    // Its live version still has the block, so the new one would lose it.
    if (made.leftOut.length) {
      throw pluginGone();
    }
    checkLimits(made.content);
    if (!(await keepHtml(transaction, version.id, made))) {
      continue;
    }
    await keepPictures(transaction, version.id, made);
    count += version.inBin ? 0 : 1;
  }
  return count;
}

const fits = (content: unknown) => Content.safeParse(content).success;

function checkLimits(content: unknown) {
  if (fits(content)) {
    return;
  }
  throw fail(400, 'An email with this pattern gets too long.', 'pattern-too-large');
}

/**
 * Where a pattern is: in the draft or the newest version of an email, in the draft of a landing
 * page or in what visitors get of it, in a template or in a pattern.
 */
interface Use {
  kind: 'draft' | 'version' | 'template' | 'pattern' | 'page' | 'live-page';
  id: string;
  name: string;
  /** Of the version. */
  number: number | null;
  pattern: string;
}
export const isEmail = ({ kind }: Use) => kind === 'draft' || kind === 'version';
export const isPage = ({ kind }: Use) => kind === 'page' || kind === 'live-page';

/** The synced patterns that something uses, or only one of them. Code does not follow a pattern. */
export async function findUses(db: Kysely<Database>, id?: string) {
  const inside = (content: string) =>
    sql`jsonb_path_query(${sql.raw(content)}, '$.blocks[*] ? (@.type == "pattern").pattern') place`;
  const { rows } = await sql<Use>`
    select * from (
      select 'draft' as kind, id, name, null::integer as number, place #>> '{}' as pattern
      from emails, ${inside('draft')} where draft->'mjml' is null and deleted_at is null
      union select 'version', emails.id, name, number, place #>> '{}'
      from (${newestVersions}) newest join emails on emails.id = email_id, ${inside('content')}
      where content->'mjml' is null and deleted_at is null
      union select 'template', id, name, null, place #>> '{}'
      from email_templates, ${inside('content')}
      where content->'mjml' is null and deleted_at is null
      union select 'page', id, name, null, place #>> '{}' from pages, ${inside('draft')}
      where deleted_at is null
      union select 'live-page', id, name, null, place #>> '{}' from pages, ${inside('published')}
      where deleted_at is null
      union select 'pattern', id, name, null, place #>> '{}'
      from patterns, ${inside('draft')} where deleted_at is null
      union select 'pattern', id, name, null, place #>> '{}'
      from patterns, ${inside('published')} where deleted_at is null
    ) uses ${id ? sql`where pattern = ${id}` : sql``} order by lower(name), id`.execute(db);
  return rows;
}

/** The version of every email that people get now. */
const newestVersions = sql`
  select distinct on (email_id) id, email_id, number, content, theme
  from email_versions order by email_id, number desc`;

const hasPattern = (column: string) =>
  sql`${sql.raw(column)}->'blocks' @> '[{"type": "pattern"}]'::jsonb`;

/**
 * The places of synced patterns that are not there any more, not even as a deleted one, and of those
 * with a block of a plugin that does not work, or a merge tag that is gone.
 */
export async function findPatternProblems(
  db: Kysely<Database>,
  { blocks, mjml }: { blocks: Block[]; mjml?: string },
  { plugins }: Maker,
): Promise<Problem[]> {
  // The blocks behind code are not in the email.
  if (mjml !== undefined) {
    return [];
  }
  const patterns = await findBlocks(db, blocks);
  const known = patterns.size ? await readKnown(db, plugins.sources) : undefined;
  const problems: Problem[] = [];
  for (const block of blocks) {
    if (block.type !== 'pattern') {
      continue;
    }
    const inside = patterns.get(block.pattern);
    if (!inside) {
      problems.push({ at: block.id, problem: 'pattern' });
    } else if (isOnlyForPages(inside, plugins)) {
      problems.push({ at: block.id, problem: 'only-pages' });
    } else {
      const [first] = [
        ...(await findPluginProblems({ blocks: inside }, plugins, 'drawing')),
        ...findBlockProblems(inside, known).filter(isAboutField),
      ];
      if (first) {
        problems.push({ ...first, at: block.id });
      }
    }
  }
  return problems;
}

export const isAboutField = ({ problem }: Problem) => problem === 'tag';

const emptyPattern = (): PatternContent => ({
  format: 3,
  blocks: [{ id: crypto.randomUUID(), type: 'text', lines: [{ text: [] }] }],
});

const hasInside = ({ blocks }: PatternContent) => patternsIn(blocks).length > 0;

/** What everyone can get has to be finished, and never has another synced pattern in it. */
async function checkSynced(db: Kysely<Database>, content: PatternContent, { plugins }: Maker) {
  if (hasInside(content)) {
    throw patternInside();
  }
  const known = await readKnown(db, plugins.sources);
  if (findBlockProblems(content.blocks, known).length) {
    throw notFinished();
  }
  if ((await pluginProblemsOf(content.blocks, plugins)).length) {
    throw notFinished();
  }
  const { onlyPages, onlyEmails } = limitsOf(
    content.blocks,
    plugins,
    await readPageKnown(db, plugins.sources),
  );
  if (onlyPages && onlyEmails) {
    throw nowhere();
  }
}

/** A pattern can be for emails and for pages, so a block in it has to work where it can be. */
async function pluginProblemsOf(blocks: Block[], plugins: PluginBlocks) {
  const inEmails = await findPluginProblems({ blocks }, plugins);
  const real = inEmails.filter(({ problem }) => problem !== 'only-pages');
  const found = new Set(real.map(({ at }) => at));
  const onPages = findPagePluginProblems(blocks, plugins).filter(
    ({ at, problem }) => problem !== 'only-emails' && !found.has(at),
  );
  return [...real, ...onPages];
}

const write = (
  db: Kysely<Database>,
  request: Request,
  kind: Kind,
  subject: { id: string; name: string },
  details = {},
) => record(db, { kind, userId: request.user.id, subject, details, address: request.ip });

export const noPattern = () => fail(404, 'This pattern does not exist.', 'no-pattern');
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed');
const notFinished = () => fail(400, 'This pattern is not finished.', 'pattern-not-finished');
const nowhere = () =>
  fail(
    400,
    'This pattern has something for emails and something for landing pages, so nothing can have it.',
    'pattern-nowhere',
  );
const onlyForPages = () =>
  fail(
    409,
    'This pattern has something that only a landing page can have, and it is in an email.',
    'pattern-in-emails',
  );
const pluginGone = () =>
  fail(
    409,
    'An email with this pattern has a block of a plugin that does not work now.',
    'pattern-plugin-gone',
  );
const patternInside = () =>
  fail(400, 'A synced pattern cannot have another synced pattern in it.', 'pattern-in-pattern');
