import { ImapFlow } from 'imapflow';
import { type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, MailReport } from '@vocator/plugin-kit/server';

import { readBounce } from './bounce-message.ts';
import type { Bounces } from './bounces.ts';
import { remember, saveReports } from './mail-reports.ts';
import type { MailProblem, MailSettings } from './mail.ts';
import { describeServer, isThisComputer, serverUrl, type Server } from './server-url.ts';
import { namesOf, type Settings } from './settings.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    bounceMailboxes: {
      service: string;
      since: Generated<Date>;
      checkedAt: Date | null;
      problem: string | null;
      validity: string | null;
      /** PostgreSQL gives a bigint as text. */
      lastUid: Generated<string>;
    };
  }
}

type MailboxProblem = Exclude<MailProblem, 'address'>;

/** The first time, it does not go back further than this. */
const firstDays = 7;
const atOnce = 100;
/** Enough for what a mail server says. After that comes the email that came back. */
const mostBytes = 256 * 1024;

export const imapUrl = serverUrl('imap', { tls: 993, starttls: 143 });

const Address = z
  .string()
  .max(320, 'is too long.')
  .regex(/^[^\s<>"(),;:\\@]+@[^\s<>"(),;:\\@]+$/, 'has to be an email address.');

export const isAddress = (address: string) => Address.safeParse(address).success;

const parts = {
  address: { env: 'MAIL_BOUNCE_ADDRESS', rule: Address },
  url: { env: 'MAIL_BOUNCE_MAILBOX', rule: imapUrl.rule, secret: true },
} as const;

/** The mailbox of each mail service. That of the one in .env can be in .env too. */
export function openMailboxSettings(open: Settings, canBeInEnv?: boolean) {
  const { env } = open({ name: 'mail.env.mailbox', settings: parts });
  if (env && !canBeInEnv) {
    throw new Error(`${namesOf(parts).join(' and ')} only work together with SMTP_URL.`);
  }
  return (service: string) => {
    const store = open({
      name: `mail.${service}.mailbox`,
      settings: { address: { rule: Address }, url: { rule: imapUrl.rule, secret: true } },
    });
    const inEnv = service === 'env' ? env : undefined;
    return {
      ...store,
      env: inEnv,
      async read() {
        const { version, values, broken = false } = await store.saved();
        return {
          ...{ version, inEnv: Boolean(inEnv) },
          ...{ values: inEnv ?? values, broken: !inEnv && broken },
        };
      },
    };
  };
}

interface Options {
  db: Kysely<Database>;
  settings: MailSettings;
  bounces: Bounces;
  patience?: number;
}

export type Mailboxes = ReturnType<typeof createMailboxes>;

