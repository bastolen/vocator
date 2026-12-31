import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { leavesOf, type Block, type Problem } from './email-content.ts';

/** Where the form block of a landing page gets its script and its form. Everyone may load them. */
export const formScript = '/e/form.js';
export const formsPath = '/e/forms/';

/** The blocks with a form that visitors cannot get. */
export async function findMissingForms(db: Kysely<Database>, blocks: Block[]): Promise<Problem[]> {
  const chosen = leavesOf(blocks).flatMap((block) =>
    block.type === 'form' && block.form ? [{ at: block.id, form: block.form }] : [],
  );
  if (!chosen.length) {
    return [];
  }
  const forms = await db
    .selectFrom('forms')
    .select('id')
    .select(sql<boolean>`published is not null`.as('published'))
    .where(sql<boolean>`id = any(${chosen.map(({ form }) => form)}::uuid[])`)
    .where('deletedAt', 'is', null)
    .execute();
  const known = new Map(forms.map(({ id, published }) => [id, published]));
  return chosen.flatMap(({ at, form }): Problem[] => {
    const isPublished = known.get(form);
    if (isPublished) {
      return [];
    }
    return [{ at, problem: isPublished === undefined ? 'form-gone' : 'form-draft' }];
  });
}

export interface FormUse {
  kind: 'page' | 'pattern';
  id: string;
  name: string;
}

/**
 * The landing pages and patterns with a form, in their draft or in what is published. A page with a
 * synced pattern counts when the form is in the pattern.
 */
export async function findFormUses(db: Kysely<Database>, form: string) {
  const has = (column: string) =>
    sql`jsonb_path_exists(
      ${sql.raw(column)}, '$.blocks.** ? (@.type == "form" && @.form == $form)',
      jsonb_build_object('form', ${form}::text)
    )`;
  const { rows } = await sql<FormUse>`
    with inside as (
      select id, name from patterns
      where deleted_at is null and (${has('draft')} or ${has('published')})
    )
    select 'page' as kind, id, name from pages
    where deleted_at is null and (${has('draft')} or ${has('published')} or exists (
      select from inside where jsonb_build_array(
        jsonb_build_object('type', 'pattern', 'pattern', inside.id)
      ) <@ (draft->'blocks') or jsonb_build_array(
        jsonb_build_object('type', 'pattern', 'pattern', inside.id)
      ) <@ (published->'blocks')
    ))
    union all select 'pattern', id, name from inside
    order by kind, name, id`.execute(db);
  return rows;
}
