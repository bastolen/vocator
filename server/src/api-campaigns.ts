import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, Database } from '@vocator/plugin-kit/server';

import {
  category,
  exampleCategories,
  inCategory,
  ownCategories,
  withCategories,
  withItsCategories,
} from './api-category-filter.ts';
import { contactExample, existing, saveAll, SentContact } from './api-contacts.ts';
import { refuse, type ApiErrorCode } from './api-errors.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { byApp } from './by.ts';
import { stepsOf, type CampaignContent, type EmailSettings } from './campaign-content.ts';
import { endRunsOf, goOn, pause } from './campaign-control.ts';
import { eventFields, givenWith, learn, valuesIn } from './campaign-events.ts';
import { statusOf } from './campaign-live.ts';
import { plannedStates } from './campaign-planned.ts';
import { readResults } from './campaign-results.ts';
import { currentId } from './contacts.ts';
import { readPlanned, type Planned } from './planned.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid().describe('The ID of the campaign.') });
const OneContact = Id.extend({ contact: z.uuid().describe('The ID of the contact.') });
const Time = z.iso.datetime();
const Count = z.int();

const Campaign = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z
    .enum(['draft', 'planned', 'live', 'paused', 'stopped'])
    .describe(
      'Only a campaign that is `live` starts new runs. During a pause, Vocator keeps them.',
    ),
  startsWith: z
    .string()
    .describe('`event`, `form` or `segment`, or the start of a plugin, such as `shop:ordered`.'),
  version: Count.nullable().describe('The number of the version that is live.'),
  runsNow: Count.describe('How many runs are in progress.'),
  createdAt: Time,
  categories: ownCategories,
});

const Results = z.object({
  runs: Count.describe('Suspected spam is not in it.'),
  people: Count.describe('How many contacts these runs are of.'),
  runsNow: Count.describe('How many are in progress.'),
  steps: z
    .array(
      z.object({
        id: z.string(),
        type: z.string().describe('Such as `email`, `wait` or `split`, or a step of a plugin.'),
        done: Count.describe('How many runs did this step.'),
        waiting: Count.describe('How many runs are at this step now.'),
        failed: Count.describe('How many stay there, because the step does not work.'),
        paths: z
          .array(
            z.object({
              id: z.string(),
              name: z.string().nullable().describe('What someone called the path.'),
              runs: Count,
            }),
          )
          .describe('How many runs took each path.'),
        email: z
          .object({
            id: z.uuid().nullable(),
            sent: Count,
            notSent: Count,
            heldByTestMode: Count.describe('Test mode held these back. They are not in `notSent`.'),
            opened: Count.nullable().describe('Empty when Vocator does not follow who opens it.'),
            clicked: Count.nullable().describe('Empty when Vocator does not follow clicks.'),
            unsubscribed: Count,
          })
          .nullable(),
      }),
    )
    .describe('The steps of the version, in the order of the campaign.'),
  left: z
    .array(
      z.object({
        reason: z
          .string()
          .describe('`end` is the end of a path. Others are such as `exit`, `stopped` or `app`.'),
        step: z.string().nullable().describe('The last step that they did.'),
        runs: Count,
      }),
    )
    .describe('Why runs ended, and where.'),
});

const Named = z.object({ id: z.uuid(), name: z.string() });

