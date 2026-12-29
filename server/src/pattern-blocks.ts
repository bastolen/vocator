import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { expand, patternsIn, type Block } from './email-content.ts';

/** What is in these synced patterns, as it was published last. */
export async function findBlocks(db: Kysely<Database>, blocks: Block[], deleted?: 'deleted') {
  const ids = patternsIn(blocks);
  if (!ids.length) {
    return new Map<string, Block[]>();
  }
  let query = db
    .selectFrom('patterns')
    .select(['id', 'published'])
    .where('synced', '=', true)
    .where(sql<boolean>`id = any(${ids}::uuid[])`);
  if (deleted) {
    query = query.where('deletedAt', 'is not', null);
  }
  const found = await query.execute();
  return new Map(found.flatMap(({ id, published }) => (published ? [[id, published.blocks]] : [])));
}

/** The content with normal blocks in the place of its synced patterns, to make the email of. */
export async function withPatterns<Any extends { blocks: Block[] }>(
  db: Kysely<Database>,
  content: Any,
): Promise<Any> {
  if (!patternsIn(content.blocks).length) {
    return content;
  }
  return { ...content, blocks: expand(content.blocks, await findBlocks(db, content.blocks)) };
}

/** What is stored. A synced pattern that someone deleted is normal blocks. */
export async function readContent<Any extends { blocks: Block[] }>(
  db: Kysely<Database>,
  content: Any,
): Promise<Any> {
  if (!patternsIn(content.blocks).length) {
    return content;
  }
  const deleted = await findBlocks(db, content.blocks, 'deleted');
  return { ...content, blocks: expand(content.blocks, deleted) };
}
