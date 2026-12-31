import express, { Router, type RequestHandler } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { changes, record } from './activity.ts';
import { putInBin, type BinKind } from './bin.ts';
import { byPerson } from './by.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import { addFile, tryRemoveDeletedFiles } from './files.ts';
import { guard } from './guards.ts';
import {
  addMediaFile,
  addressBack,
  fileColumns,
  lockAddresses,
  mediaPath,
  placeFor,
  sitesOf,
  trashedAddress,
} from './media-files.ts';
import { switchHidden } from './media-switch.ts';
import { findMediaUses } from './media-uses.ts';
import { binPermission } from './media.ts';
import { checkPdf, isPdf } from './pdf-file.ts';
import { notAllowed } from './permissions.ts';
import { kindOf, remakeInTurn } from './picture-file.ts';
import { filesPerPage, pdfBytes, pictureLimits } from './picture-limits.ts';
import type { Maker } from './plugin-blocks.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid() });
const Name = Words(200).pipe(z.string().trim().min(1));
const Change = z.object({ name: Name, alt: Words(500).pipe(z.string().trim()) });
const Hide = z.object({
  hidden: z.boolean(),
  /** What a new version of an email says about itself, in the language of who does it. */
  note: Words(500).default(''),
});
const Search = z.object({
  search: Words(200).default(''),
  kind: z.enum(['picture', 'pdf']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

const withPath = <T extends { address: string }>(file: T) => ({ ...file, path: mediaPath(file) });

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  maker: Maker;
}

/** Whoever works with emails, forms or landing pages can choose files and add them. */
const oneOf = (...permissions: string[]) =>
  guard(({ user }) => {
    if (!permissions.some(user.may)) {
      throw notAllowed();
    }
  });
const viewer = oneOf('emails.view', 'forms.view', 'pages.view');
const editor = oneOf('emails.edit', 'forms.edit', 'pages.edit');

/** The routes of the library, at `/auth/api/files`. */
export function libraryRouter({ db, allow, maker }: Options) {
  const router = Router();

  router.get('/', viewer, async (request, response) => {
    const { search, kind, page } = Search.parse(request.query);
    const words = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
    const found = db
      .selectFrom('mediaFiles')
      .where('deletedAt', 'is', null)
      .where((is) => is.or([is('name', 'ilike', words), is('address', 'ilike', words)]))
      .$if(kind !== undefined, (query) => query.where('type', kind === 'pdf' ? '=' : '!=', 'pdf'));
    const files = await found
      .select(fileColumns)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .limit(filesPerPage)
      .offset((page - 1) * filesPerPage)
      .execute();
    const { total } = await found
      .select((row) => row.fn.countAll().as('total'))
      .executeTakeFirstOrThrow();
    // Links in emails need the whole address, which is the one that people copy too.
    const { publicUrl } = maker;
    response.json({ files: files.map(withPath), total: Number(total), publicUrl });
  });

  /** Every PDF, for whoever makes a link. */
  router.get('/pdfs', viewer, async (_request, response) => {
    const files = await db
      .selectFrom('mediaFiles')
      .select(['id', 'name', 'address'])
      .where('deletedAt', 'is', null)
      .where('type', '=', 'pdf')
      .orderBy(sql`lower(name)`)
      .orderBy('id')
      .limit(1000)
      .execute();
    response.json(
      files.map(({ id, name, address }) => ({
        ...{ id, name, path: mediaPath({ address }) },
        link: maker.publicUrl + mediaPath({ address }),
      })),
    );
  });

  // The body is the file itself, and its name is in a header.
  router.post('/', editor, fewAtOnce(), readFile, async (request, response) => {
    const body: unknown = request.body;
    // CodeQL does not know that a buffer is never a list.
    if (Array.isArray(body) || !Buffer.isBuffer(body) || !(isPdf(body) || kindOf(body))) {
      throw fail(400, 'This is not a JPEG, PNG, GIF, WebP or PDF file.', 'no-library-file');
    }
    if (!isPdf(body) && body.length > pictureLimits.bytes) {
      throw tooLarge();
    }
    const { data, ...made } = isPdf(body) ? checkPdf(body) : await remakeInTurn(body);
    const name = nameOf(request.get('File-Name'), made.type);
    const stored = placeFor(made.type);
    await addFile(stored, data);
    const file = await db.transaction().execute(async (transaction) => {
      const file = await addMediaFile(transaction, {
        ...{ ...made, name, stored, size: data.length, createdBy: request.user.id },
      });
      await record(transaction, {
        kind: 'file.added',
        userId: request.user.id,
        subject: { id: file.id, name },
        address: request.ip,
      });
      return file;
    });
    response.status(201).json(withPath(file));
  });

  // A block can still have the ID of a deleted file. This then gives the one that is at its address now.
  router.get('/:id', viewer, async (request, response) => {
    const { id } = Id.parse(request.params);
    const file = await db
      .selectFrom('mediaFiles')
      .select(fileColumns)
      .where('deletedAt', 'is', null)
      .where((is) =>
        is.or([
          is('id', '=', id),
          is('address', '=', is.selectFrom('mediaOldIds').select('address').where('id', '=', id)),
        ]),
      )
      .executeTakeFirst();
    if (!file) {
      throw noFile();
    }
    response.json(withPath(file));
  });

  /** Everything that has it, also emails that people got. */
  router.get('/:id/uses', viewer, async (request, response) => {
    const file = await find(Id.parse(request.params).id);
    const sites = await sitesOf(maker);
    response.json(await findMediaUses(db, file, { user: request.user, sites }));
  });

  router.put('/:id', editor, async (request, response) => {
    const { id } = Id.parse(request.params);
    const after = Change.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const before = await transaction
        .selectFrom('mediaFiles')
        .select(['name', 'alt'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!before) {
        throw noFile();
      }
      const details = changes(before, after);
      if (!Object.keys(details).length) {
        return;
      }
      await transaction.updateTable('mediaFiles').set(after).where('id', '=', id).execute();
      await record(transaction, {
        kind: 'file.changed',
        userId: request.user.id,
        subject: { id, name: after.name },
        details,
        address: request.ip,
      });
    });
    response.json({ id });
  });

  /** Its address changes, and Vocator puts the new one in what people work on and what is published. */
  router.put('/:id/hidden', editor, async (request, response) => {
    const { id } = Id.parse(request.params);
    const { hidden, note } = Hide.parse(request.body);
    const by = { ...byPerson(request), user: request.user, name: request.user.name };
    if (!(await switchHidden(db, id, hidden, { maker, by, note: note.trim() }))) {
      throw noFile();
    }
    response.json(withPath(await find(id)));
  });

  /**
   * It goes in the bin, whatever still has it. Its address is free from then on, and another file can
   * come there.
   */
  router.delete('/:id', allow(binPermission), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      await lockAddresses(transaction);
      const file = await transaction
        .selectFrom('mediaFiles')
        .select(['name', 'address', 'type', 'width', 'height', 'createdBy'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!file) {
        return;
      }
      const { name, address, type, width, height, createdBy } = file;
      await transaction
        .updateTable('mediaFiles')
        .set({ address: await trashedAddress(transaction, address, type), oldAddress: address })
        .set({ deletedAt: sql<Date>`now()` })
        .where('id', '=', id)
        .execute();
      await transaction.insertInto('mediaOldIds').values({ id, address, width, height }).execute();
      await putInBin(
        transaction,
        { kind: 'file', id, name, ownerId: createdBy },
        byPerson(request),
      );
      await record(transaction, {
        kind: 'file.deleted',
        userId: request.user.id,
        subject: { id, name },
        address: request.ip,
      });
    });
    response.json({ id });
  });

  async function find(id: string) {
    const file = await db
      .selectFrom('mediaFiles')
      .select(fileColumns)
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!file) {
      throw noFile();
    }
    return file;
  }

  return router;
}