const PlannedItem = z.object({
  type: z
    .enum(['campaign', 'broadcast'])
    .describe('`campaign` is the next step of a run, and `broadcast` is an email to segments.'),
  run: z.uuid().nullable().describe('The ID of the run, for a campaign.'),
  campaign: Named.nullable(),
  broadcast: z.object({ id: z.uuid(), email: Named }).nullable(),
  status: z
    .enum(plannedStates)
    .describe(
      '`planned` happens at the time in `at`. `waiting` goes on when something happens, and at that time at the latest. `full` waits because this person got enough marketing emails, and `retry` tries a step again that did not work. `paused` waits for someone who continues the campaign, and `failed` for someone who solves the problem. With `hidden`, the step would say something about a sensitive field.',
    ),
  paused: z
    .boolean()
    .describe(
      'Whether the campaign or the broadcast is paused. Nothing happens then until someone continues it, also with the status `failed` or `hidden`.',
    ),
  failingSince: Time.nullable().describe(
    'Since when the step does not work, for `retry` and `failed`.',
  ),
  at: Time.nullable().describe(
    'When Vocator expects the step. Empty when nobody knows, or when it would say something about a sensitive field.',
  ),
  step: z
    .object({
      id: z.string(),
      type: z.string().describe('Such as `email` or `tags`, or a step of a plugin.'),
      name: z.string().nullable().describe('What someone called the step.'),
      email: z
        .object({ id: z.uuid(), name: z.string() })
        .nullable()
        .describe('The email that this step sends.'),
    })
    .nullable(),
});

const example = {
  id: '0199f1e0-5b1e-7a42-9c6d-2e8f4a7b1c30',
  ...{
    name: 'After an order',
    status: 'live' as const,
    startsWith: 'event',
    version: 2,
    runsNow: 48,
  },
  createdAt: '2027-01-14T09:30:00.000Z',
  categories: exampleCategories,
};

