import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { Content } from './email-content.ts';
import { render, type Pieces } from './email-render.ts';
import { carryFixes } from './link-fixes.ts';
import { keepHtmlFiles, picturesOf } from './media-files.ts';
import { withPatterns } from './pattern-blocks.ts';
import type { Maker } from './plugin-blocks.ts';
import type { UsedTheme } from './themes.ts';

// pg would turn a list into a list of PostgreSQL, so it has to be written as text.
type List<T> = ColumnType<T, string, never>;

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Finished HTML with its plain text, each only once. PostgreSQL refuses every change. */
    emailHtml: {
      id: Generated<string>;
      hash: ColumnType<Buffer, never, never>;
      html: List<Pieces>;
      plain: List<Pieces>;
      createdAt: Generated<Date>;
    };
    /** All the HTML that a version had. The newest one is what people get now. */
    emailVersionHtml: {
      id: Generated<string>;
      versionId: string;
      htmlId: string;
      createdAt: Generated<Date>;
    };
  }
}

export interface Finished {
  html: Pieces;
  plain: Pieces;
}

/** Makes the HTML and the plain text, with what is in the synced patterns now. */
export async function finish(
  db: Kysely<Database>,
  content: Content,
  { theme, css }: UsedTheme,
  maker: Maker,
) {
  const all = await withPatterns(db, content);
  const pictures = await picturesOf(db, all);
  return { content: all, ...(await render(all, { ...theme, css }, { ...maker, pictures })) };
}

/**
 * Do this first in a transaction that makes or deletes finished HTML. `one` is for publishing one
 * email, which others can do at the same time. `all` waits until nobody else is busy, and then
 * nobody starts. The rows of emails are locked after this, so two people never wait for each other.
 */
export const lockHtml = (transaction: Kysely<Database>, what: 'one' | 'all') =>
  sql`lock table email_html in ${sql.raw(what === 'one' ? 'row exclusive' : 'share row exclusive')} mode`.execute(
    transaction,
  );

/**
 * Stores the finished HTML of a version, on top of what it had. Links that someone fixed stay fixed.
 * Says whether it is different.
 */
export async function keepHtml(
  transaction: Kysely<Database>,
  versionId: string,
  { html, plain }: Finished,
  maker: Pick<Maker, 'publicUrl' | 'sites'>,
  /** The places that are the same as in the version before, when only links changed. */
  same?: Set<number>,
) {
  const made = sql`(select ${JSON.stringify(html)}::jsonb as html, ${JSON.stringify(plain)}::jsonb as plain) made`;
  const hash = sql`sha256(convert_to(jsonb_build_array(made.html, made.plain)::text, 'UTF8'))`;
  await sql`
    insert into email_html (hash, html, plain) select ${hash}, made.html, made.plain from ${made}
    on conflict (hash) do nothing`.execute(transaction);
  const { rows } = await sql<{ htmlId: string }>`
    insert into email_version_html (version_id, html_id)
    select ${versionId}::uuid, email_html.id from ${made} join email_html on email_html.hash = ${hash}
    where email_html.id is distinct from (
      select html_id from email_version_html where version_id = ${versionId} order by id desc limit 1
    ) returning html_id`.execute(transaction);
  const [added] = rows;
  if (added) {
    await keepHtmlFiles(transaction, added.htmlId, [html, plain], maker);
    await carryFixes(transaction, { versionId, htmlId: added.htmlId, same });
  }
  return Boolean(added);
}

/** The newest finished HTML of a version. */
export async function findHtml(db: Kysely<Database>, versionId: string): Promise<Finished> {
  const { htmlId: _, ...finished } = await findNewestHtml(db, versionId);
  return finished;
}

/** The same with its id, to remember what someone got. */
export const findNewestHtml = (
  db: Kysely<Database>,
  versionId: string,
): Promise<Finished & { htmlId: string }> =>
  db
    .selectFrom('emailVersionHtml')
    .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
    .select(['html', 'plain', 'htmlId'])
    .where('versionId', '=', versionId)
    .orderBy('emailVersionHtml.id', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();

/** Deletes what no version has any more, after someone deleted a whole email. */
export async function dropHtml(transaction: Kysely<Database>, ids: string[]) {
  if (!ids.length) {
    return;
  }
  await sql`
    delete from email_html where id = any(${ids}::uuid[])
      and not exists (select from email_version_html where html_id = email_html.id)
      -- What people got can always be shown again.
      and not exists (select from sent_emails where html_id = email_html.id)`.execute(transaction);
}

/** All the finished HTML that the versions of an email had. */
export async function listHtml(db: Kysely<Database>, emailId: string) {
  const found = await db
    .selectFrom('emailVersionHtml')
    .innerJoin('emailVersions', 'emailVersions.id', 'versionId')
    .select('htmlId')
    .distinct()
    .where('emailId', '=', emailId)
    .execute();
  return found.map(({ htmlId }) => htmlId);
}