/** Reads which emails came back, for mail services that do not tell it themselves. */
export function createMailboxes({ db, settings, bounces, patience }: Options) {
  const stateOf = (service: string) =>
    db.selectFrom('bounceMailboxes').selectAll().where('service', '=', service).executeTakeFirst();

  const save = (
    service: string,
    change: { checkedAt?: Date; problem?: string | null; validity?: string; lastUid?: string },
    from: Kysely<Database> = db,
  ) =>
    from
      .insertInto('bounceMailboxes')
      .values({ service, ...change })
      .onConflict((row) => row.column('service').doUpdateSet({ service, ...change }))
      .execute();

  /** Everything that came in since the last time. Gives how many emails of Vocator came back. */
  async function readNew(service: string, server: Server, signal: AbortSignal) {
    let count = 0;
    await inInbox(server, async (client, validity) => {
      const state = await stateOf(service);
      const isKnown = state?.validity === validity;
      let last = isKnown ? Number(state.lastUid) : 0;
      const since = new Date(Date.now() - firstDays * 24 * 60 * 60_000);
      const found = await client.search(isKnown ? { uid: `${last + 1}:*` } : { since }, {
        uid: true,
      });
      // A server always gives the last one, also when that is not new.
      const uids = (found || []).filter((uid) => uid > last).toSorted((a, b) => a - b);
      while (uids.length && !signal.aborted) {
        const some = uids.splice(0, atOnce);
        const reports = await readSome(client, some);
        const ours = await saveReports({ db, bounces, patience }, service, reports);
        if (ours) {
          await remember(db, service, { heardAt: new Date() });
        }
        count += ours;
        last = sure(some.at(-1));
        await save(service, { validity, lastUid: String(last) });
      }
      if (!isKnown && !last) {
        await save(service, { validity, lastUid: '0' });
      }
    });
    return count;
  }

  return {
    /** Whether Vocator can read this mailbox. Throws when it cannot. */
    tryOut: (server: Server) => inInbox(server, async () => {}),
    problemOf,

    /** What the page of a mail service shows about it. */
    async describe(service: string) {
      const { version, values, broken, inEnv } = await settings.mailbox(service).read();
      const state = await stateOf(service);
      return {
        ...{ version, broken, inEnv, env: inEnv ? namesOf(parts) : [] },
        saved: values && { address: values.address, ...describeServer(values.url) },
        checkedAt: state?.checkedAt ?? null,
        problem: state?.problem ?? null,
      };
    },

    /** Starts at the beginning, for a mailbox that is new or another one. */
    async startAgain(transaction: Kysely<Database>, service: string) {
      await transaction.deleteFrom('bounceMailboxes').where('service', '=', service).execute();
      await save(service, {}, transaction);
    },

    async forget(transaction: Kysely<Database>, service: string) {
      await transaction.deleteFrom('bounceMailboxes').where('service', '=', service).execute();
      await transaction
        .deleteFrom('settings')
        .where('name', '=', `mail.${service}.mailbox`)
        .execute();
    },

    /** For the command `bounce:read`. Gives whether it could read all of them. */
    async run(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
      let good = true;
      let some = false;
      for (const { id, service } of await settings.accounts()) {
        if (!service?.hasMailbox || signal.aborted) {
          continue;
        }
        const { values, broken } = await settings.mailbox(id).read();
        if (!values && !broken) {
          continue;
        }
        some = true;
        try {
          if (!values) {
            throw Object.assign(new Error('Not readable'), { authenticationFailed: true });
          }
          const count = await readNew(id, values.url, signal);
          await save(id, { checkedAt: new Date(), problem: null });
          log.log(`Emails that came back to ${values.address}: ${count}.`);
        } catch (error) {
          good = false;
          const problem = problemOf(error);
          await save(id, { checkedAt: new Date(), problem });
          const address = values?.address ?? 'bounces';
          log.error(`The mailbox for ${address} could not be read: ${problem}.`);
        }
      }
      if (!some) {
        log.log('There is no mailbox to read. Set one up at a mail server with SMTP.');
      }
      return good;
    },
  };
}

/** Only opens it to read, so everything stays as new as it was. */
async function inInbox(
  { host, port, security, user, password }: Server,
  work: (client: ImapFlow, validity: string) => Promise<unknown>,
) {
  const local = isThisComputer(host);
  const client = new ImapFlow({
    ...{ host, port, secure: security === 'tls' },
    ...(security === 'starttls' && { doSTARTTLS: !local }),
    auth: { user, pass: password },
    ...{ logger: false, disableAutoIdle: true },
    ...{ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 40_000 },
  });
  // The work fails too then. Without this, it would stop all of Vocator.
  client.on('error', () => {});
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const { mailbox } = client;
      await work(client, mailbox ? String(mailbox.uidValidity) : '');
    } finally {
      lock.release();
    }
    await client.logout().catch(() => {});
  } finally {
    client.close();
  }
}

/** Reads what mail servers sent. What people wrote is not even fetched. */
async function readSome(client: ImapFlow, uids: number[]) {
  const all = await client.fetchAll(
    uids,
    { uid: true, internalDate: true, headers: ['content-type'] },
    { uid: true },
  );
  const reports: MailReport[] = [];
  for (const { uid, internalDate, headers } of all) {
    if (!/multipart\/report/i.test(headers?.toString() ?? '')) {
      continue;
    }
    const message = await client.fetchOne(
      String(uid),
      { source: { start: 0, maxLength: mostBytes } },
      { uid: true },
    );
    const found = message && message.source && readBounce(message.source);
    if (!found) {
      continue;
    }
    const at = internalDate ? new Date(internalDate) : undefined;
    reports.push({ kind: 'bounced', id: found.id, at, ...found.bounce });
  }
  return reports;
}

function problemOf(error: unknown): MailboxProblem {
  const {
    authenticationFailed,
    code = '',
    message = '',
  } = (error ?? {}) as {
    authenticationFailed?: boolean;
    code?: string;
    message?: string;
  };
  if (authenticationFailed) {
    return 'login';
  }
  if (/TIMEOUT|TIMEDOUT/i.test(code)) {
    return 'timeout';
  }
  if (/^(ECONN|ENOTFOUND|EAI_|EHOST|ENET|EDNS|NoConnection|EConnectionClosed)/.test(code)) {
    return 'unreachable';
  }
  if (/TLS|SSL|CERT|SELF_SIGNED|UNABLE_TO/i.test(`${code} ${message}`)) {
    return 'tls';
  }
  return 'refused';
}
