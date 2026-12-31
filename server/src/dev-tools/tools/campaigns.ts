import { CampaignContent, formOf, segmentOf, type CampaignStep } from '../../campaign-content.ts';
import { allSteps, waysOf, type Way } from '../../campaign-paths.ts';
import { addEvent } from '../../contact-events.ts';
import { sure } from '../../sure.ts';
import { newRevision, past, pick, since, type Tool } from '../tool.ts';
import { subjects } from '../words.ts';

const office = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' };

/** Nobody can delete these while the campaign is live. */
const usesOf = ({ start, steps }: CampaignContent) => [
  { type: start.type, id: formOf(start) ?? segmentOf(start) },
  ...allSteps(steps).flatMap(({ type, settings }) =>
    type === 'email' ? { type, id: settings.email } : [],
  ),
];

export default {
  title: 'Campaigns',
  description:
    'Some are live or paused, with people in them. Add contacts, forms and emails first.',
  order: 8,
  count: 9,
  /** Makes campaigns with all kinds of steps, and puts people in some of them. */
  async add(db, count) {
    const users = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    const emails = await db
      .selectFrom('emails')
      .select('id')
      .where('deletedAt', 'is', null)
      .limit(100)
      .execute();
    const forms = await db
      .selectFrom('forms')
      .select('id')
      .where('deletedAt', 'is', null)
      .limit(100)
      .execute();
    const segments = await db
      .selectFrom('segments')
      .select('id')
      .where('deletedAt', 'is', null)
      .limit(100)
      .execute();
    const id = () => crypto.randomUUID().replaceAll('-', '');
    const email = (): CampaignStep => ({
      ...{ id: id(), type: 'email', settings: emails.length ? { email: pick(emails).id } : {} },
      ...(Math.random() < 0.3 && {
        when: { type: 'after', amount: 2, unit: 'hours', only: office },
      }),
    });
    const wait = (): CampaignStep => ({
      ...{ id: id(), type: 'wait' },
      settings: { for: 'period', amount: pick([1, 2, 3, 7]), unit: 'days' },
    });
    /** Half of the people on each path, and the second path goes on at the last step of the first. */
    const split = (): CampaignStep => {
      const last = email();
      return {
        ...{ id: id(), type: 'random' },
        settings: {
          paths: [
            { id: 'first', percent: 50 },
            { id: 'second', percent: 50 },
          ],
        },
        paths: [
          { id: 'first', steps: [email(), last] },
          { id: 'second', steps: [wait()], to: last.id },
        ],
      };
    };
    const campaigns = Array.from({ length: count }, (_, n) => {
      const maker = users.length ? pick(users).id : null;
      const createdAt = past();
      return {
        name: pick(subjects),
        draft: CampaignContent.parse({
          format: 1,
          start:
            n % 3 === 2 && segments.length
              ? { type: 'segment', segment: pick(segments).id, once: true }
              : { type: 'form', ...(forms.length && { form: pick(forms).id }) },
          // Whoever unsubscribed leaves early.
          ...(n % 3 === 0 && {
            exits: { match: 'all', rules: [{ on: 'unsubscribed', is: 'filled' }] },
          }),
          steps: Array.from({ length: 1 + (n % 4) }, () => [email(), wait()])
            .flat()
            .slice(0, -1)
            .concat(n % 3 === 1 ? split() : []),
        }),
        ...{ revision: newRevision(), createdBy: maker, changedBy: maker, createdAt },
        changedAt: since(createdAt),
      };
    });
    const added = await db
      .insertInto('campaigns')
      .values(campaigns)
      .returning(['id', 'name', 'draft', 'revision', 'changedAt'])
      .execute();
    // A few of them are live, for the first emails and forms that someone looks at.
    const people = await db.selectFrom('contacts').select('id').limit(400).execute();
    if (!forms.length || !emails.length || !people.length) {
      return;
    }
    for (const [n, one] of added.slice(0, 4).entries()) {
      const { id: campaignId, name, draft, revision, changedAt } = one;
      const version = await db
        .insertInto('campaignVersions')
        .values({
          ...{ campaignId, number: 1, content: draft, liveAt: changedAt },
          uses: JSON.stringify(usesOf(draft)),
          ...{ liveBy: users.length ? pick(users).id : null, liveByName: null },
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .updateTable('campaigns')
        .set({ liveVersion: version.id, liveRevision: revision })
        .where('id', '=', campaignId)
        .execute();
      const ways = waysOf(draft.steps);
      for (const { id: contactId } of people.filter(() => Math.random() < 0.2)) {
        const startedAt = since(changedAt);
        /** How far this person is. Whoever got to the end is done. */
        let left = Math.floor(Math.random() * (allSteps(draft.steps).length + 1));
        let step = draft.steps[0]?.id;
        const done: { step: string; path: string | null }[] = [];
        while (step && left--) {
          const { paths, next }: Way = sure(ways.get(step));
          const path = paths ? pick(Object.keys(paths)) : null;
          done.push({ step, path });
          step = path === null ? next : sure(paths)[path];
        }
        const run = await db
          .insertInto('campaignRuns')
          .values({
            ...{ campaignId, versionId: version.id, contactId, context: {}, once: null, startedAt },
            ...(step
              ? { step, dueAt: new Date(Date.now() + Math.random() * 5 * 86_400_000) }
              : { step: null, dueAt: null, endedAt: since(startedAt), reason: 'end' as const }),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        if (done.length) {
          const steps = done.map((one, n) => ({
            ...{ ...one, runId: run.id, details: {} },
            at: new Date(startedAt.getTime() + n * 60_000),
          }));
          await db.insertInto('campaignRunSteps').values(steps).execute();
        }
        const details = { campaign: { id: campaignId, name, run: run.id } };
        await addEvent(db, { contactId, kind: 'campaign.started', details, at: startedAt });
      }
      // The second one paused by itself, at an email that does not go out.
      const step = draft.steps[0]?.id;
      if (n !== 1 || !step) {
        continue;
      }
      const failed = people.slice(0, 24);
      const failedAt = new Date(Date.now() - 20 * 60_000);
      const values = failed.map(({ id: contactId }) => ({
        ...{ campaignId, versionId: version.id, contactId, context: {}, once: null, step },
        ...{ startedAt: failedAt, dueAt: failedAt, tries: 1, failingSince: failedAt },
        ...{ failed: true, failedAt, problem: 'key' },
      }));
      await db.insertInto('campaignRuns').values(values).execute();
      const pauseReason = JSON.stringify({ version: 1, step, failed: failed.length });
      await db
        .updateTable('campaigns')
        .set({ pausedAt: failedAt, pauseReason })
        .where('id', '=', campaignId)
        .execute();
    }
  },
} satisfies Tool;
