import { randomBytes, timingSafeEqual } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

import express, { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, MailReport } from '@vocator/plugin-kit/server';

import type { Bounces } from './bounces.ts';
import type { MailSettings } from './mail.ts';
import type { Settings } from './settings.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    mailReports: { service: string; turnedOnAt: Date | null; heardAt: Date | null };
  }
}

/** An email can bounce before its answer is saved, so an unknown one gets a second look. */
const secondLook = 2000;

export type ReportAddress = ReturnType<typeof openReportAddress>;

/** The secret in the address for the reports of mail services. It is made on the first use. */
export function openReportAddress(settings: Settings, publicUrl: string) {
  const store = settings({
    name: 'mail.reports',
    settings: { key: { rule: z.string().regex(/^[\w-]{32}$/), secret: true } },
  });
  async function key(db: Kysely<Database>) {
    const { values, version } = await store.saved(db);
    if (values) {
      return values.key;
    }
    const key = randomBytes(24).toString('base64url');
    // When two people look at the same time, the first one counts.
    await store.save(db, { key }, version).catch(() => {});
    return (await store.saved(db)).values?.key ?? key;
  }
  return {
    async of(db: Kysely<Database>, service: string) {
      const base = publicUrl.replace(/\/+$/, '');
      return `${base}/webhooks/mail/${encodeURIComponent(service)}/${await key(db)}`;
    },
    async isRight(given: string) {
      const right = Buffer.from((await store.saved()).values?.key ?? '');
      const other = Buffer.from(given);
      return right.length > 0 && right.length === other.length && timingSafeEqual(right, other);
    },
  };
}

interface Options {
  db: Kysely<Database>;
  settings: MailSettings;
  address: ReportAddress;
  bounces: Bounces;
  patience?: number;
}

/** Where mail services say what happened to an email, at `/webhooks/mail/<service>/<secret>`. */
export function mailReportsRouter({ settings, address, ...tools }: Options) {
  const router = Router();

  router.post(
    '/:service/:key',
    // Amazon says that its JSON is plain text.
    express.text({ type: () => true, limit: '5mb' }),
    async ({ params, headers, body }, response) => {
      const service = String(params.service);
      // First the secret, so nobody else can make Vocator read settings.
      const account =
        (await address.isRight(String(params.key))) && (await settings.account(service));
      if (!account || !account.values || !account.service?.reports) {
        return void response.status(404).end();
      }
      const {
        values,
        service: { reports },
      } = account;
      let found: MailReport[];
      try {
        found = await reports.read(values as Record<string, string>, {
          ...{ headers, body: typeof body === 'string' ? body : '' },
        });
      } catch (error) {
        console.warn(`A report of ${service} was not right: ${(error as Error).message}`);
        return void response.status(400).end();
      }
      await remember(tools.db, service, { heardAt: new Date() });
      await saveReports(tools, service, found);
      response.status(200).end();
    },
  );

  return router;
}

/** Saves what happened to emails of Vocator, and gives how many it knew. */
export async function saveReports(
  { db, bounces, patience = secondLook }: Pick<Options, 'db' | 'bounces' | 'patience'>,
  service: string,
  reports: MailReport[],
) {
  const all = reports.map((report) => ({ report, serviceId: `${service}:${report.id}` }));
  if (!all.length) {
    return 0;
  }
  const known = await findKnown(db, all);
  const rest = all.filter(({ serviceId }) => !known.has(serviceId));
  if (rest.length) {
    await wait(patience);
    for (const id of await findKnown(db, rest)) {
      known.add(id);
    }
  }
  // The others are emails of Vocator itself, or of something else with the same account.
  const ours = all.filter(({ serviceId }) => known.has(serviceId));
  const arrived = ours.filter(({ report }) => report.kind === 'arrived');
  if (arrived.length) {
    await bounces.arrived(arrived.map(({ report: { at }, serviceId }) => ({ serviceId, at })));
  }
  for (const { report, serviceId } of ours) {
    if (report.kind !== 'arrived') {
      await bounces.save(report, serviceId);
    }
  }
  return ours.length;
}

const findKnown = async (db: Kysely<Database>, all: { serviceId: string }[]) =>
  new Set(
    (
      await db
        .selectFrom('sentEmails')
        .select('serviceId')
        .where(
          'serviceId',
          'in',
          all.map(({ serviceId }) => serviceId),
        )
        .execute()
    ).map(({ serviceId }) => sure(serviceId)),
  );

/** Saves when a service told something, or when someone turned its reports on. */
export const remember = (
  db: Kysely<Database>,
  service: string,
  when: { heardAt: Date } | { turnedOnAt: Date },
) =>
  db
    .insertInto('mailReports')
    .values({ service, ...when })
    .onConflict((row) => row.column('service').doUpdateSet(when))
    .execute();

/** When each service last told something, by its id. */
export const lastReports = async (db: Kysely<Database>) =>
  new Map(
    (await db.selectFrom('mailReports').selectAll().execute()).map(({ service, ...when }) => [
      service,
      when,
    ]),
  );
