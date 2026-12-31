import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, Database } from '@vocator/plugin-kit/server';

import { refuse } from './api-errors.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { exampleTotals, Totals } from './api-totals.ts';
import type { Broadcast, Broadcasts } from './broadcasts.ts';
import { byApp, type By } from './by.ts';
import { countTotals } from './email-results.ts';
import { sure } from './sure.ts';

const Time = z.iso.datetime();
const Id = z.object({ id: z.uuid().describe('The ID of the broadcast.') });
const segmentIds = z.array(z.uuid()).max(100);

const Segment = z.object({
  id: z.uuid(),
  name: z.string().nullable().describe('Empty when the segment is closed for the app.'),
});
const Shown = z.object({
  id: z.uuid(),
  emailId: z.uuid().nullable().describe('Empty when someone deleted the email.'),
  name: z.string().describe('The name of the email.'),
  status: z.enum(['planned', 'sending', 'paused', 'sent', 'stopped']),
  problem: z
    .string()
    .nullable()
    .describe(
      'Why Vocator paused it by itself. After `bounces` or `spam`, only a user can continue it.',
    ),
  segments: z.array(Segment).describe('Everyone in one of these gets it.'),
  without: z.array(Segment).describe('Nobody in one of these gets it.'),
  again: z.boolean().describe('Whether people who already got this email get it once more.'),
  startedBy: z.string().describe('The name of the user or the app.'),
  startAt: Time.describe('When it starts, or was going to start.'),
  startedAt: Time.nullable(),
  endedAt: Time.nullable(),
  people: z.int().nullable().describe('For how many people it is. Empty until it starts.'),
  limited: z.int().describe('How many people were left out because of the frequency limit.'),
  counts: z
    .object({
      ...{ waiting: z.int(), sending: z.int(), sent: z.int() },
      ...{ failed: z.int(), held: z.int(), unclear: z.int() },
      heldByTestMode: z.int().describe('Test mode held these back. They are not in `held`.'),
    })
    .describe('How many emails have each status.'),
});

const NewBroadcast = z.strictObject({
  emailId: z.uuid().describe('A published email.'),
  segments: segmentIds
    .min(1)
    .describe('The IDs of the segments. Someone in more of them gets it once.'),
  without: segmentIds.optional().describe('Nobody in one of these gets it.'),
  again: z
    .boolean()
    .optional()
    .describe('With `true`, people who already got this email get it once more.'),
  startAt: z.iso
    .datetime({ offset: true })
    .optional()
    .describe('When it starts, at most a year from now. Without it, that is now.'),
});

const emailId = '0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f';
const segment = { id: '0199f1d8-41c7-7b90-8f2e-6a5d4c3b2e19', name: 'Ceramics in Utrecht' };
const example = {
  id: '0199f240-1c2d-7e3f-8a4b-5c6d7e8f9a0b',
  ...{ emailId, name: 'Open day', status: 'planned' as const, problem: null },
  ...{ segments: [segment], without: [], again: false, startedBy: 'Webshop' },
  ...{ startAt: '2027-01-15T08:00:00.000Z', startedAt: null, endedAt: null },
  ...{ people: null, limited: 0 },
  counts: { waiting: 0, sending: 0, sent: 0, failed: 0, held: 0, unclear: 0, heldByTestMode: 0 },
};
const started = {
  ...{ ...example, status: 'sending' as const, startedAt: '2027-01-15T08:00:04.000Z', people: 120 },
  counts: { ...example.counts, waiting: 40, sent: 80 },
};

