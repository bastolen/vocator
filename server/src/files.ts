import { existsSync, constants } from 'node:fs';
import { access, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    deletedFiles: { path: string };
  }
}

/** Not when this file loads, because `.env` can still come after that. */
export const filesDir = () =>
  resolve(process.env.FILES_DIR || join(import.meta.dirname, '../../files'));

const placeOf = (path: string) => join(filesDir(), path);

/** Says it right away when Vocator cannot save files, instead of at the first upload. */
export async function checkFilesDir() {
  const folder = filesDir();
  try {
    await mkdir(folder, { recursive: true });
    await access(folder, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch (cause) {
    throw new Error(
      `Vocator cannot save files in ${folder}. Give the user that runs Vocator the right to write there.`,
      { cause },
    );
  }
}

/**
 * Saves a whole file, and only gives it its name when everything is on the disk. Do this before the row in
 * the database: a file without a row is never used, but a row without a file is a picture that is gone.
 */
export async function addFile(path: string, data: Buffer) {
  const place = placeOf(path);
  const unfinished = `${place}.${crypto.randomUUID()}.new`;
  await mkdir(dirname(place), { recursive: true });
  try {
    const file = await open(unfinished, 'wx');
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(unfinished, place);
  } catch (error) {
    await rm(unfinished, { force: true });
    throw error;
  }
}

export const readWhole = (path: string) => readFile(placeOf(path));

export const hasFile = (path: string) => existsSync(placeOf(path));

/** Writes a part of a file. What was there from an earlier try is replaced. */
export async function writePart(path: string, position: number, bytes: Buffer) {
  const place = placeOf(path);
  await mkdir(dirname(place), { recursive: true });
  const file = await open(place, constants.O_CREAT | constants.O_WRONLY, 0o600);
  try {
    for (let done = 0; done < bytes.length;) {
      const { bytesWritten } = await file.write(
        ...([bytes, done, bytes.length - done, position + done] as const),
      );
      done += bytesWritten;
    }
    await file.datasync();
  } finally {
    await file.close();
  }
}

/** Reads a part of a file, or less when it ends before that. */
export async function readPart(path: string, position: number, length: number) {
  const file = await open(placeOf(path));
  try {
    const bytes = Buffer.alloc(length);
    let done = 0;
    while (done < length) {
      const { bytesRead } = await file.read(bytes, done, length - done, position + done);
      if (!bytesRead) {
        break;
      }
      done += bytesRead;
    }
    return bytes.subarray(0, done);
  } finally {
    await file.close();
  }
}

/**
 * Deletes the files whose picture or import is gone. PostgreSQL writes them down in the same transaction,
 * see the migration 0081-files. So a file never disappears when that transaction fails, and what goes wrong
 * here happens again at the next time, or with `cleanup:run`.
 */
export async function removeDeletedFiles(db: Kysely<Database>) {
  await db.transaction().execute(async (transaction) => {
    const { rows } = await sql<{ path: string }>`
      select path from deleted_files for update skip locked`.execute(transaction);
    for (const { path } of rows) {
      await rm(placeOf(path), { force: true });
    }
    if (rows.length) {
      const paths = rows.map(({ path }) => path);
      await sql`delete from deleted_files where path = any(${paths})`.execute(transaction);
    }
  });
}

/** The same after a change that went well, which a file that stays a bit longer does not undo. */
export const tryRemoveDeletedFiles = (db: Kysely<Database>) =>
  removeDeletedFiles(db).catch((error) =>
    console.error('Could not delete a file. cleanup:run tries it again.', error),
  );
