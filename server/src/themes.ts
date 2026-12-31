import express, { Router, type Request, type RequestHandler } from 'express';
import {
  sql,
  type ColumnType,
  type Generated,
  type Kysely,
  type RawBuilder,
  type SqlBool,
} from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { putInBin, type BinKind, freeName } from './bin.ts';
import { byPerson } from './by.ts';
import { newContent, Words, type Content } from './email-content.ts';
import { fillHtml, render } from './email-render.ts';
import { ownLook, type Theme } from './email-style.ts';
import { fail, isTaken } from './errors.ts';
import { addFile } from './files.ts';
import { lookOf, vocatorLook } from './form-style.ts';
import { guard } from './guards.ts';
import { previewHeaders } from './headers.ts';
import { addMediaFile, picturesOf, placeFor } from './media-files.ts';
import { readContent, withPatterns } from './pattern-blocks.ts';
import { notAllowed } from './permissions.ts';
import type { Maker } from './plugin-blocks.ts';
import type { Plugin } from './plugins.ts';
import { mostBytes, prepare, readTheme, type ReadTheme } from './theme-file.ts';
import { writeZip } from './zip.ts';

/** Everything that an email needs from its theme. */
export interface UsedTheme {
  theme: Theme;
  css: string;
}

declare module '@vocator/plugin-kit/server' {
  interface Database {
    themes: {
      id: Generated<string>;
      name: string;
      theme: Theme;
      css: string;
      file: Buffer;
      isDefault: Generated<boolean>;
      createdAt: Generated<Date>;
      changedBy: string | null;
      changedAt: Generated<Date>;
      deletedAt: ColumnType<Date | null, never, Date | RawBuilder<Date> | null>;
      /** The plugin that brought it, and its folder there: `hello:harbor`. */
      plugin: string | null;
    };
    emailTemplates: {
      id: Generated<string>;
      themeId: string | null;
      name: string;
      content: Content;
      createdBy: string | null;
      createdAt: Generated<Date>;
      /** It is in the bin. */
      deletedAt: ColumnType<Date | null, never, Date | RawBuilder<Date> | null>;
    };
  }
}