/** What other systems can do with campaigns. People make them in Vocator. */
export const campaignRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'campaigns.list': apiRequest({
    ...{ method: 'GET', path: '/campaigns', permission: 'campaigns.view' },
    title: 'List campaigns',
    description: 'Gives all campaigns, with the oldest first.',
    query: Page.extend({ category }),
    answer: pageOf(Campaign),
    example: { answer: { data: [example], next: null } },
    async run({ app, db, query: { after, category } }) {
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const rows = await campaigns(db)
        .$if(category !== undefined, (query) =>
          query.where(inCategory(app, 'campaigns', sure(category), 'campaigns.id')),
        )
        .$if(from !== undefined, (query) => query.where('campaigns.id', '>', sure(from)))
        .orderBy('campaigns.id')
        .limit(tools.pageSize + 1)
        .execute();
      const page = tools.page(rows, '/campaigns', { category }, ({ id }) => [id], toCampaign);
      return { ...page, data: await withCategories(db, app, 'campaigns', page.data) };
    },
  }),

  'campaigns.read': apiRequest({
    ...{ method: 'GET', path: '/campaigns/{id}', permission: 'campaigns.view' },
    title: 'Get a campaign',
    description: 'Gives one campaign, and whether it is live.',
    params: Id,
    answer: Campaign,
    example: { answer: example },
    run: ({ app, db, params }) => shownCampaign(db, app, params.id),
  }),

  'campaigns.results': apiRequest({
    ...{ method: 'GET', path: '/campaigns/{id}/results', permission: 'campaigns.view' },
    title: 'Get the results of a campaign',
    description:
      'Gives how many runs did each step, which paths they took and what came of the emails. That is of the version that is live, or of the one that you ask for.',
    params: Id,
    query: z.object({
      version: z.coerce.number().int().min(1).optional().describe('The number of a version.'),
      days: z
        .enum(['7', '30', 'all'])
        .default('all')
        .describe('Only the runs that started in the last 7 or 30 days.'),
    }),
    answer: Results,
    example: {
      answer: {
        ...{ runs: 512, people: 498, runsNow: 48 },
        steps: [
          {
            ...{ id: 'thanks', type: 'email', done: 512, waiting: 0, failed: 0, paths: [] },
            email: {
              ...{ id: '0199f1e1-0c4d-7f0a-b3a5-6d1c9e2f8a77', sent: 508, notSent: 4 },
              heldByTestMode: 0,
              ...{ opened: 301, clicked: 122, unsubscribed: 2 },
            },
          },
        ],
        left: [{ reason: 'end', step: 'thanks', runs: 464 }],
      },
    },
    async run({ db, params: { id }, query: { version, days } }) {
      await oneCampaign(db, id);
      const chosen = await db
        .selectFrom('campaignVersions')
        .select(['number', 'content'])
        .where('campaignId', '=', id)
        .$if(version !== undefined, (query) => query.where('number', '=', sure(version)))
        // One that is planned for later has no results yet.
        .where('liveAt', '<=', new Date())
        .orderBy('number', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (!chosen && version !== undefined) {
        throw refuse('no-campaign-version');
      }
      if (!chosen) {
        return { runs: 0, people: 0, runsNow: 0, steps: [], left: [] };
      }
      return toResults(chosen.content, await readResults(db, { id, version: chosen.number, days }));
    },
  }),

  'campaigns.start': apiRequest({
    ...{ method: 'POST', path: '/campaigns/{id}/runs', status: 200, reach: false },
    permission: ['campaigns.start', 'contacts.edit'],
    title: 'Start a campaign for a contact',
    description:
      'Adds or updates the contact, and starts the campaign for them. Vocator looks who it is in the same way as when you save contacts. Send an `Idempotency-Key`, so the same request sent twice starts one run. The steps do not happen during the request, but when the command `campaign:run` runs.',
    params: Id,
    body: z.strictObject({
      contact: SentContact,
      data: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Anything that the campaign can use, such as an order. Values can be inside others. Only for a campaign that starts with `event`.',
        ),
    }),
    answer: z.object({
      contact: z.uuid().describe('The ID of the contact.'),
      status: z
        .enum(['started', 'kept', 'before', 'busy', 'not-live'])
        .describe(
          '`kept` starts after the pause. The others start no run: `before` is for who went through it already, `busy` for who is still in it, and `not-live` for a campaign that is not live.',
        ),
      run: z.uuid().nullable().describe('The ID of the run, when it started.'),
    }),
    example: {
      body: {
        contact: { email: contactExample.email, firstName: contactExample.firstName },
        data: { order: { number: '7001', total: 49.95 }, products: [{ name: 'Clay, 10 kg' }] },
      },
      answer: {
        ...{ contact: contactExample.id, status: 'started' },
        run: '0199f1e2-7d35-7c18-a0f4-3b9d5e6c2a81',
      },
    },
    /**
     * Saves the contact first, and then starts the campaign for it, with the data that the app
     * sent.
     */
    async run({ app, db, params: { id }, body: { contact, data } }) {
      const { draft, live } = await oneCampaign(db, id);
      const { start } = live ?? draft;
      if (data && start.type !== 'event') {
        throw refuse('campaign-no-data');
      }
      const [saved] = await saveAll(db, [contact], app, tools);
      if (!saved?.id || saved.status === 'refused') {
        const code = (saved?.problem ?? 'check-input') as ApiErrorCode;
        const field = ['contact', saved?.field].filter(Boolean).join('.');
        throw refuse(code, { errors: [{ field, message: refuse(code).message }] });
      }
      const values = valuesIn(data ?? {});
      // Before it is live too, because that is when someone makes the steps.
      if (Object.keys(values).length) {
        await learn(db, id, values, saved.id);
      }
      const given =
        start.type === 'event' ? givenWith(await eventFields(db, id, start), values) : undefined;
      const { result, run } = await sure(tools.campaigns).startWithApp(db, id, {
        ...{ contactId: saved.id, given, app: { id: app.id, name: app.name } },
        userId: app.user?.id,
      });
      return { contact: saved.id, status: result, run: run ?? null };
    },
  }),

  'campaigns.end-runs': apiRequest({
    ...{ method: 'DELETE', path: '/campaigns/{id}/contacts/{contact}/runs' },
    permission: ['campaigns.run', 'contacts.view'],
    title: 'End the runs of a contact',
    description:
      'Takes a contact out of the campaign, wherever they are in it. That also works when they are not in it.',
    params: OneContact,
    async run({ app, db, params }) {
      await oneCampaign(db, params.id);
      const contact = await db
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', await currentId(db, params.contact))
        .where('known', '=', true)
        .where(app.reach('contacts.view', 'contacts.ownerId'))
        .executeTakeFirst();
      if (!contact) {
        throw refuse('no-contact');
      }
      await endRunsOf(db, params.id, contact.id, 'app');
    },
  }),

  'contacts.planned': apiRequest({
    ...{ method: 'GET', path: '/contacts/{id}/planned' },
    permission: ['contacts.view', 'campaigns.view'],
    title: 'Get what is planned for a contact',
    description:
      'Gives the next step of the contact in each campaign, and the broadcasts that this contact gets, with the soonest first and those without a time last. During a wait, that is the step after it. What comes after the next step is not in it, because that can still change. Who gets a broadcast is only decided when it starts, so that can change too. Broadcasts are only in it for an app that may see emails.',
    params: z.object({ id: z.uuid().describe('The ID of the contact.') }),
    answer: z.object({ data: z.array(PlannedItem) }),
    example: {
      answer: {
        data: [
          {
            ...{ type: 'campaign', run: '0199f1e2-7d35-7c18-a0f4-3b9d5e6c2a81' },
            campaign: { id: example.id, name: example.name },
            broadcast: null,
            ...{ status: 'planned', paused: false, failingSince: null },
            at: '2027-01-16T14:30:00.000Z',
            step: {
              ...{ id: 'review', type: 'email', name: null },
              email: { id: '0199f1e1-0c4d-7f0a-b3a5-6d1c9e2f8a77', name: 'How do you like it?' },
            },
          },
        ],
      },
    },
    async run({ app, db, params }) {
      const id = await existing(db, params.id, app);
      const planned = await readPlanned(db, app, id, {
        campaigns: sure(tools.campaigns),
        broadcasts: sure(tools.broadcasts),
      });
      return { data: await toPlanned(db, planned) };
    },
  }),

  'campaigns.pause': apiRequest({
    ...{ method: 'POST', path: '/campaigns/{id}/pause', permission: 'campaigns.run', status: 200 },
    title: 'Pause a campaign',
    description:
      'Nobody goes on to a next step, and new starts are kept until someone or an app continues it.',
    params: Id,
    answer: Campaign,
    example: { answer: { ...example, status: 'paused' } },
    async run({ app, db, address, params: { id } }) {
      await oneCampaign(db, id);
      await pause(db, id, byApp(app, address));
      return shownCampaign(db, app, id);
    },
  }),

  'campaigns.continue': apiRequest({
    ...{
      method: 'POST',
      path: '/campaigns/{id}/continue',
      permission: 'campaigns.run',
      status: 200,
    },
    title: 'Continue a campaign',
    description:
      'Ends the pause. Without choices, waits keep their times and what was kept starts.',
    params: Id,
    body: z.strictObject({
      waitLonger: z
        .boolean()
        .default(false)
        .describe('Whether every wait lasts longer by the time of the pause.'),
      startKept: z
        .boolean()
        .default(true)
        .describe('Whether the starts that came during the pause still count.'),
    }),
    answer: Campaign,
    example: { body: { waitLonger: true }, answer: example },
    async run({ app, db, address, params: { id }, body }) {
      await oneCampaign(db, id);
      await goOn(db, id, body, byApp(app, address));
      return shownCampaign(db, app, id);
    },
  }),
});

