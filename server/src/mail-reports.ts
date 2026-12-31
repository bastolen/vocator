import { randomBytes, timingSafeEqual } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

import express, { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, MailReport } from '@vocator/plugin-kit/server';

import type { Bounces } from './bounces.ts';
import type { createEmailClicks } from './email-clicks.ts';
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
/** In a large broadcast many reports come in every second, and the page only shows the minute. */
const mostOften = 60_000;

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
  /** Counts an open. Not for a mailbox, which never tells about those. */
  opened?: ReturnType<typeof createEmailClicks>['reported'];
  patience?: number;
}

/** Where mail services say what happened to an email, at `/webhooks/mail/<service>/<secret>`. */
export function mailReportsRouter({ settings, address, ...tools }: Options) {
  const router = Router();
  const heard = new Map<string, number>();

  /** Not for every report, or they would all wait for the same row. */
  async function hear(service: string) {
    const now = Date.now();
    if (now - (heard.get(service) ?? 0) < mostOften) {
      return;
    }
    heard.set(service, now);
    await remember(tools.db, service, { heardAt: new Date(now) }).catch((error) => {
      heard.delete(service);
      throw error;
    });
  }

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
        const { message, problem } = error as Error & { problem?: string };
        // The message about wrong JSON has a piece of it, which can be an address.
        const why = error instanceof SyntaxError ? 'it is not JSON.' : message;
        console.warn(`A report of ${service} was not right: ${why}`);
        // Mail services only try again after an error of the server.
        return void response.status(problem === 'offline' ? 503 : 400).end();
      }
      const { title, titles } = account.service;
      try {
        await hear(service);
        await saveReports(tools, service, found, { title, titles });
      } catch (error) {
        console.error(`The reports of ${service} could not be saved: ${kindOf(error)}.`);
        return void response.status(503).end();
      }
      response.status(200).end();
    },
  );

  return router;
}

interface One {
  report: MailReport;
  serviceId: string;
}

/**
 * Saves what happened to emails of Vocator, each on its own, and gives how many it knew. Throws when it
 * could save none of them, so the service sends them again. When only some fail, the others already
 * count, so it logs how many are lost.
 */
export async function saveReports(
  { db, bounces, opened, patience = secondLook }: Omit<Options, 'settings' | 'address'>,
  service: string,
  reports: MailReport[],
  from?: { title: string; titles?: Record<string, string> },
) {
  const all = reports.map((report): One => ({ report, serviceId: `${service}:${report.id}` }));
  // An open with a code belongs to nobody, so nothing looks up who got the email.
  const isInTotals = ({ report }: One) => report.kind === 'opened' && Boolean(report.code);
  const others = all.filter((one) => !isInTotals(one));
  const known = await findKnown(db, others);
  // Nobody opens an email that fast, and an open must not hold up the others.
  const rest = others.filter(
    ({ report, serviceId }) => report.kind !== 'opened' && !known.has(serviceId),
  );
  if (rest.length) {
    await wait(patience);
    for (const id of await findKnown(db, rest)) {
      known.add(id);
    }
  }
  // The others are emails of Vocator itself, or of something else with the same account.
  const ours = all.filter((one) => isInTotals(one) || known.has(one.serviceId));
  const arrived = ours.filter(({ report }) => report.kind === 'arrived');

  const save = async ({ report, serviceId }: One) => {
    if (report.kind === 'arrived') {
      await bounces.arrived([{ serviceId, at: report.at }]);
    } else if (report.kind === 'opened') {
      await opened?.(report, serviceId, from);
    } else {
      await bounces.save(report, serviceId);
    }
  };
  let left = ours;
  if (arrived.length > 1) {
    try {
      await bounces.arrived(arrived.map(({ report: { at }, serviceId }) => ({ serviceId, at })));
      left = ours.filter(({ report }) => report.kind !== 'arrived');
    } catch {
      // One of them can be the problem, so each gets its own turn below.
    }
  }
  let problem: unknown;
  for (let turn = 0; turn < 2; turn++) {
    const failed: One[] = [];
    for (const one of left) {
      await save(one).catch((error: unknown) => {
        problem = error;
        failed.push(one);
      });
    }
    left = failed;
  }
  if (left.length && left.length === ours.length) {
    throw problem;
  }
  if (left.length) {
    console.error(
      `Of ${ours.length} reports of ${service}, ${left.length} could not be saved: ${kindOf(problem)}.`,
    );
  }
  return others.filter(({ serviceId }) => known.has(serviceId)).length;
}

/** Only what kind of error it is. The message of the database can have an address in it. */
function kindOf(error: unknown) {
  const { name, code } = (error ?? {}) as { name?: string; code?: unknown };
  return typeof code === 'string' ? code : (name ?? 'unknown');
}

async function findKnown(db: Kysely<Database>, all: One[]) {
  if (!all.length) {
    return new Set<string>();
  }
  const ids = all.map(({ serviceId }) => serviceId);
  const rows = await db
    .selectFrom('sentEmails')
    .select('serviceId')
    .where('serviceId', 'in', ids)
    .execute();
  return new Set(rows.map(({ serviceId }) => sure(serviceId)));
}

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

/** After so many emails, and after a day, a service that says nothing is probably not set up right. */
const enoughEmails = 20;
const aDay = 24 * 60 * 60_000;

/** Whether a service should have told something by now about the emails that went out with it. */
export async function isSilent(
  db: Kysely<Database>,
  service: string,
  { heardAt = null, turnedOnAt = null }: { heardAt?: Date | null; turnedOnAt?: Date | null } = {},
) {
  const since = Math.max(heardAt?.getTime() ?? 0, turnedOnAt?.getTime() ?? 0);
  if (Date.now() - since < aDay) {
    return false;
  }
  const { rows } = await sql`
    select from sent_emails
    where starts_with(service_id, ${`${service}:`}) and status in ('sent', 'unclear')
      and ended_at > ${new Date(since)} and ended_at < now() - interval '1 day'
    limit ${enoughEmails}`.execute(db);
  return rows.length === enoughEmails;
}