const Id = z.object({ id: z.uuid() });
const Default = z.object({ id: z.uuid().nullable() });
const NewTemplate = z.object({
  email: z.uuid(),
  name: Words(200).pipe(z.string().trim().min(1)),
  /** What someone has on their screen, so nobody saves what they did not see. */
  revision: z.string().max(32).optional(),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
}

/** Whoever works with emails, landing pages or forms needs the themes too. */
const reader = guard(({ user }) => {
  const needed = ['emails.view', 'pages.view', 'forms.view', 'themes.manage'];
  if (!needed.some(user.may)) {
    throw notAllowed();
  }
});

/** Only after the permission, so nobody else can send something this large. */
const zipFile: RequestHandler = express.raw({ type: 'application/zip', limit: mostBytes });

/** The routes of themes, at `/auth/api/themes`. */
export function themesRouter({ db, allow, plugins }: Options & { plugins: Plugin[] }) {
  const router = Router();

  /** Who brought a theme, for the screen. */
  function pluginOf(plugin: string | null) {
    const found = plugin && plugins.find(({ id }) => id === plugin.split(':')[0]);
    return found ? { title: found.title, titles: found.titles } : null;
  }

  /** What someone can choose from, and the templates that people saved themselves. */
  router.get('/', reader, async ({ user }, response) => {
    const themes = await db
      .selectFrom('themes')
      .leftJoin('users', 'users.id', 'themes.changedBy')
      .select(['themes.id', 'theme', 'isDefault', 'changedAt', 'users.name as changedBy'])
      .select('plugin')
      .select(
        sql<number>`(
          select count(*)::int from emails
          where draft->>'theme' = themes.id::text and deleted_at is null
        )`.as('emails'),
      )
      .select(
        sql<number>`(select count(*)::int from pages
          where draft->>'theme' = themes.id::text and deleted_at is null)`.as('pages'),
      )
      .select(
        sql<number>`(select count(*)::int from forms
          where draft->>'theme' = themes.id::text and deleted_at is null)`.as('forms'),
      )
      .where('deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['themes.name']))
      .execute();
    const templates = await db
      .selectFrom('emailTemplates')
      .leftJoin('themes', (join) =>
        join.on(sql`themes.id::text`, '=', sql`email_templates.content->>'theme'`),
      )
      .leftJoin('users', 'users.id', 'emailTemplates.createdBy')
      .select(['emailTemplates.id', 'emailTemplates.name', 'themeId', 'createdBy'])
      .select(['themes.name as theme', 'themes.id as usedId', 'users.name as maker'])
      .select(sql<boolean>`themes.deleted_at is not null`.as('isDeleted'))
      .where('emailTemplates.deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['emailTemplates.name']))
      .execute();
    const own = {
      ...{ id: null, theme: ownLook, changedAt: null, changedBy: null, plugin: null },
      isDefault: !themes.some(({ isDefault }) => isDefault),
      emails: await countPlain('emails'),
      pages: await countPlain('pages'),
      forms: await countPlain('forms'),
    };
    response.json({
      themes: [own, ...themes].map((theme) => ({
        ...theme,
        plugin: pluginOf(theme.plugin),
        templates: templates
          .filter(({ themeId }) => themeId && themeId === theme.id)
          .map(({ id, name }) => ({ id, name })),
      })),
      saved: templates
        .filter(({ themeId }) => !themeId)
        .map(({ id, name, theme, usedId, isDeleted, maker, createdBy }) => ({
          ...{ id, name, theme, maker },
          /** The theme that it uses, or `null` for the look of Vocator itself. */
          usedTheme: usedId,
          themeIsDeleted: isDeleted,
          mayDelete:
            user.may('themes.manage') || (user.may('emails.edit') && createdBy === user.id),
        })),
    });
  });

  async function countPlain(kind: 'emails' | 'pages' | 'forms') {
    const { count } = await db
      .selectFrom(kind)
      .select(sql<number>`count(*)::int`.as('count'))
      .where(sql`draft->>'theme'`, 'is', null)
      .where(sql<SqlBool>`deleted_at is null`)
      .executeTakeFirstOrThrow();
    return count;
  }

  router.post('/', allow('themes.manage'), zipFile, async (request, response) => {
    const { file, ...read } = await readFile(request);
    const id = await save(async (transaction) => {
      const { id } = await transaction
        .insertInto('themes')
        .values({ ...columns(read), file, changedBy: request.user.id })
        .returning('id')
        .executeTakeFirstOrThrow();
      await addContents(transaction, id, read);
      await write(transaction, request, 'theme.added', { id, name: read.theme.name });
      return id;
    });
    response.status(201).json({ id });
  });

  // Before the routes with an id. Without an id, it is the look of Vocator itself.
  router.put('/default', allow('themes.manage'), async (request, response) => {
    const { id } = Default.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      // Two people who choose at once wait for each other, because only one theme can have it.
      await sql`lock table themes in share row exclusive mode`.execute(transaction);
      const old = await transaction
        .updateTable('themes')
        .set({ isDefault: false })
        .where('isDefault', '=', true)
        .returning('id')
        .executeTakeFirst();
      let { name } = ownLook;
      if (id) {
        const theme = await transaction
          .updateTable('themes')
          .set({ isDefault: true })
          .where('id', '=', id)
          .where('deletedAt', 'is', null)
          .returning('name')
          .executeTakeFirst();
        if (!theme) {
          throw noTheme();
        }
        name = theme.name;
      }
      if ((old?.id ?? null) === id) {
        return;
      }
      await write(transaction, request, 'theme.default', { ...(id && { id }), name });
    });
    response.json({ id });
  });

  // For whoever starts to design one.
  router.get('/own/file', allow('themes.manage'), (_request, response) => {
    const json = JSON.stringify(ownLook, null, 2);
    response.attachment('Vocator.zip').send(writeZip({ 'theme.json': `${json}\n` }));
  });

  /** Also a deleted one, for the emails that still have it. */
  router.get('/:id', reader, async (request, response) => {
    const { id } = Id.parse(request.params);
    const found = await db
      .selectFrom('themes')
      .select(['id', 'theme', 'css', 'deletedAt'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!found) {
      throw noTheme();
    }
    const { deletedAt, ...theme } = found;
    response.json({ ...theme, deleted: deletedAt !== null });
  });

  router.get('/:id/file', allow('themes.manage'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const theme = await db
      .selectFrom('themes')
      .select(['name', 'file'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!theme) {
      throw noTheme();
    }
    const name = theme.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'theme';
    response.attachment(`${name}.zip`).type('application/zip').send(theme.file);
  });

  /** Drafts follow the new one. Published versions and emails from its old templates stay. */
  router.put('/:id', allow('themes.manage'), zipFile, async (request, response) => {
    const { id } = Id.parse(request.params);
    const { file, ...read } = await readFile(request);
    await save(async (transaction) => {
      const old = await transaction
        .selectFrom('themes')
        .select(['name', 'plugin'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noTheme();
      }
      if (old.plugin) {
        throw ofPlugin();
      }
      await transaction
        .updateTable('themes')
        .set({ ...columns(read), file, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      await removeContents(transaction, id);
      await addContents(transaction, id, read);
      const { name } = read.theme;
      const details = old.name !== name ? { name: [old.name, name] } : {};
      await write(transaction, request, 'theme.replaced', { id, name }, details);
    });
    response.json({ id });
  });

  /**
   * An email never changes because someone deletes its theme. So a theme that is still used stays
   * in the table, where nobody can choose it any more.
   */
  router.delete('/:id', allow('themes.manage'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const theme = await transaction
        .updateTable('themes')
        // It still knows that it was the default, until someone chooses another one.
        .set({ deletedAt: sql<Date>`now()` })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .returning(['name', 'plugin'])
        .executeTakeFirst();
      if (!theme) {
        return;
      }
      if (theme.plugin) {
        throw ofPlugin();
      }
      await transaction
        .updateTable('emailTemplates')
        .set({ deletedAt: sql<Date>`now()` })
        .where('themeId', '=', id)
        .execute();
      await putInBin(transaction, { kind: 'theme', id, name: theme.name }, byPerson(request));
      await write(transaction, request, 'theme.deleted', { id, name: theme.name });
    });
    response.json({ id });
  });

  /** Two themes with the same name would look the same in a list. */
  async function save<T>(work: (transaction: Kysely<Database>) => Promise<T>) {
    try {
      return await db.transaction().execute(work);
    } catch (error) {
      if (!isTaken(error)) {
        throw error;
      }
      throw fail(409, 'There is already a theme with this name.', 'theme-exists');
    }
  }

  return router;
}

/** The routes of templates, at `/auth/api/templates`. The list is with the themes. */
export function templatesRouter({ db, allow, maker }: Options & { maker: Maker }) {
  const router = Router();

  // A page of its own, for in a frame. It is for nobody yet, so fields have their fallbacks.
  router.get('/:id/preview', reader, async (request, response) => {
    const { id } = Id.parse(request.params);
    const content = await withPatterns(db, (await startContent(db, id)).content);
    const { theme, css } = await themeOf(db, content);
    const pictures = await picturesOf(db, content);
    const { html } = await render(content, { ...theme, css }, { ...maker, pictures });
    response.set(previewHeaders).type('html').send(fillHtml(html, {}));
  });

  /** Saves the draft of an email to start others from. */
  router.post('/', allow('emails.edit'), async (request, response) => {
    const { email: emailId, name, revision } = NewTemplate.parse(request.body);
    const id = await db.transaction().execute(async (transaction) => {
      const email = await transaction
        .selectFrom('emails')
        .select(['name', 'draft', 'revision'])
        .where('id', '=', emailId)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!email) {
        throw fail(404, 'This email does not exist.', 'no-email');
      }
      if (revision && revision !== email.revision) {
        throw fail(409, 'Someone else changed this draft.', 'draft-changed');
      }
      const { id } = await transaction
        .insertInto('emailTemplates')
        .values({ name, content: email.draft, createdBy: request.user.id })
        .returning('id')
        .executeTakeFirstOrThrow()
        .catch((error) => {
          if (!isTaken(error)) {
            throw error;
          }
          throw fail(409, 'There is already a template with this name.', 'template-exists');
        });
      await write(transaction, request, 'template.made', { id, name }, { copyOf: email.name });
      return id;
    });
    response.status(201).json({ id });
  });

  const mayDelete = guard(({ user }) => {
    if (!user.may('emails.edit') && !user.may('themes.manage')) {
      throw notAllowed();
    }
  });
  /** In the bin. Of someone else, only for whoever manages themes. Those of a theme go with the theme. */
  router.delete('/:id', mayDelete, async (request, response) => {
    const { id } = Id.parse(request.params);
    const { user } = request;
    await db.transaction().execute(async (transaction) => {
      const template = await transaction
        .updateTable('emailTemplates')
        .set({ deletedAt: sql<Date>`now()` })
        .where('id', '=', id)
        .where('themeId', 'is', null)
        .where('deletedAt', 'is', null)
        .returning(['name', 'createdBy'])
        .executeTakeFirst();
      if (!template) {
        return;
      }
      if (!user.may('themes.manage') && template.createdBy !== user.id) {
        throw notAllowed();
      }
      const { name, createdBy: ownerId } = template;
      await putInBin(transaction, { kind: 'template', id, name, ownerId }, byPerson(request));
      await write(transaction, request, 'template.deleted', { id, name });
    });
    response.json({ id });
  });

  return router;
}

/** Two templates with one name would look the same in a list, so a restored one can get a number. */
export const templateInBin: BinKind = {
  ...{ id: 'template', permission: 'themes.manage', ownPermission: 'emails.edit' },
  async restore(db, id) {
    // Someone who saves a template with this name at the same moment waits.
    await sql`lock table email_templates in share row exclusive mode`.execute(db);
    const { name } = await db
      .selectFrom('emailTemplates')
      .select('name')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    const others = await db
      .selectFrom('emailTemplates')
      .select('name')
      .where('themeId', 'is', null)
      .where('deletedAt', 'is', null)
      .execute();
    const free = freeName(
      name,
      others.map(({ name }) => name),
    );
    await db
      .updateTable('emailTemplates')
      .set({ deletedAt: null, name: free })
      .where('id', '=', id)
      .execute();
    return free;
  },
  erase: (db, id) => db.deleteFrom('emailTemplates').where('id', '=', id).execute(),
};

/** The most characters in the name of a theme. */
const mostName = 100;

/** Its templates and patterns wait with it. What still uses it after that keeps its look. */
export const themeInBin: BinKind = {
  ...{ id: 'theme', permission: 'themes.manage' },
  async restore(db, id) {
    // Someone who adds a theme with this name, or chooses a default, at the same moment waits.
    await sql`lock table themes in share row exclusive mode`.execute(db);
    const { name, theme } = await db
      .selectFrom('themes')
      .select(['name', 'theme'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    const others = await db
      .selectFrom('themes')
      .select('name')
      .where('deletedAt', 'is', null)
      .execute();
    const free = freeName(
      name,
      others.map(({ name }) => name),
      mostName,
    );
    // Its names in other languages would look the same as those of the other one.
    const renamed = free === name ? theme : { ...theme, name: free, names: undefined };
    await db
      .updateTable('themes')
      .set({ deletedAt: null, name: free, theme: renamed })
      .where('id', '=', id)
      .execute();
    await db
      .updateTable('emailTemplates')
      .set({ deletedAt: null })
      .where('themeId', '=', id)
      .execute();
    return free;
  },
  async erase(db, id) {
    await db.updateTable('themes').set({ isDefault: false }).where('id', '=', id).execute();
    await removeContents(db, id);
    await removeUnused(db);
  },
};

/**
 * What a new email starts with: a template, or empty with this theme. Without a choice, that is the
 * theme for new emails.
 */
export async function startContent(
  db: Kysely<Database>,
  templateId?: string,
  themeId?: string | null,
) {
  if (templateId) {
    const template = await db
      .selectFrom('emailTemplates')
      .select(['name', 'content'])
      .where('id', '=', templateId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!template) {
      throw fail(404, 'This template does not exist.', 'no-template');
    }
    // Every block gets a new id. The pictures stay the same.
    const content = prepare(
      await readContent(db, template.content),
      (picture) => picture,
    ) as Content;
    return { name: template.name, content };
  }
  if (themeId) {
    const theme = await db
      .selectFrom('themes')
      .select('id')
      .where('id', '=', themeId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!theme) {
      throw noTheme();
    }
  }
  const theme = themeId === undefined ? await defaultTheme(db) : themeId ? { theme: themeId } : {};
  return { name: undefined, content: { ...newContent(), ...theme } };
}

/** The theme that something new starts with. Without one, it has the look of Vocator itself. */
export async function defaultTheme(db: Kysely<Database>): Promise<{ theme?: string }> {
  const theme = await db
    .selectFrom('themes')
    .select('id')
    .where('isDefault', '=', true)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  return theme ? { theme: theme.id } : {};
}

/** The theme of an email. Without one, or when it is gone, that is the look of Vocator itself. */
export async function themeOf(
  db: Kysely<Database>,
  { theme: id }: Pick<Content, 'theme'>,
): Promise<UsedTheme> {
  const found =
    id &&
    (await db
      .selectFrom('themes')
      .select(['theme', 'css'])
      .where('id', '=', id)
      .executeTakeFirst());
  return found || { theme: ownLook, css: '' };
}

/** The look that a form gets from its theme. Without one, that is the look of Vocator itself. */
export const formLookOf = async (db: Kysely<Database>, { theme }: { theme?: string }) =>
  theme ? lookOf((await themeOf(db, { theme })).theme) : vocatorLook;

async function readFile({ body }: Request) {
  if (!Buffer.isBuffer(body)) {
    throw fail(400, 'Send a zip file.', 'check-input');
  }
  return { file: body, ...(await readTheme(body)) };
}

export const columns = ({ theme, css }: ReadTheme) => ({ name: theme.name, theme, css });

export async function addContents(
  db: Kysely<Database>,
  themeId: string,
  { templates, patterns, pictures }: ReadTheme,
) {
  if (pictures.length) {
    const placed = pictures.map((picture) => ({ ...picture, stored: placeFor(picture.type) }));
    for (const { data, stored } of placed) {
      await addFile(stored, data);
    }
    for (const { data, ...picture } of placed) {
      await addMediaFile(db, { ...picture, size: data.length, createdBy: null });
    }
  }
  if (patterns.length) {
    await db
      .insertInto('themePatterns')
      .values(patterns.map((pattern) => ({ ...pattern, themeId })))
      .execute();
  }
  if (!templates.length) {
    return;
  }
  await db
    .insertInto('emailTemplates')
    .values(
      templates.map(({ name, content }) => ({
        ...{ name, themeId },
        content: { ...content, theme: themeId },
        createdBy: null,
      })),
    )
    .execute();
}

/** Its templates and patterns. The pictures can be in emails that someone made from them. */
export async function removeContents(db: Kysely<Database>, themeId: string) {
  await db.deleteFrom('emailTemplates').where('themeId', '=', themeId).execute();
  await db.deleteFrom('themePatterns').where('themeId', '=', themeId).execute();
}

/** Removes the deleted themes that nothing uses any more, also the ones from before. Not from the bin. */
export async function removeUnused(db: Kysely<Database>) {
  await sql`
    delete from themes where deleted_at is not null
      and not exists (select from bin_items where kind = 'theme' and item_id = themes.id::text)
      and not exists (select from emails where draft->>'theme' = themes.id::text)
      and not exists (select from email_versions where content->>'theme' = themes.id::text)
      and not exists (select from email_templates where content->>'theme' = themes.id::text)
      and not exists (select from pages
        where themes.id::text in (draft->>'theme', published->>'theme'))
      and not exists (select from forms
        where themes.id::text in (draft->>'theme', published->>'theme'))
  `.execute(db);
}

const write = (
  db: Kysely<Database>,
  request: Request,
  kind: Kind,
  subject: { id?: string; name: string },
  details = {},
) => record(db, { kind, userId: request.user.id, subject, details, address: request.ip });

/** It would be back at the next start. */
const ofPlugin = () =>
  fail(409, 'A plugin brought this theme, so only the plugin can change it.', 'plugin-theme');

export const noTheme = () => fail(404, 'This theme does not exist.', 'no-theme');
