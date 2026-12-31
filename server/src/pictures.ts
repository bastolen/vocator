import express, { Router, type NextFunction, type RequestHandler, type Response } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { changes, record } from './activity.ts';
import {
  leavesOf,
  picturesIn,
  Words,
  type Content,
  type PatternContent,
  type Problem,
} from './email-content.ts';
import { fail, isLinked } from './errors.ts';
import { addFile, filesDir, hasFile, readWhole, tryRemoveDeletedFiles } from './files.ts';
import type { FormContent } from './form-content.ts';
import { guard } from './guards.ts';
import { mediaHeaders } from './headers.ts';
import type { PageContent } from './page-content.ts';
import { notAllowed } from './permissions.ts';
import { addPlayButton, pictureTypes, remakeInTurn, type PictureType } from './picture-file.ts';
import { pictureLimits, picturesPerPage } from './picture-limits.ts';
import { sendSocialIcon } from './social-icons.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    pictures: {
      id: Generated<string>;
      name: string;
      alt: Generated<string>;
      // PostgreSQL refuses to change these.
      type: ColumnType<PictureType, PictureType, never>;
      width: ColumnType<number, number, never>;
      height: ColumnType<number, number, never>;
      size: ColumnType<number, number, never>;
      createdBy: string | null;
      createdAt: Generated<Date>;
    };
    emailVersionPictures: { versionId: string; pictureId: string };
  }
}

