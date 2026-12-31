import { Router, type RequestHandler, type Response } from 'express';
import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { filesDir, readWhole } from './files.ts';
import { mediaHeaders, pdfHeaders } from './headers.ts';
import { readAddress, type MediaType } from './media-address.ts';
import { addPlayButton, pictureTypes } from './picture-file.ts';
import { sendSocialIcon } from './social-icons.ts';
import { sure } from './sure.ts';

/** What the browser hears that a file is. It never looks at the file for this. */
const contentTypes: Record<MediaType, string> = { ...pictureTypes, pdf: 'application/pdf' };

interface Stored {
  type: MediaType;
  stored: string;
  address: string;
  hidden: boolean;
}

/**
 * Another file can come at an address, and one can go away, so browsers ask every time. When nothing
 * changed, they get a short answer without the file.
 */
const askAgain = { 'Cache-Control': 'public, no-cache' };
const forNobodyElse = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

function headersFor({ type, stored, address, hidden }: Stored, mark = '') {
  return {
    ...(type === 'pdf' ? pdfHeaders : mediaHeaders),
    ...askAgain,
    // What someone uploaded never changes on the disk, so its name there says which file it is.
    ETag: `"${stored.replace(/^.*\/|\.\w+$/g, '')}${mark}"`,
    'Content-Type': contentTypes[type],
    // An address only has plain letters, digits and lines.
    'Content-Disposition': `inline; filename="${address.replace(/^.*\//, '')}"`,
    ...(hidden && { 'X-Robots-Tag': 'noindex, nofollow, noarchive' }),
  };
}

const sendStored = (
  response: Response,
  { stored }: Stored,
  headers: Record<string, string>,
  next: (error?: unknown) => void,
) =>
  response.sendFile(
    stored,
    {
      ...{ root: filesDir(), cacheControl: false, lastModified: false, etag: false },
      // Only when the file is there.
      headers,
    },
    (error?: NodeJS.ErrnoException) => {
      // Someone who left does not need an answer any more.
      if (error && !response.headersSent) {
        next(error.code === 'ENOENT' ? undefined : error);
      }
    },
  );

/** The files themselves, at `/media/<address>`, for everyone and without a login. */
export function mediaRouter(db: Kysely<Database>) {
  const router = Router();
  router.get('/icons/:file', sendSocialIcon);
  router.get('/:address', async (request, response, next) => {
    const { addresses, play } = readAddress(request.params.address);
    if (!addresses.length) {
      return next();
    }
    const file = await db
      .selectFrom('mediaFiles')
      .select(['type', 'stored', 'address', 'hidden'])
      .where('address', 'in', addresses)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!file || (play && file.type === 'pdf')) {
      return next();
    }
    if (play) {
      return sendPlay(file, response);
    }
    sendStored(response, file, headersFor(file), next);
  });

  /** Many people open an email at the same time, so the last ones that were made stay here. */
  const made = new Map<string, Promise<Buffer>>();
  async function sendPlay(file: Stored, response: Response) {
    let play = made.get(file.stored);
    if (!play) {
      play = readWhole(file.stored).then(addPlayButton);
      made.set(file.stored, play);
      play.catch(() => made.delete(file.stored));
      if (made.size > 100) {
        made.delete(sure(made.keys().next().value));
      }
    }
    const data = await play;
    // Always a JPEG, whatever the picture is.
    response
      .set(headersFor({ ...file, type: 'jpg', address: `${file.address}.play.jpg` }, '-play'))
      .send(data);
  }
  // One answer for everything else, so it says nothing about which files there are.
  router.use((_request, response) => {
    response.set({ ...mediaHeaders, 'Cache-Control': 'no-store' });
    response.status(404).type('text').send('There is nothing at this address.');
  });
  return router;
}

/** Whoever may delete files, sees them in the bin. */
export const binPermission = 'emails.delete';

/**
 * Files in the bin, at `/media/trashed/<name>`, for who may see them there. Everyone else gets the same
 * answer as for an address with nothing, so this goes on to `mediaRouter`.
 */
export function trashedFile(
  db: Kysely<Database>,
  findUser: (...visit: Parameters<RequestHandler>) => Promise<User | null | undefined>,
): RequestHandler<{ name: string }> {
  return async (request, response, next) => {
    if (!response.locals.mayOpen || !request.headers.cookie) {
      return next();
    }
    const user = await findUser(request as never, response, next);
    if (!user?.may(binPermission)) {
      return next();
    }
    const file = await db
      .selectFrom('mediaFiles')
      .select(['type', 'stored', 'address', 'hidden'])
      .where('address', '=', `trashed/${request.params.name}`)
      .where(sql<boolean>`deleted_at is not null`)
      .executeTakeFirst();
    if (!file) {
      return next();
    }
    sendStored(response, file, { ...headersFor(file), ...forNobodyElse }, next);
  };
}
