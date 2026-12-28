import type { CampaignUse, Database, PluginContext } from '@vocator/plugin-kit/server'
import type { Request, Router } from 'express'
import { sql, type Kysely } from 'kysely'
import { z } from 'zod'
import type { CampaignContent, CampaignProblem } from './campaign-content.ts'
import { allSteps } from './campaign-paths.ts'
import { endRuns } from './campaign-runs.ts'
import { fail } from './errors.ts'
import { notAllowed } from './permissions.ts'

const Id = z.object({ id: z.uuid() })
const OneVersion = Id.extend({ number: z.coerce.number().int().min(1) })
const Live = z.object({
  /** What someone saw, so nobody puts something live that a colleague just changed. */
  revision: z.string().max(100),
  /** Whether the runs of older versions stop now. Otherwise they finish. */
  endOlder: z.boolean().default(false),
})
const Stop = z.object({ endRuns: z.boolean() })

/** How many runs went through it, how many are in it now, and how many people those are. */
export interface RunCounts {
  runs: number
  people: number
  runsNow: number
  peopleNow: number
  /** How many of those stay at a step that does not work. */
  failed: number
}

export interface VersionRow extends RunCounts {
  number: number
  liveAt: Date
  liveBy: string | null
  isLive: boolean
}

export interface CampaignState {
  /** `stopped` was live before. */
  status: 'draft' | 'live' | 'stopped'
  liveAt: Date | null
  stoppedAt: Date | null
  /** The number of the version that is live, or that was the last one. */
  version: number | null
  /** Whether the draft is different from that version. */
  changed: boolean
  counts: RunCounts
}

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  problemsOf: (content: CampaignContent) => Promise<CampaignProblem[]>
  usesOf: (content: CampaignContent) => CampaignUse[]
  write: (
    db: Kysely<Database>,
    request: Request,
    kind: 'campaign.live' | 'campaign.stopped',
    subject: { id: string; name: string },
    details?: object,
  ) => Promise<unknown>
}

/** The routes to put a campaign live and to stop it, next to those in campaigns.ts. */
export function addLiveRoutes(router: Router, { db, allow, problemsOf, usesOf, write }: Options) {
  router.post('/:id/live', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { revision, endOlder } = Live.parse(request.body)
    const { user } = request
    const { draft: checked } = await find(db, id)
    if (allSteps(checked.steps).some(({ type }) => type === 'email') && !user.may('emails.send')) {
      throw notAllowed()
    }
    if ((await problemsOf(checked)).length) {
      throw fail(409, 'Something is still missing in this campaign.', 'campaign-problems')
    }
    const number = await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['name', 'draft', 'revision'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!campaign) throw noCampaign()
      const { name, draft } = campaign
      const isSame = JSON.stringify(draft) === JSON.stringify(checked)
      if (campaign.revision !== revision || !isSame) throw draftChanged()
      const { last } = await transaction
        .selectFrom('campaignVersions')
        .select((row) => row.fn.coalesce(row.fn.max('number'), sql<number>`0`).as('last'))
        .where('campaignId', '=', id)
        .executeTakeFirstOrThrow()
      const version = await transaction
        .insertInto('campaignVersions')
        .values({
          ...{ campaignId: id, number: last + 1, content: draft, liveBy: user.id },
          ...{ liveByName: user.name, uses: JSON.stringify(usesOf(draft)) },
        })
        .returning(['id', 'number'])
        .executeTakeFirstOrThrow()
      await transaction
        .updateTable('campaigns')
        .set({ liveVersion: version.id, liveRevision: revision, stoppedAt: null })
        .where('id', '=', id)
        .execute()
      if (endOlder) await endRuns(transaction, id, 'new-version', version.id)
      await write(transaction, request, 'campaign.live', { id, name }, { version: version.number })
      return version.number
    })
    response.json({ version: number })
  })

  router.post('/:id/stop', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { endRuns: isEnding } = Stop.parse(request.body)
    await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['name', 'liveVersion'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst()
      if (!campaign) throw noCampaign()
      const { name, liveVersion } = campaign
      if (liveVersion) {
        await transaction
          .updateTable('campaigns')
          .set({ liveVersion: null, stoppedAt: sql`now()` })
          .where('id', '=', id)
          .execute()
        await write(transaction, request, 'campaign.stopped', { id, name })
      }
      // Someone can first let people finish, and end them after all.
      if (isEnding) await endRuns(transaction, id, 'stopped')
    })
    response.json({ id })
  })

  router.get('/:id/versions', allow('campaigns.view'), async (request, response) => {
    const { id } = Id.parse(request.params)
    const { liveVersion } = await find(db, id)
    const versions = await db
      .selectFrom('campaignVersions')
      .leftJoin('users', 'users.id', 'liveBy')
      .select(['campaignVersions.id', 'number', 'liveAt', 'gone'])
      .select((row) => row.fn.coalesce('users.name', 'liveByName').as('liveBy'))
      .where('campaignId', '=', id)
      .orderBy('number', 'desc')
      .execute()
    const counts = new Map<string, Counted>(
      (await countRuns(db, id, 'version')).map((row) => [row.version!, row]),
    )
    response.json(
      versions.map(({ id, gone, ...version }): VersionRow => ({
        ...version,
        ...withGone(counts.get(id), gone),
        isLive: id === liveVersion,
      })),
    )
  })

  router.get('/:id/versions/:number', allow('campaigns.view'), async (request, response) => {
    const { id, number } = OneVersion.parse(request.params)
    const version = await db
      .selectFrom('campaignVersions')
      .select(['number', 'content', 'liveAt'])
      .where('campaignId', '=', id)
      .where('number', '=', number)
      .executeTakeFirst()
    if (!version) throw fail(404, 'This version does not exist.', 'no-version')
    response.json(version)
  })
}

