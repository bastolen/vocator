import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import type { CampaignContent } from './campaign-content.ts';
import { allSteps } from './campaign-paths.ts';
import type { CampaignSteps } from './campaign-steps.ts';
import { liveWith } from './campaign-uses.ts';
import { findUses } from './campaigns.ts';
import type { FormContent } from './form-content.ts';
import { pointsIn } from './score-changes.ts';
import { noScore, readScores } from './scores.ts';
import { segmentsWithScore } from './segment-uses.ts';
import { sure } from './sure.ts';

/** A form or a campaign that changes a score itself. */
export interface AlsoChanged {
  type: 'form' | 'campaign';
  id: string;
  name: string;
  /** Of every action or step, in their order. */
  points: number[];
}

/** The forms that are published and the campaigns that are live, with what they do to a score. */
export async function readOthers(db: Kysely<Database>, scoreId: string): Promise<AlsoChanged[]> {
  // The database only looks for the id, so a content without it stays there.
  const hasScore = (content: string) =>
    sql<boolean>`strpos(${sql.ref(content)}::text, ${scoreId}) > 0`;
  const forms = await db
    .selectFrom('forms')
    .select(['id', 'name', 'published'])
    .where('published', 'is not', null)
    .where('deletedAt', 'is', null)
    .where(hasScore('published'))
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const campaigns = await db
    .selectFrom('campaigns')
    .innerJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
    .select(['campaigns.id', 'name', 'content'])
    .where('campaigns.deletedAt', 'is', null)
    .where(hasScore('content'))
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  return [
    ...forms.map(({ id, name, published }) => ({
      ...{ type: 'form' as const, id, name, points: ofForm(sure(published), scoreId) },
    })),
    ...campaigns.map(({ id, name, content }) => ({
      ...{ type: 'campaign' as const, id, name, points: ofCampaign(content, scoreId) },
    })),
  ].filter(({ points }) => points.length);
}

const ofForm = ({ actions = [] }: FormContent, scoreId: string) =>
  actions.flatMap((action) => (action.type === 'score' ? pointsIn(action.changes, scoreId) : []));
const ofCampaign = ({ steps }: CampaignContent, scoreId: string) =>
  allSteps(steps).flatMap(({ type, settings }) =>
    type === 'score' ? pointsIn(settings.changes, scoreId) : [],
  );

/** Something that uses a score. While one of them keeps it, nobody can delete the score. */
export interface ScoreUse {
  type: 'segment' | 'campaign' | 'form';
  id: string;
  name: string;
  /** It has a rule about the score that has to stay, one that can go, or it changes the score. */
  how: 'keeps' | 'rule' | 'changes';
}

export interface ScoreUses {
  uses: ScoreUse[];
  /** How many there are that this person may not see. */
  hidden: Record<ScoreUse['how'], number>;
}

async function readUses(
  db: Kysely<Database>,
  { id, name }: { id: string; name: string },
  steps: CampaignSteps,
): Promise<ScoreUse[]> {
  const use = { type: 'score' as const, id: name };
  const live = await liveWith(db, use);
  const drafts = (await findUses(db, steps, use)).filter(
    ({ id }) => !live.some((campaign) => campaign.id === id),
  );
  const keep = { how: 'keeps' as const };
  return [
    ...(await segmentsWithScore(db, name)).map((one) => ({
      ...{ ...one, ...keep, type: 'segment' as const },
    })),
    ...live.map((one) => ({ ...one, ...keep, type: 'campaign' as const })),
    ...drafts.map(({ id, name }) => ({
      ...{ id, name, type: 'campaign' as const, how: 'rule' as const },
    })),
    ...(await readOthers(db, id)).map(({ type, id, name }) => ({
      ...{ type, id, name, how: 'changes' as const },
    })),
  ];
}

const Id = z.object({ id: z.uuid() });

/** The route for everything that uses a score, before someone deletes it. */
export function scoreUsesRouter({
  db,
  allow,
  steps,
}: {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  steps: CampaignSteps;
}) {
  const router = Router();
  const maySee = (user: Pick<User, 'may'>, { type }: ScoreUse) => user.may(`${type}s.view`);

  router.get('/:id/use', allow('scores.view'), async ({ user, params }, response) => {
    const [score] = await readScores(db, Id.parse(params).id);
    if (!score) {
      throw noScore();
    }
    const all = await readUses(db, score, steps);
    const hiddenOf = (how: ScoreUse['how']) =>
      all.filter((use) => use.how === how && !maySee(user, use)).length;
    response.json({
      uses: all.filter((use) => maySee(user, use)),
      hidden: { keeps: hiddenOf('keeps'), rule: hiddenOf('rule'), changes: hiddenOf('changes') },
    } satisfies ScoreUses);
  });

  return router;
}