const Id = z.object({ id: z.uuid() });
const Name = Words(200).pipe(z.string().trim().min(1));
const Change = z.object({ name: Name, alt: Words(500).pipe(z.string().trim()) });
const Search = z.object({
  search: Words(200).default(''),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

/** A picture never changes, see the trigger `keep_picture`. */
const forever = { 'Cache-Control': 'public, max-age=31536000, immutable' };

const uuid = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}';
const fileName = new RegExp(`^(${uuid})(-play)?\\.(\\w+)$`);
const chosenPicture = new RegExp(`"picture":"(${uuid})"`, 'gi');
const writtenPicture = new RegExp(`/media/(${uuid})(?:-play)?\\.`, 'gi');

/** Everything but the picture itself. */
const columns = ['id', 'name', 'alt', 'type', 'width', 'height', 'size', 'createdAt'] as const;

/** Where everyone can load a picture. In an email, the address of this Vocator comes before it. */
export const mediaPath = ({ id, type }: { id: string; type: PictureType }) =>
  `/media/${id}.${type}`;

/** Where the picture itself is, in the folder for files. */
export const pictureFile = ({ id, type }: { id: string; type: string }) => `pictures/${id}.${type}`;

const withPath = <T extends { id: string; type: PictureType }>(picture: T) => ({
  ...picture,
  path: mediaPath(picture),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
}

/** Whoever works with emails, forms or landing pages can choose pictures and add them. */
const oneOf = (...permissions: string[]) =>
  guard(({ user }) => {
    if (!permissions.some(user.may)) {
      throw notAllowed();
    }
  });
const viewer = oneOf('emails.view', 'forms.view', 'pages.view');
const adder = oneOf('emails.edit', 'forms.edit', 'pages.edit');

/** The routes to manage pictures, at `/auth/api/pictures`. */
export function picturesRouter({ db, allow }: Options) {
  const router = Router();

  router.get('/', viewer, async (request, response) => {
    const { search, page } = Search.parse(request.query);
    const words = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
    const found = db.selectFrom('pictures').where('name', 'ilike', words);
    const pictures = await found
      .select(columns)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .limit(picturesPerPage)
      .offset((page - 1) * picturesPerPage)
      .execute();
    const { total } = await found
      .select((row) => row.fn.countAll().as('total'))
      .executeTakeFirstOrThrow();
    response.json({ pictures: pictures.map(withPath), total: Number(total) });
  });

  // The body is the file itself, and its name is in a header.
  router.post('/', adder, fewAtOnce(), readFile, async (request, response) => {
    const name = nameOf(request.get('Picture-Name'));
    const file: unknown = request.body;
    if (!Buffer.isBuffer(file)) {
      throw fail(400, 'Send the file itself.', 'no-picture-file');
    }
    const { data, ...made } = await remakeInTurn(file);
    const id = crypto.randomUUID();
    await addFile(pictureFile({ id, ...made }), data);
    const picture = await db.transaction().execute(async (transaction) => {
      const picture = await transaction
        .insertInto('pictures')
        .values({ ...made, id, name, size: data.length, createdBy: request.user.id })
        .returning(columns)
        .executeTakeFirstOrThrow();
      await record(transaction, {
        kind: 'picture.added',
        userId: request.user.id,
        subject: { id: picture.id, name },
        address: request.ip,
      });
      return picture;
    });
    response.status(201).json(withPath(picture));
  });

  router.get('/:id', viewer, async (request, response) => {
    const { id } = Id.parse(request.params);
    const picture = await db
      .selectFrom('pictures')
      .select(columns)
      .where('id', '=', id)
      .executeTakeFirst();
    if (!picture) {
      throw noPicture();
    }
    response.json(withPath(picture));
  });

  /** The emails that have it, in a version or in the draft, and everything else that has it. */
  router.get('/:id/uses', allow('emails.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const versions = await db
      .selectFrom('emailVersionPictures')
      .innerJoin('emailVersions', 'emailVersions.id', 'versionId')
      .innerJoin('emails', 'emails.id', 'emailId')
      .select(['emails.id', 'emails.name'])
      .select(sql<number[]>`array_agg(number order by number)`.as('numbers'))
      // One in the bin still needs the picture, because someone can restore it.
      .select(sql<boolean>`emails.deleted_at is not null`.as('inBin'))
      .where('pictureId', '=', id)
      .groupBy('emails.id')
      .orderBy('emails.name')
      .execute();
    // Nothing else in an email has the same id, so this also finds it in code.
    const has = (column: string) => sql<boolean>`${sql.raw(column)}::text like ${`%${id}%`}`;
    // What is in a deleted pattern is a part of the drafts that still point to it.
    const uses = (column: string) => sql<boolean>`(${has(column)} or exists (
      select from patterns where deleted_at is not null and ${has('patterns.published')}
        and ${sql.raw(column)}->'blocks' @> jsonb_build_array(jsonb_build_object('pattern', patterns.id::text))
    ))`;
    const drafts = await db
      .selectFrom('emails')
      .select(['id', 'name'])
      .where(uses('emails.draft'))
      .where('deletedAt', 'is', null)
      .orderBy('name')
      .execute();
    const templates = await db
      .selectFrom('emailTemplates')
      .select(['id', 'name'])
      .where(uses('email_templates.content'))
      .where('deletedAt', 'is', null)
      .orderBy('name')
      .execute();
    const patterns = await db
      .selectFrom('patterns')
      .select(['id', 'name'])
      .select(sql<boolean>`published is not null and ${has('published')}`.as('published'))
      .where('deletedAt', 'is', null)
      .where((row) => row.or([has('draft'), has('published')]))
      .orderBy('name')
      .execute();
    const ofThemes = await db
      .selectFrom('themePatterns')
      .innerJoin('themes', 'themes.id', 'themeId')
      .select(['themePatterns.id', sql<string>`about->>'name'`.as('name')])
      .where(has('theme_patterns.content'))
      .where('deletedAt', 'is', null)
      .execute();
    const ready = ofThemes.map((pattern) => ({ ...pattern, published: false }));
    // The draft of one in the bin does not keep a picture, but what was published does.
    const isUsed = sql<boolean>`(
      (deleted_at is null and ${has('draft')}) or (published is not null and ${has('published')})
    )`;
    const forms = await db
      .selectFrom('forms')
      .select(['id', 'name'])
      .select(sql<boolean>`published is not null and ${has('published')}`.as('published'))
      .select(sql<boolean>`deleted_at is not null`.as('inBin'))
      .where(isUsed)
      .orderBy('name')
      .execute();
    const pages = await db
      .selectFrom('pages')
      .select(['id', 'name'])
      .select(sql<boolean>`published is not null and ${has('published')}`.as('published'))
      .select(sql<boolean>`deleted_at is not null`.as('inBin'))
      .where(isUsed)
      .orderBy('name')
      .execute();
    response.json({
      ...{ versions, drafts, templates, patterns: [...patterns, ...ready] },
      // Whoever may not see these still hears it when a published one needs the picture.
      forms: request.user.may('forms.view') ? forms : [],
      pages: request.user.may('pages.view') ? pages : [],
    });
  });

  router.put('/:id', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const after = Change.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const before = await transaction
        .selectFrom('pictures')
        .select(['name', 'alt'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!before) {
        throw noPicture();
      }
      const details = changes(before, after);
      if (!Object.keys(details).length) {
        return;
      }
      await transaction.updateTable('pictures').set(after).where('id', '=', id).execute();
      await record(transaction, {
        kind: 'picture.changed',
        userId: request.user.id,
        subject: { id, name: after.name },
        details,
        address: request.ip,
      });
    });
    response.json({ id });
  });

  // A draft or a template does not keep a picture from being deleted. It cannot be published until
  // someone chooses another one.
  router.delete('/:id', allow('emails.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const picture = await transaction
        .deleteFrom('pictures')
        .where('id', '=', id)
        .returning('name')
        .executeTakeFirst()
        .catch((error) => {
          if (!isLinked(error)) {
            throw error;
          }
          throw fail(409, 'Something that is published has this picture.', 'picture-in-version');
        });
      if (!picture) {
        return;
      }
      await record(transaction, {
        kind: 'picture.deleted',
        userId: request.user.id,
        subject: { id, name: picture.name },
        address: request.ip,
      });
    });
    await tryRemoveDeletedFiles(db);
    response.json({ id });
  });

  return router;
}