/** Emails to everyone in segments. The command `email:send` sends them. */
export const broadcastRequests = (tools: ApiTools): Record<string, ApiRequest> => {
  const { broadcasts } = tools;

  async function readOne(db: Kysely<Database>, app: ApiApp, id: string) {
    const [found] = await sure(broadcasts).read(app, { id }, db);
    if (!found) {
      throw refuse('no-broadcast');
    }
    return toShown(found);
  }

  /** The address, and what differs between pausing, continuing and stopping. */
  const change = (
    way: 'pause' | 'continue' | 'stop',
    {
      title,
      description,
      answer,
    }: { title: string; description: string; answer: z.input<typeof Shown> },
    apply: (broadcasts: Broadcasts, db: Kysely<Database>, by: By, id: string) => Promise<unknown>,
  ) =>
    apiRequest({
      ...{ method: 'POST', path: `/broadcasts/{id}/${way}`, permission: 'emails.broadcast' },
      ...{ title, description, status: 200, params: Id, answer: Shown, example: { answer } },
      async run({ app, db, address, params: { id } }) {
        await apply(sure(broadcasts), db, byApp(app, address), id);
        return readOne(db, app, id);
      },
    });

  return {
    'broadcasts.list': apiRequest({
      ...{ method: 'GET', path: '/broadcasts', permission: 'emails.view' },
      title: 'List broadcasts',
      description: 'Gives the broadcasts of users and apps, with the newest first.',
      query: Page.extend({ emailId: z.uuid().optional().describe('Only those of this email.') }),
      answer: pageOf(Shown),
      example: { answer: { data: [example], next: null } },
      async run({ app, db, query: { after, emailId } }) {
        const before = readCursor(after, z.tuple([z.iso.datetime(), z.uuid()]));
        const which = { email: emailId, before, most: tools.pageSize + 1 };
        const rows = await sure(broadcasts).read(app, which, db);
        return tools.page(
          rows,
          '/broadcasts',
          { emailId },
          ({ exactly, id }) => [exactly, id],
          toShown,
        );
      },
    }),

    'broadcasts.read': apiRequest({
      ...{ method: 'GET', path: '/broadcasts/{id}', permission: 'emails.view' },
      title: 'Get a broadcast',
      description:
        'Gives one broadcast, with how far it is and what people did with the email. Those are the numbers under **Results**.',
      params: Id,
      answer: Shown.extend({
        totals: Totals.nullable().describe('Empty when someone deleted the email.'),
      }),
      example: { answer: { ...started, totals: exampleTotals } },
      async run({ app, db, params: { id } }) {
        const broadcast = await readOne(db, app, id);
        const { emailId: email } = broadcast;
        const totals = email ? await countTotals(db, { email, broadcast: id }) : null;
        return { ...broadcast, totals };
      },
    }),

    'broadcasts.add': apiRequest({
      ...{ method: 'POST', path: '/broadcasts' },
      permission: ['emails.broadcast', 'segments.view', 'contacts.view'],
      // Who it goes to is only known when it starts, and then the reach counts.
      reach: false,
      title: 'Start or plan a broadcast',
      description:
        'Sends the newest published version of an email to everyone in one or more segments. The command `email:send` starts it, so with that every minute it can take a minute. People who unsubscribed get no marketing emails, and the frequency limit and the automatic pause work as in Vocator. Send an `Idempotency-Key`, so the same request again never starts a second one.',
      body: NewBroadcast,
      answer: Shown,
      example: {
        body: { emailId, segments: [segment.id], startAt: '2027-01-15T09:00:00+01:00' },
        answer: example,
      },
      async run({ app, db, address, body: { emailId, without = [], again = false, ...body } }) {
        const id = crypto.randomUUID();
        const { language } = await db
          .selectFrom('apps')
          .select('language')
          .where('id', '=', app.id)
          .executeTakeFirstOrThrow();
        const wanted = { ...body, id, email: emailId, without, again, way: 'background' as const };
        await sure(broadcasts).start(db, byApp(app, address), wanted, { name: app.name, language });
        return readOne(db, app, id);
      },
    }),

    'broadcasts.pause': change(
      'pause',
      {
        title: 'Pause a broadcast',
        description:
          'Emails that are on their way still go out. One that is planned cannot be paused, but you can stop it. Without a change, you get the broadcast as it is.',
        answer: { ...started, status: 'paused' },
      },
      ({ pause }, ...given) => pause(...given),
    ),

    'broadcasts.continue': change(
      'continue',
      {
        title: 'Continue a broadcast',
        description:
          'Goes on with a broadcast that is paused, to the people who did not get it yet. When Vocator paused it because of bounces or spam reports, a user has to look at it first.',
        answer: started,
      },
      ({ resume }, db, by, id) =>
        resume(db, by, id, { way: 'background', name: sure(by.app).name }),
    ),

    'broadcasts.stop': change(
      'stop',
      {
        title: 'Stop a broadcast',
        description:
          'Stops a broadcast for good, also one that is planned. Whoever did not get the email yet does not get it any more.',
        answer: { ...started, status: 'stopped', endedAt: '2027-01-15T08:05:00.000Z' },
      },
      ({ stop }, ...given) => stop(...given),
    ),
  };
};

const statuses = ['waiting', 'sending', 'sent', 'failed', 'held', 'unclear'] as const;
type Counts = Record<(typeof statuses)[number], number>;

function toShown(row: Broadcast): z.input<typeof Shown> {
  const { id, emailId, name, status, problem, segments, without, again, limited, count } = row;
  return {
    ...{ id, emailId, name, status, problem, segments, without, again, limited },
    ...{ startedBy: row.userName, startAt: row.startAt.toISOString(), people: row.total },
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    counts: {
      ...(Object.fromEntries(statuses.map((status) => [status, count[status] ?? 0])) as Counts),
      heldByTestMode: count.test ?? 0,
    },
  };
}