const inBin = (db: Kysely<Database>, id: string) =>
  db
    .selectFrom('mediaFiles')
    .select(['alt', 'type', 'address', 'oldAddress'])
    .where('id', '=', id)
    .where('deletedAt', 'is not', null)
    .executeTakeFirst();

/** Which live file has an address now. */
const fileAt = (db: Kysely<Database>, address: string) =>
  db
    .selectFrom('mediaFiles')
    .select('id')
    .where('address', '=', address)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();

export const fileInBin: BinKind = {
  ...{ id: 'file', permission: binPermission },
  async about(db, id) {
    const file = await inBin(db, id);
    return file && { detail: file.alt || undefined, path: mediaPath(file) };
  },
  async warn(db, id) {
    const address = (await inBin(db, id))?.oldAddress;
    return address && (await fileAt(db, address)) ? { address } : undefined;
  },
  /**
   * It gets its old address back, or one with a number when another file is there by now. Everything
   * that had it goes on with that other file, so this one then also gets another ID.
   */
  async restore(db, id) {
    await lockAddresses(db);
    const file = sure(await inBin(db, id));
    const address = await addressBack(db, sure(file.oldAddress), file.type);
    const old = await db
      .selectFrom('mediaOldIds')
      .select('address')
      .where('id', '=', id)
      .executeTakeFirst();
    const isReplaced = old && (await fileAt(db, old.address));
    if (!isReplaced) {
      await db.deleteFrom('mediaOldIds').where('id', '=', id).execute();
    }
    await db
      .updateTable('mediaFiles')
      .set({ address, oldAddress: null, deletedAt: null })
      .$if(Boolean(isReplaced), (query) => query.set({ id: crypto.randomUUID() }))
      .where('id', '=', id)
      .execute();
  },
  // PostgreSQL writes down which file on the disk can go, in the same transaction.
  erase: (db, id) => db.deleteFrom('mediaFiles').where('id', '=', id).execute(),
  afterErase: tryRemoveDeletedFiles,
};

/** The name of the file without its ending, because that can be another one afterwards. */
function nameOf(header = '', type: string) {
  let name = '';
  try {
    name = decodeURIComponent(header);
  } catch {
    // Then it has no name.
  }
  const words = name.toWellFormed().replaceAll('\0', '').trim();
  return (
    words
      .replace(/(.)\.(jpe?g|png|gif|webp|pdf)$/i, '$1')
      .slice(0, 200)
      .toWellFormed() || (type === 'pdf' ? 'PDF' : 'Picture')
  );
}

const raw = express.raw({ type: () => true, limit: pdfBytes, inflate: false });

/** Stops reading as soon as it is too much. */
const readFile: RequestHandler = (request, response, next) =>
  raw(request, response, (error?: unknown) => {
    const tooMuch = (error as { status?: number } | undefined)?.status === 413;
    next(tooMuch ? tooLarge() : error);
  });

/** Every upload is in the memory until it is done, so one person gets three at the same time. */
function fewAtOnce(): RequestHandler {
  const busy = new Map<string, number>();
  return ({ user }, response, next) => {
    const now = busy.get(user.id) ?? 0;
    if (now >= 3) {
      throw fail(429, 'Wait until your other files are done.', 'too-many-pictures');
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

const tooLarge = () => fail(413, 'This file is too large.', 'picture-too-large');
export const noFile = () => fail(404, 'This file does not exist.', 'no-picture');
