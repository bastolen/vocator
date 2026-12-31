import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { sql } from 'kysely';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { connect, migrate } from './database.ts';
import {
  checkFilesDir,
  filesDir,
  readPart,
  readWhole,
  removeDeletedFiles,
  writePart,
} from './files.ts';
import { migrations } from './migrations/index.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

async function addPicture() {
  const body = await sharp({
    create: { width: 60, height: 40, channels: 3, background: 'red' },
  })
    .jpeg()
    .toBuffer();
  const headers = { 'Content-Type': 'image/jpeg' };
  const response = await admin('/auth/api/files', {
    ...{ method: 'POST', body: body as BodyInit, headers },
  });
  expect(response.status).toBe(201);
  const { id, path }: { id: string; path: string } = await response.json();
  const { stored } = await db
    .selectFrom('mediaFiles')
    .select('stored')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return { id, address: vocator.publicUrl + path, place: join(filesDir(), stored) };
}

/** A database from before the folder, with a picture and two pieces of an import. */
async function oldDatabase() {
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  onTestFinished(async () => {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  });
  const before = Object.entries(migrations).filter(([name]) => name < '0081');
  await migrate(old, 'migrations', Object.fromEntries(before));
  const [picture, file] = [crypto.randomUUID(), crypto.randomUUID()];
  await sql`
    insert into pictures (id, name, type, width, height, size, data)
    values (${picture}, 'Clay', 'png', 1, 1, 3, ${Buffer.from([0, 1, 255])})`.execute(old);
  await sql`
    insert into contact_imports (id, name, user_name, status)
    values (${file}, 'a.csv', 'Ada', 'ready')`.execute(old);
  await sql`
    insert into contact_import_files values (${file}, 0, ${Buffer.from('Email\n')}),
      (${file}, 6, ${Buffer.from('a@example.com')})`.execute(old);
  return { old, picture, file };
}

test('files move from the database to the folder', async () => {
  const { old, picture, file } = await oldDatabase();
  await migrate(old, 'migrations', migrations);
  expect(await readWhole(`pictures/${picture}.png`)).toEqual(Buffer.from([0, 1, 255]));
  expect((await readWhole(`imports/${file}`)).toString()).toBe('Email\na@example.com');
  await old.deleteFrom('mediaFiles').execute();
  await old.deleteFrom('contactImports').execute();
  await removeDeletedFiles(old);
  expect(existsSync(join(filesDir(), `pictures/${picture}.png`))).toBe(false);
  expect(existsSync(join(filesDir(), `imports/${file}`))).toBe(false);
});

test('everything stays in the database when the folder does not work', async () => {
  const { old, picture } = await oldDatabase();
  const folder = filesDir();
  process.env.FILES_DIR = join(folder, 'a-file');
  await writeFile(process.env.FILES_DIR, '');
  try {
    await expect(migrate(old, 'migrations', migrations)).rejects.toThrow();
  } finally {
    process.env.FILES_DIR = folder;
  }
  const { rows } = await sql<{ data: Buffer }>`
    select data from pictures where id = ${picture}`.execute(old);
  expect(rows).toEqual([{ data: Buffer.from([0, 1, 255]) }]);
});

test('a deleted picture is gone from the folder, and is never deleted too early', async () => {
  const { id, address, place } = await addPicture();
  const loaded = await fetch(address);
  expect(Buffer.from(await loaded.arrayBuffer())).toEqual(await readFile(place));
  expect(loaded.headers.get('cache-control')).toBe('public, no-cache');
  const again = await fetch(address, {
    headers: { 'If-None-Match': loaded.headers.get('etag') ?? '', 'Cache-Control': 'max-age=0' },
  });
  expect(again.status).toBe(304);

  const failing = db.transaction().execute(async (transaction) => {
    await transaction.deleteFrom('mediaFiles').where('id', '=', id).execute();
    throw new Error('Something else went wrong.');
  });
  await expect(failing).rejects.toThrow('Something else');
  await removeDeletedFiles(db);
  expect((await fetch(address)).status).toBe(200);

  expect((await admin(`/auth/api/files/${id}`, { method: 'DELETE' })).status).toBe(200);
  expect((await admin(`/auth/api/bin/file/${id}`, { method: 'DELETE' })).status).toBe(200);
  expect(existsSync(place)).toBe(false);
  const gone = await fetch(address);
  expect([gone.status, gone.headers.get('cache-control')]).toEqual([404, 'no-store']);
  expect(gone.headers.get('etag')).not.toBe(loaded.headers.get('etag'));
});

test('a file that could not be deleted goes the next time', async () => {
  const { id, address, place } = await addPicture();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  const folder = join(filesDir(), 'pictures');
  await chmod(folder, 0o500);
  try {
    expect((await admin(`/auth/api/files/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await admin(`/auth/api/bin/file/${id}`, { method: 'DELETE' })).status).toBe(200);
  } finally {
    await chmod(folder, 0o700);
  }
  expect(log).toHaveBeenCalledOnce();
  expect(existsSync(place)).toBe(true);
  await removeDeletedFiles(db);
  expect((await fetch(address)).status).toBe(404);
});

test('visitors cannot reach anything but pictures', async () => {
  const id = crypto.randomUUID();
  await writePart(`imports/${id}`, 0, Buffer.from('Email\nsecret@example.com'));
  await mkdir(join(filesDir(), 'pictures'), { recursive: true });
  await writeFile(join(filesDir(), `pictures/${id}.csv`), 'secret');
  for (const path of [
    `/media/${id}`,
    `/media/${id}.csv`,
    `/media/..%2fimports%2f${id}`,
    `/media/%2e%2e/imports/${id}`,
    `/media/imports/${id}`,
  ]) {
    const response = await fetch(vocator.publicUrl + path, { redirect: 'manual' });
    expect(response.status, path).not.toBe(200);
    expect(await response.text(), path).not.toContain('secret');
  }
});

test('a part of a file replaces what an earlier try wrote', async () => {
  const path = `imports/${crypto.randomUUID()}`;
  await writePart(path, 0, Buffer.from('abc'));
  await writePart(path, 3, Buffer.from('wrong'));
  await writePart(path, 3, Buffer.from('def'));
  expect((await readPart(path, 2, 3)).toString()).toBe('cde');
  expect((await readPart(path, 6, 100)).toString()).toBe('ng');
});

test('says which folder it cannot write in', async () => {
  const folder = filesDir();
  process.env.FILES_DIR = join(folder, 'closed');
  await mkdir(process.env.FILES_DIR, { mode: 0o500 });
  try {
    await expect(checkFilesDir()).rejects.toThrow(`cannot save files in ${process.env.FILES_DIR}`);
  } finally {
    process.env.FILES_DIR = folder;
  }
  await checkFilesDir();
});