/**
 * The pictures themselves, at `/media/<id>.<type>`, for everyone and without a login. A picture that is
 * deleted has no file any more, so this never asks the database.
 */
export function mediaRouter() {
  const router = Router();
  router.get('/icons/:file', sendSocialIcon);
  router.get('/:file', async (request, response, next) => {
    const [, id, play, type] = request.params.file.match(fileName) ?? [];
    if (!id || !type || !Object.hasOwn(pictureTypes, type)) {
      return next();
    }
    if (play) {
      return sendPlay(id, type, response, next);
    }
    response.sendFile(
      pictureFile({ id, type }),
      {
        ...{ root: filesDir(), cacheControl: false, lastModified: false, etag: false },
        // Only when the file is there.
        headers: { ...mediaHeaders, ...forever, ETag: `"${id}"` },
      },
      (error?: NodeJS.ErrnoException) => {
        // Someone who left does not need an answer any more.
        if (error && !response.headersSent) {
          next(error.code === 'ENOENT' ? undefined : error);
        }
      },
    );
  });

  /** Many people open an email at the same time, so the last ones that were made stay here. */
  const made = new Map<string, Promise<Buffer>>();
  async function sendPlay(id: string, type: string, response: Response, next: NextFunction) {
    // Always a JPEG, whatever the picture is.
    const file = Object.keys(pictureTypes)
      .map((type) => pictureFile({ id, type }))
      .find(hasFile);
    if (type !== 'jpg' || !file) {
      return next();
    }
    let play = made.get(id);
    if (!play) {
      play = readWhole(file).then(addPlayButton);
      made.set(id, play);
      play.catch(() => made.delete(id));
      if (made.size > 100) {
        made.delete(sure(made.keys().next().value));
      }
    }
    const data = await play;
    response
      .set(mediaHeaders)
      .set({ ...forever, ETag: `"${id}-play"` })
      .type(pictureTypes.jpg)
      .send(data);
  }
  // One answer for everything else, so it says nothing about which pictures there are.
  router.use((_request, response) => {
    response.set({ ...mediaHeaders, 'Cache-Control': 'no-store' });
    response.status(404).type('text').send('There is nothing at this address.');
  });
  return router;
}

/** What an email has to know about the pictures in its blocks. Deleted ones are not in it. */
export async function picturesOf(db: Kysely<Database>, { blocks }: Pick<Content, 'blocks'>) {
  const ids = leavesOf(blocks).flatMap((block) => picturesIn(block).map(({ picture }) => picture));
  if (!ids.length) {
    return new Map<string, never>();
  }
  const found = await db
    .selectFrom('pictures')
    .select(['id', 'type', 'width', 'height'])
    .where(sql<boolean>`id = any(${ids}::uuid[])`)
    .execute();
  return new Map(found.map((picture) => [picture.id, withPath(picture)]));
}

/** The places in an email where a picture was that someone deleted. */
export async function findGone(
  db: Kysely<Database>,
  content: Pick<Content, 'blocks' | 'mjml'>,
): Promise<Problem[]> {
  // The blocks behind code are not in the email.
  if (content.mjml !== undefined) {
    return [];
  }
  const pictures = await picturesOf(db, content);
  return leavesOf(content.blocks).flatMap((block) =>
    picturesIn(block).flatMap(({ picture }, index): Problem[] => {
      if (pictures.has(picture)) {
        return [];
      }
      const place = block.type === 'gallery' ? { place: index + 1 } : {};
      return [{ at: block.id, problem: 'gone', ...place }];
    }),
  );
}

/**
 * Writes down which pictures a version needs, so nobody can delete them. It keeps those of its
 * earlier HTML too, because people got that.
 */
