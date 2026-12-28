import type { Database } from '@vocator/plugin-kit/server'
import { sql, type Kysely, type RawBuilder } from 'kysely'
import { elsePath, type Did, type ResponseSettings } from './campaign-content.ts'
import type { StepResult } from './campaign-runs.ts'

type Condition = RawBuilder<boolean>

/** So long after a click it is clear that no program did it, see email-clicks.ts. */
const sure = sql`interval '10 seconds'`

/**
 * What the step "Split on an email" looks at. Every condition is about `run` and
 * about its row in `contacts`, so it works for one run and for many.
 */

function didIt({ did, link }: Did): Condition {
  const clicked = (which = sql``) => sql<boolean>`exists (
    select from email_clicks where sent_id = sent.id and not automatic
      and at < clock_timestamp() - ${sure} ${which})`
  switch (did) {
    case 'clicked':
      return clicked()
    case 'link':
      return clicked(sql`and link = ${link ?? ''}`)
    case 'opened':
      // Not every mail program shows the picture, but whoever clicks has it open.
      return sql`(opened_at is not null or ${clicked()})`
    case 'bounced':
      return sql`(status = 'failed' and problem = 'recipient')`
  }
}

/** About the email that a step of this run sent. Without that email, nobody did anything with it. */
const withEmail = (step: string | undefined, condition: Condition): Condition => sql`exists (
  select from campaign_run_steps done
  join sent_emails sent on sent.id = (done.details ->> 'sent')::uuid
  where done.run_id = run.id and done.step = ${step ?? ''} and ${condition})`

export function createWaits() {
  async function check(db: Kysely<Database>, runId: string, condition: Condition) {
    const { rows } = await sql<{ yes: boolean }>`
      select coalesce(${condition}, false) as yes
      from campaign_runs run join contacts on contacts.id = run.contact_id
      where run.id = ${runId}`.execute(db)
    return rows[0]?.yes ?? false
  }

  return {
    /** The first path that fits what this person did with the email. */
    async takeResponse(
      db: Kysely<Database>,
      runId: string,
      { step, paths }: ResponseSettings,
    ): Promise<StepResult> {
      for (const path of paths) {
        if (await check(db, runId, withEmail(step, didIt(path)))) return { path: path.id }
      }
      // In a few seconds, it is clear whether a person clicked just now.
      const isFresh = await check(
        db,
        runId,
        withEmail(
          step,
          sql`exists (
          select from email_clicks where sent_id = sent.id and not automatic
            and at >= clock_timestamp() - ${sure})`,
        ),
      )
      return isFresh ? { later: new Date(Date.now() + 10_000) } : { path: elsePath }
    },
  }
}
export type Waits = ReturnType<typeof createWaits>
