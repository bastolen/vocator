import type { Database } from '@vocator/plugin-kit/server'
import { sql, type Kysely } from 'kysely'
import { leavesOf, type Block, type Problem } from './email-content.ts'

/** Where the form block of a landing page gets its script and its form. Everyone may load them. */
export const formScript = '/e/form.js'
export const formsPath = '/e/forms/'

/** The blocks with a form that visitors cannot get. */
export async function findMissingForms(db: Kysely<Database>, blocks: Block[]): Promise<Problem[]> {
  const chosen = leavesOf(blocks).flatMap((block) =>
    block.type === 'form' && block.form ? [{ at: block.id, form: block.form }] : [],
  )
  if (!chosen.length) return []
  const forms = await db
    .selectFrom('forms')
    .select('id')
    .select(sql<boolean>`published is not null`.as('published'))
    .where(sql<boolean>`id = any(${chosen.map(({ form }) => form)}::uuid[])`)
    .execute()
  const known = new Map(forms.map(({ id, published }) => [id, published]))
  return chosen.flatMap(({ at, form }): Problem[] => {
    const isPublished = known.get(form)
    if (isPublished) return []
    return [{ at, problem: isPublished === undefined ? 'form-gone' : 'form-draft' }]
  })
}