const campaigns = (db: Kysely<Database>) =>
  db
    .selectFrom('campaigns')
    .leftJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
    .select(['campaigns.id', 'name', 'draft', 'campaigns.createdAt'])
    .select(['liveVersion', 'stoppedAt', 'pausedAt', 'plannedVersion', 'number'])
    .select('campaignVersions.content as live')
    .select((row) =>
      row
        .selectFrom('campaignRuns')
        .select((runs) => runs.fn.count<number>('campaignRuns.contactId').as('runs'))
        .whereRef('campaignRuns.campaignId', '=', 'campaigns.id')
        .where('endedAt', 'is', null)
        .as('runsNow'),
    )
    .where('deletedAt', 'is', null);
type Row = Awaited<ReturnType<ReturnType<typeof campaigns>['execute']>>[number];

async function oneCampaign(db: Kysely<Database>, id: string) {
  const row = await campaigns(db).where('campaigns.id', '=', id).executeTakeFirst();
  if (!row) {
    throw refuse('no-campaign');
  }
  return row;
}

const shownCampaign = async (db: Kysely<Database>, app: ApiApp, id: string) =>
  withItsCategories(db, app, 'campaigns', toCampaign(await oneCampaign(db, id)));

const toCampaign = (row: Row): Omit<z.infer<typeof Campaign>, 'categories'> => {
  const { start } = row.live ?? row.draft;
  return {
    ...{ id: row.id, name: row.name, status: statusOf(row), version: row.number },
    startsWith: start.type === 'plugin' ? start.start : start.type,
    ...{ runsNow: Number(row.runsNow), createdAt: row.createdAt.toISOString() },
  };
};