export async function keepPictures(
  transaction: Kysely<Database>,
  versionId: string,
  { content, html }: { content: Content; html: unknown },
) {
  const found = await lockPictures(transaction, content, html);
  if (!found.length) {
    return;
  }
  await transaction
    .insertInto('emailVersionPictures')
    .values(found.map((pictureId) => ({ versionId, pictureId })))
    .onConflict((row) => row.doNothing())
    .execute();
}

/** The same for what is live of a pattern. */
export async function keepPatternPictures(
  transaction: Kysely<Database>,
  patternId: string,
  content: PatternContent,
) {
  const found = await lockPictures(transaction, content);
  await transaction.deleteFrom('patternPictures').where('patternId', '=', patternId).execute();
  if (!found.length) {
    return;
  }
  await transaction
    .insertInto('patternPictures')
    .values(found.map((pictureId) => ({ patternId, pictureId })))
    .execute();
}

/** The same for what is live of a form. */
export async function keepFormPictures(
  transaction: Kysely<Database>,
  formId: string,
  content: FormContent,
) {
  const found = await lockPictures(transaction, content);
  await transaction.deleteFrom('formPictures').where('formId', '=', formId).execute();
  if (!found.length) {
    return;
  }
  await transaction
    .insertInto('formPictures')
    .values(found.map((pictureId) => ({ formId, pictureId })))
    .execute();
}

/** The same for what is live of a landing page. Without content, it is offline. */
export async function keepPagePictures(
  transaction: Kysely<Database>,
  pageId: string,
  content?: PageContent,
) {
  const found = content ? await lockPictures(transaction, content) : [];
  await transaction.deleteFrom('pagePictures').where('pageId', '=', pageId).execute();
  if (!found.length) {
    return;
  }
  await transaction
    .insertInto('pagePictures')
    .values(found.map((pictureId) => ({ pageId, pictureId })))
    .execute();
}

/** The pictures in it that are there, also the ones that someone wrote as an address in code. */
async function lockPictures(
  transaction: Kysely<Database>,
  content: { blocks: unknown; mjml?: string },
  html?: unknown,
) {
  const find = (pattern: RegExp, value: unknown) =>
    [...JSON.stringify(value).matchAll(pattern)].map(([, id]) => sure(id).toLowerCase());
  const chosen = find(chosenPicture, content);
  const written = find(writtenPicture, [content, html ?? '']);
  const ids = [...new Set([...chosen, ...written])];
  if (!ids.length) {
    return [];
  }
  const found = await transaction
    .selectFrom('pictures')
    .select('id')
    .where(sql<boolean>`id = any(${ids}::uuid[])`)
    .forKeyShare()
    .execute();
  const there = new Set(found.map(({ id }) => id));
  // An address in code can be of another website. The blocks behind code are not in the email.
  if (content.mjml === undefined && chosen.some((id) => !there.has(id))) {
    throw fail(409, 'A picture in this was deleted. Choose another one.', 'picture-gone');
  }
  return found.map(({ id }) => id);
}

/** The name of the file without its ending, because that can be another one afterwards. */
function nameOf(header = '') {
  let name = '';
  try {
    name = decodeURIComponent(header);
  } catch {
    // Then it has no name.
  }
  const words = name.toWellFormed().replaceAll('\0', '').trim();
  return (
    words
      .replace(/(.)\.(jpe?g|png|gif|webp)$/i, '$1')
      .slice(0, 200)
      .toWellFormed() || 'Picture'
  );
}

const raw = express.raw({ type: () => true, limit: pictureLimits.bytes, inflate: false });

/** Stops reading as soon as it is too much. */
const readFile: RequestHandler = (request, response, next) =>
  raw(request, response, (error?: unknown) => {
    const tooMuch = (error as { status?: number } | undefined)?.status === 413;
    next(tooMuch ? fail(413, 'This file is too large.', 'picture-too-large') : error);
  });

/** Every upload is in the memory until it is done, so one person gets three at the same time. */
function fewAtOnce(): RequestHandler {
  const busy = new Map<string, number>();
  return ({ user }, response, next) => {
    const now = busy.get(user.id) ?? 0;
    if (now >= 3) {
      throw fail(429, 'Wait until your other pictures are done.', 'too-many-pictures');
    }
    busy.set(user.id, now + 1);
    response.once('close', () => {
      const left = sure(busy.get(user.id)) - 1;
      if (left) {
        busy.set(user.id, left);
      } else {
        busy.delete(user.id);
      }
    });
    next();
  };
}

const noPicture = () => fail(404, 'This picture does not exist.', 'no-picture');