const find = async (db: Kysely<Database>, id: string) => {
  const campaign = await db
    .selectFrom('campaigns')
    .select(['draft', 'liveVersion'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!campaign) throw noCampaign()
  return campaign
}

type Counted = RunCounts & { version: string | null }

/** Counts the runs of a campaign together, or for each version. */
async function countRuns(db: Kysely<Database>, id: string, by?: 'version') {
  const { rows } = await sql<Counted>`
    select ${by ? sql`version_id` : sql`null`} as version,
      count(*)::int as runs, count(distinct contact_id)::int as people,
      count(*) filter (where ended_at is null)::int as runs_now,
      count(distinct contact_id) filter (where ended_at is null)::int as people_now,
      count(*) filter (where ended_at is null and failed)::int as failed
    from campaign_runs where campaign_id = ${id} group by 1`.execute(db)
  return rows
}

/** Nobody knows any more who the runs of deleted contacts were, so each of those counts as a person. */
const withGone = (row: Counted | undefined, gone: number): RunCounts => ({
  runs: (row?.runs ?? 0) + gone,
  people: (row?.people ?? 0) + gone,
  runsNow: row?.runsNow ?? 0,
  peopleNow: row?.peopleNow ?? 0,
  failed: row?.failed ?? 0,
})

/** Whether it is live, and how many are in it. */
export async function readState(db: Kysely<Database>, id: string): Promise<CampaignState> {
  const campaign = await db
    .selectFrom('campaigns')
    .select(['liveVersion', 'revision', 'liveRevision', 'stoppedAt'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow()
  const versions = await db
    .selectFrom('campaignVersions')
    .select(['number', 'liveAt', 'gone'])
    .where('campaignId', '=', id)
    .orderBy('number', 'desc')
    .execute()
  const [newest] = versions
  const gone = versions.reduce((sum, { gone }) => sum + gone, 0)
  return {
    status: statusOf(campaign),
    liveAt: newest?.liveAt ?? null,
    stoppedAt: campaign.stoppedAt,
    version: newest?.number ?? null,
    changed: campaign.revision !== campaign.liveRevision,
    counts: withGone((await countRuns(db, id))[0], gone),
  }
}

export const statusOf = ({
  liveVersion,
  stoppedAt,
}: Pick<Database['campaigns'], 'liveVersion' | 'stoppedAt'>): CampaignState['status'] =>
  liveVersion ? 'live' : stoppedAt ? 'stopped' : 'draft'

/** Versions that are live, or that still have contacts in them. */
const isUsed = sql<boolean>`(
  exists (select from campaigns where live_version = campaign_versions.id) or exists (
    select from campaign_runs where version_id = campaign_versions.id and ended_at is null
  )
)`

/** Refuses to delete something while a campaign that runs needs it. Use it in the transaction. */
export async function refuseWhileLive(db: Kysely<Database>, use: CampaignUse) {
  const version = await db
    .selectFrom('campaignVersions')
    .select('id')
    .where(sql<boolean>`uses @> ${JSON.stringify([use])}::jsonb`)
    .where(isUsed)
    // A campaign can also look at itself.
    .$if(use.type === 'campaign', (query) => query.where('campaignId', '!=', use.id))
    .limit(1)
    .executeTakeFirst()
  if (version) throw fail(409, 'A campaign that is live uses this.', 'campaign-live')
}

const noCampaign = () => fail(404, 'This campaign does not exist.', 'no-campaign')
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed')