function toResults(
  content: CampaignContent,
  { runs, people, runsNow, steps, emails, left }: Awaited<ReturnType<typeof readResults>>,
): z.infer<typeof Results> {
  return {
    ...{ runs, people, runsNow, left },
    steps: stepsOf(content).map(({ id, type, settings, paths = [] }) => {
      const {
        done,
        waiting,
        failed,
        paths: took,
      } = steps[id] ?? {
        ...{ done: 0, waiting: 0, failed: 0, paths: {} as Record<string, number> },
      };
      const names = (settings as { paths?: { id: string; name?: string }[] }).paths ?? [];
      const email = emails[id];
      return {
        ...{ id, type, done, waiting, failed },
        paths: paths.map((path) => ({
          id: path.id,
          name: names.find((one) => one.id === path.id)?.name || null,
          runs: took[path.id] ?? 0,
        })),
        email:
          type === 'email'
            ? {
                id: (settings as { email?: string }).email ?? null,
                ...{ sent: email?.sent ?? 0, notSent: email?.notSent ?? 0 },
                heldByTestMode: email?.test ?? 0,
                opened: email?.followsOpens ? email.opened : null,
                clicked: email?.followsClicks ? email.clicked : null,
                unsubscribed: email?.unsubscribed ?? 0,
              }
            : null,
      };
    }),
  };
}

async function toPlanned(
  db: Kysely<Database>,
  planned: Planned[],
): Promise<z.infer<typeof PlannedItem>[]> {
  const emailOf = (one: Planned) =>
    one.type === 'campaign' && one.step?.type === 'email'
      ? (one.step.settings as EmailSettings).email
      : undefined;
  const ids = planned.flatMap((one) => emailOf(one) ?? []);
  const emails = ids.length
    ? await db
        .selectFrom('emails')
        .select(['id', 'name'])
        .where('id', 'in', ids)
        .where('deletedAt', 'is', null)
        .execute()
    : [];
  return planned.map((one) => {
    const common = {
      ...{ type: one.type, status: one.state, paused: one.paused },
      at: one.at?.toISOString() ?? null,
    };
    if (one.type === 'broadcast') {
      const { id, email } = one;
      const none = { run: null, campaign: null, failingSince: null, step: null };
      return { ...common, ...none, broadcast: { id, email } };
    }
    const { run, campaign, failingSince, step } = one;
    return {
      ...{ ...common, run, campaign, broadcast: null },
      failingSince: failingSince?.toISOString() ?? null,
      step: step && {
        ...{ id: step.id, type: step.type, name: step.name?.trim() || null },
        email: emails.find(({ id }) => id === emailOf(one)) ?? null,
      },
    };
  });
}
