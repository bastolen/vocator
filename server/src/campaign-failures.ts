import type { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { stepsOf, type CampaignStep } from './campaign-content.ts';
import type { WriteCampaign } from './campaign-live.ts';
import { check } from './campaign-results.ts';
import { titleOf } from './contacts.ts';
import { fail } from './errors.ts';
import { sure } from './sure.ts';

/** How many contacts a step shows. For more than this, someone does something with all of them. */
const mostPeople = 50;

const Id = z.object({ id: z.uuid() });
const Solve = z.object({
  what: z.enum(['again', 'skip', 'end']),
  /** One run, or all that stay at this step. */
  which: z.union([
    z.object({ run: z.uuid() }),
    z.object({ version: z.number().int().min(1), step: z.string().max(100) }),
  ]),
});

/** A step that did not work, and the runs that stay there. */
export interface FailedStep {
  version: number;
  step: Omit<CampaignStep, 'when'> & { id: string };
  runs: number;
  /** The first ones, the newest first. */
  people: {
    run: string;
    /** Nothing when this person may not see the contact. */
    contact: { id: string; name: string } | null;
    /** On the route of suspected spam, which has no contact. */
    entry: { id: string; form: string } | null;
    problem: string | null;
    failedAt: Date | null;
  }[];
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  write: WriteCampaign;
}

/** The routes for runs that stay at a step that does not work. */
export function addFailureRoutes(router: Router, { db, allow, write }: Options) {
  const stays = (id: string) =>
    db
      .selectFrom('campaignRuns')
      .innerJoin('campaignVersions', 'campaignVersions.id', 'versionId')
      .where('campaignRuns.campaignId', '=', id)
      .where('endedAt', 'is', null)
      .where('failed', '=', true);

  router.get('/:id/failed', allow('campaigns.view'), async ({ params, user }, response) => {
    const { id } = Id.parse(params);
    await check(db, id);
    const groups = await stays(id)
      .select(['versionId', 'number', 'step', 'content'])
      .select(sql<number>`count(*)::int`.as('runs'))
      .groupBy(['versionId', 'number', 'step', 'content'])
      .orderBy('number', 'desc')
      .orderBy('runs', 'desc')
      .execute();
    const shown: FailedStep[] = [];
    for (const { versionId, number, step: at, content, runs } of groups) {
      const step = stepsOf(content).find(({ id }) => id === at);
      if (!step) {
        continue;
      }
      const people = await stays(id)
        .leftJoin('contacts', 'contacts.id', 'contactId')
        .select(['campaignRuns.id as run', 'problem', 'failedAt', 'contacts.id as contactId'])
        .select(['firstName', 'lastName', 'email', 'externalId', 'entryId'])
        .select(sql<string | null>`context #>> '{entry,form,id}'`.as('form'))
        .select(
          sql<boolean>`contacts.id is not null and ${user.reach('contacts.view', 'contacts.ownerId')}`.as(
            'isOpen',
          ),
        )
        .where('versionId', '=', versionId)
        .where('step', '=', at)
        .orderBy('failedAt', (order) => order.desc().nullsLast())
        .orderBy('campaignRuns.id')
        .limit(mostPeople)
        .execute();
      const { id: stepId, type, name, kind, settings, paths } = step;
      shown.push({
        ...{ version: number, runs },
        step: {
          ...{ id: stepId, type, name, kind, settings },
          paths: paths?.map(({ id }) => ({ id, steps: [] })),
        },
        people: people.map(
          ({ run, problem, failedAt, contactId, isOpen, entryId, form, ...contact }) => ({
            ...{ run, failedAt },
            contact: isOpen ? { id: sure(contactId), name: titleOf(contact) } : null,
            entry: entryId && form ? { id: entryId, form } : null,
            // What went wrong can have a value of the contact in it.
            problem: isOpen || (entryId && user.may('entries.view')) ? problem : null,
          }),
        ),
      });
    }
    response.json(shown);
  });

  router.post('/:id/failed', allow('campaigns.run'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { what, which } = Solve.parse(request.body);
    const count = await db.transaction().execute(async (transaction) => {
      const campaign = await transaction
        .selectFrom('campaigns')
        .select(['name', 'pausedAt'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!campaign) {
        throw fail(404, 'This campaign does not exist.', 'no-campaign');
      }
      // During a pause this is no wait, so it does not last longer by the time of the pause.
      const dueAt = campaign.pausedAt ?? sql<Date>`clock_timestamp()`;
      const changed = await transaction
        .updateTable('campaignRuns')
        .set(
          what === 'end'
            ? { endedAt: sql`clock_timestamp()`, reason: 'failed', dueAt: null }
            : {
                ...{ failed: false, tries: 0, failingSince: null, problem: null, failedAt: null },
                ...{ dueAt, skip: what === 'skip' },
              },
        )
        .where('campaignId', '=', id)
        .where('endedAt', 'is', null)
        .where('failed', '=', true)
        .$if('run' in which, (query) => query.where('id', '=', (which as { run: string }).run))
        .$if('step' in which, (query) => {
          const { step, version } = which as { step: string; version: number };
          return query
            .where('step', '=', step)
            .where('versionId', 'in', (row) =>
              row
                .selectFrom('campaignVersions')
                .select('campaignVersions.id')
                .where('campaignVersions.campaignId', '=', id)
                .where('number', '=', version),
            );
        })
        .returning(['id', 'step'])
        .execute();
      if (!changed.length) {
        return 0;
      }
      if (what === 'again') {
        // The same step never sends an email twice, but these did not go out.
        await transaction
          .updateTable('sentEmails')
          .set({ once: sql`once || ':' || id` })
          .where(
            'once',
            'in',
            changed.map(({ id, step }) => `campaign:${id}:${step}`),
          )
          .where('status', '=', 'failed')
          .execute();
      }
      const kind = (
        {
          again: 'campaign.failed-again',
          skip: 'campaign.failed-skipped',
          end: 'campaign.failed-ended',
        } as const
      )[what];
      await write(
        transaction,
        request,
        kind,
        { id, name: campaign.name },
        { runs: changed.length },
      );
      return changed.length;
    });
    response.json({ runs: count });
  });
}
