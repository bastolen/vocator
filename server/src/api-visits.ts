import { sql } from 'kysely';
import { z } from 'zod';

import type { ApiRequest } from '@vocator/plugin-kit/server';

import { existing } from './api-contacts.ts';
import { apiRequest, Page, pageOf, readCursor, type ApiTools } from './api-request.ts';
import { exactly } from './exactly.ts';
import { eventKinds } from './tracking-place.ts';
import { mostShownPages, readVisits } from './website-visits.ts';

const Time = z.iso.datetime();

const Visit = z.object({
  id: z.uuid(),
  website: z.string().describe('For example `shop.example.com`.'),
  startedAt: Time,
  lastViewAt: Time.describe('When this person last opened a page or did something.'),
  pages: z
    .array(
      z.object({
        at: Time,
        address: z.string().describe('Without what comes after the `?`.'),
        title: z.string(),
      }),
    )
    .describe(`The first ${mostShownPages}, in the order that they were opened.`),
  pageCount: z.int().describe('How many pages there are in total.'),
  events: z
    .array(
      z.object({
        at: Time,
        kind: z
          .enum(eventKinds)
          .describe('`bottom` is scrolling to the bottom. `event` is one that the website sent.'),
        name: z
          .string()
          .describe(
            'The address of the link or file, the search words, or the name that the website gave.',
          ),
        details: z.record(z.string(), z.string()),
      }),
    )
    .describe(`The first ${mostShownPages}, in the order that they happened.`),
  eventCount: z.int().describe('How many events there are in total.'),
  source: z.string().nullable().describe('The other website that they came from.'),
  utm: z.record(z.string(), z.string()).describe('The UTM values in the address.'),
  email: z
    .object({ id: z.uuid().nullable().describe('Empty when it was deleted.'), name: z.string() })
    .nullable()
    .describe('The email with the link that they clicked.'),
  device: z
    .object({
      kind: z.enum(['computer', 'phone', 'tablet']),
      browser: z.string().nullable(),
      system: z.string().nullable(),
    })
    .nullable(),
});

/** Only reading. The script, the website and plugins add visits. */
export const visitRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'contacts.visits': apiRequest({
    ...{ method: 'GET', path: '/contacts/{id}/visits' },
    permission: ['contacts.visits', 'contacts.view'],
    title: 'List the website visits of a contact',
    description:
      'Gives the visits of this contact to your websites and landing pages, with their pages and events. The newest visit comes first.',
    params: z.object({ id: z.uuid().describe('The ID of the contact in Vocator.') }),
    query: Page,
    answer: pageOf(Visit),
    example: {
      answer: {
        data: [
          {
            ...{ id: '0199f1c6-5d02-7e4b-8a17-2c9b7d1e6f30', website: 'shop.example.com' },
            startedAt: '2027-02-02T11:05:21.310Z',
            lastViewAt: '2027-02-02T11:09:02.114Z',
            pages: [
              {
                at: '2027-02-02T11:05:21.310Z',
                address: 'shop.example.com/courses/ceramics',
                title: 'Ceramics',
              },
            ],
            pageCount: 1,
            events: [
              {
                ...{ at: '2027-02-02T11:09:02.114Z', kind: 'event', name: 'Added to cart' },
                details: { course: 'Ceramics' },
              },
            ],
            eventCount: 1,
            ...{ source: null, utm: { campaign: 'spring' }, email: null },
            device: { kind: 'phone', browser: 'Safari', system: 'iOS' },
          },
        ],
        next: null,
      },
    },
    async run({ app, db, params, query: { after } }) {
      const id = await existing(db, params.id, app);
      const from = readCursor(after, z.tuple([z.iso.datetime(), z.uuid()]));
      const rows = await db
        .selectFrom('websiteVisits')
        .leftJoin('contactDevices as device', 'device.id', 'websiteVisits.deviceId')
        .select(['websiteVisits.id', 'website', 'startedAt', 'device.kind', 'browser', 'system'])
        .select(exactly('startedAt'))
        .where('websiteVisits.contactId', '=', id)
        .$if(from !== undefined, (query) =>
          query.where(
            sql<boolean>`(started_at, website_visits.id) < (${from?.[0]}::timestamptz, ${from?.[1]}::uuid)`,
          ),
        )
        .orderBy('startedAt', 'desc')
        .orderBy('websiteVisits.id', 'desc')
        .limit(tools.pageSize + 1)
        .execute();
      const visits = await readVisits(
        db,
        rows.map((row) => row.id),
      );
      // A visit that was deleted in between is not in the second answer.
      const found = rows.flatMap((row) => {
        const visit = visits.get(row.id);
        return visit ? [{ ...row, visit }] : [];
      });
      return tools.page(
        found,
        `/contacts/${id}/visits`,
        {},
        (row) => [row.exactly, row.id],
        ({ id, website, startedAt, kind, browser, system, visit }): z.infer<typeof Visit> => ({
          ...{ id, website, startedAt: startedAt.toISOString() },
          lastViewAt: visit.lastViewAt.toISOString(),
          pages: visit.pages.map((page) => ({ ...page, at: toTime(page.at) })),
          pageCount: visit.count,
          events: visit.events.map((event) => ({ ...event, at: toTime(event.at) })),
          ...{ eventCount: visit.eventCount, source: visit.source },
          utm: visit.utm as Record<string, string>,
          email: visit.email && { id: visit.email.id ?? null, name: visit.email.name },
          device: kind && { kind, browser, system },
        }),
      );
    },
  }),
});

/** PostgreSQL writes times in JSON in its own way. */
const toTime = (at: string) => new Date(at).toISOString();
