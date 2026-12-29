import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { isTaken } from './errors.ts';
import type { Plugin } from './plugins.ts';
import { sure } from './sure.ts';
import { mostBytes, readTheme, ThemeError } from './theme-file.ts';
import { addContents, columns, removeContents, removeUnused } from './themes.ts';
import { writeZip } from './zip.ts';

/**
 * Puts the themes of a plugin in the table with the uploaded ones, so emails, pages and forms use
 * them in the same way. A theme that changed since the last start replaces the old one. Throws an
 * error with what is wrong, for whoever makes the plugin.
 */
export async function savePluginThemes(db: Kysely<Database>, { id, themes }: Plugin) {
  await db.transaction().execute(async (transaction) => {
    // Two copies of Vocator that start together wait for each other.
    await sql`lock table themes in share row exclusive mode`.execute(transaction);
    const plugin = (key: string) => `${id}:${key}`;
    // Before the others, because a new theme can have the name of one that is gone.
    await retire(
      transaction,
      (await themesOf(transaction, id)).filter(
        (row) => !themes.some(({ key }) => plugin(key) === row.plugin),
      ),
    );
    for (const { key, dir } of themes) {
      await save(transaction, plugin(key), key, dir);
    }
  });
}

/** Takes away the themes of plugins that are not installed any more. */
export async function retirePluginThemes(db: Kysely<Database>, installed: Plugin[]) {
  const ids = new Set(installed.map(({ id }) => id));
  await db.transaction().execute(async (transaction) => {
    await sql`lock table themes in share row exclusive mode`.execute(transaction);
    const rows = await themesOf(transaction);
    await retire(
      transaction,
      rows.filter(({ plugin }) => !ids.has(sure(sure(plugin).split(':')[0]))),
    );
  });
}

const themesOf = (db: Kysely<Database>, id?: string) =>
  db
    .selectFrom('themes')
    .select(['id', 'plugin'])
    .where('plugin', 'is not', null)
    .where('deletedAt', 'is', null)
    .$if(id !== undefined, (query) => query.where('plugin', 'like', `${id}:%`))
    .execute();

/** As when someone deletes a theme: what uses it keeps its look. */
async function retire(db: Kysely<Database>, rows: { id: string }[]) {
  if (!rows.length) {
    return;
  }
  for (const { id } of rows) {
    await db
      .updateTable('themes')
      .set({ deletedAt: new Date(), isDefault: false })
      .where('id', '=', id)
      .execute();
    await removeContents(db, id);
  }
  await removeUnused(db);
}

async function save(db: Kysely<Database>, plugin: string, key: string, dir: string) {
  const file = pack(dir);
  const old = await db
    .selectFrom('themes')
    .select(['id', 'file', 'deletedAt'])
    .where('plugin', '=', plugin)
    .executeTakeFirst();
  if (old && !old.deletedAt && file.equals(old.file)) {
    return;
  }
  if (file.length > mostBytes) {
    throw new Error(`The theme "${key}" is larger than ${mostBytes / 1024 / 1024} MB.`);
  }
  const read = await readTheme(file).catch((error) => {
    if (!(error instanceof ThemeError)) {
      throw error;
    }
    throw new Error(
      error.message.replace('The theme is not right.', `The theme "${key}" is not right.`),
    );
  });
  const values = { ...columns(read), file, changedBy: null };
  try {
    if (old) {
      // Also one that was gone, so the emails that kept it follow it again.
      await db
        .updateTable('themes')
        .set({ ...values, changedAt: sql`now()`, deletedAt: null })
        .where('id', '=', old.id)
        .execute();
      await removeContents(db, old.id);
      return await addContents(db, old.id, read);
    }
    const { id } = await db
      .insertInto('themes')
      .values({ ...values, plugin })
      .returning('id')
      .executeTakeFirstOrThrow();
    await addContents(db, id, read);
  } catch (error) {
    if (!isTaken(error)) {
      throw error;
    }
    throw new Error(
      `There is already a theme with the name "${read.theme.name}". Delete that one, or give the theme "${key}" another name.`,
    );
  }
}

/** The folder as a zip, which people can download too. In a fixed order, so it only differs when a file does. */
function pack(dir: string) {
  const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return writeZip(
    Object.fromEntries(
      paths.map((path) => [relative(dir, path).split(sep).join('/'), readFileSync(path)]),
    ),
  );
}
