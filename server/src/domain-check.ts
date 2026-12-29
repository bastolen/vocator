import { createHash } from 'node:crypto';
import { domainToASCII } from 'node:url';

import { Router } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, DomainPart, DomainWhy, PluginContext } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import type { FindTxt } from './dns.ts';
import { checkDkim, checkDmarc, checkSpf } from './domain-records.ts';
import { fail } from './errors.ts';
import type { Account, MailSettings, SavedSender } from './mail.ts';
import { changedMeanwhile, inEnv as fromEnv, type Settings } from './settings.ts';
import { sure } from './sure.ts';

export const domainParts = ['spf', 'dkim', 'dmarc'] as const;
export type DomainPartName = (typeof domainParts)[number];
type Result = Record<DomainPartName, DomainPart>;
type Dismissed = Partial<Record<DomainPartName, string>>;

declare module '@vocator/plugin-kit/server' {
  interface Database {
    domainChecks: {
      domain: string;
      service: string;
      result: ColumnType<Result, string, string>;
      checkedAt: Generated<Date>;
      dismissed: ColumnType<Dismissed, string | undefined, string>;
      dkimName: Generated<string>;
    };
  }
}

/** The page about email looks again after this long. */
const freshFor = 10 * 60_000;
/** Someone who keeps clicking does not keep asking the mail service. */
const leastTime = 5000;

/** The name of a DKIM record, or only the part before `._domainkey`. Empty when nobody filled it in. */
const DkimName = z
  .string()
  .trim()
  .toLowerCase()
  .max(253, 'is too long.')
  .transform((name) => name.replace(/\.$/, ''))
  .refine(
    (name) => /^$|^[a-z\d_-]+(\.[a-z\d_-]+)*$/.test(name),
    'has to be the name of a DNS record, such as mail._domainkey.example.com',
  );

/** For the sender in .env. The others have it with the last result. */
const openDkimName = (settings: Settings) =>
  settings({ name: 'mail.dkim', settings: { name: { env: 'MAIL_DKIM_RECORD', rule: DkimName } } });

const OfSender = z.object({ sender: z.string() });

const ChangeDkim = OfSender.extend({
  name: z.string(),
  /** What they saw. */
  was: z.string(),
});

const Dismiss = OfSender.extend({
  part: z.enum(domainParts),
  /** What they saw, so nobody dismisses a warning that is new. */
  seen: z.string(),
  dismissed: z.boolean(),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  settings: Settings;
  mail: MailSettings;
  findTxt: FindTxt;
}

/** Looks whether inboxes can trust emails from the domain of the sender. It never stops an email. */
export function createDomainCheck({ db, allow, settings, mail, findTxt }: Options) {
  const dkimInEnv = openDkimName(settings).env?.name;

  /**
   * The domain and the mail service of a sender, which two senders can share. There is none for a
   * server on the own network.
   */
  function targetOf(sender: SavedSender, accounts: Account[]) {
    const account = accounts.find(({ id }) => id === sender.service);
    if (!account?.service || !account.values) {
      return;
    }
    const { address, inEnv } = sender;
    const domain = domainToASCII(address.slice(address.lastIndexOf('@') + 1)).toLowerCase();
    if (!domain.includes('.') || /^[\d.]+$/.test(domain)) {
      return;
    }
    const { id: accountId, service, values } = account;
    return { accountId, service, values, address, domain, inEnv };
  }
  type Target = NonNullable<ReturnType<typeof targetOf>>;

  async function findTarget(id: string) {
    const sender = (await mail.senders()).find((sender) => sender.id === id);
    return sender && targetOf(sender, await mail.accounts());
  }

  /** Every domain once for each mail service, with the senders that it is for. */
  async function allTargets() {
    const accounts = await mail.accounts();
    const all = new Map<string, Target & { senders: string[] }>();
    for (const sender of await mail.senders()) {
      const target = targetOf(sender, accounts);
      if (!target) {
        continue;
      }
      const key = `${target.domain} ${target.accountId}`;
      const known = all.get(key);
      if (known) {
        known.senders.push(sender.id);
      } else {
        all.set(key, { ...target, senders: [sender.id] });
      }
    }
    return [...all.values()];
  }

  const saved = ({ domain, accountId }: Target) =>
    db
      .selectFrom('domainChecks')
      .selectAll()
      .where('domain', '=', domain)
      .where('service', '=', accountId)
      .executeTakeFirst();

  /** Without an answer of the DNS, that part is unknown. */
  const look = (part: Promise<DomainPart>) =>
    part.catch((): DomainPart => ({ state: 'unknown', why: 'dns' }));

  async function checkSender({ service, values, address, domain }: Target, name?: string) {
    if (service.checkDomain) {
      return service
        .checkDomain(values as Record<string, string>, { address, domain }, { findTxt })
        .catch((error) => {
          const { problem } = (error ?? {}) as { problem?: string };
          console.warn(`The mail service did not say how the domain is: ${problem ?? 'refused'}.`);
          const why: DomainWhy = problem === 'key' || problem === 'access' ? problem : 'offline';
          const part: DomainPart = { state: 'unknown', why };
          return { spf: part, dkim: part };
        });
    }
    const record = name?.includes('.') ? name : `${name}._domainkey.${domain}`;
    const [spf, dkim] = await Promise.all([
      look(checkSpf(domain, findTxt)),
      name ? look(checkDkim(record, findTxt)) : ({ state: 'unknown', why: 'no-name' } as const),
    ]);
    return { spf, dkim };
  }

  async function check(now: Target, name?: string) {
    const [sender, dmarc] = await Promise.all([
      checkSender(now, name),
      look(checkDmarc(now.domain, findTxt)),
    ]);
    const { spf, dkim } = sender;
    const result = JSON.stringify({ spf, dkim, dmarc } satisfies Result);
    return db
      .insertInto('domainChecks')
      .values({ domain: now.domain, service: now.accountId, result })
      .onConflict((conflict) =>
        conflict.columns(['domain', 'service']).doUpdateSet({ result, checkedAt: sql`now()` }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  const dkimNameOf = ({ inEnv }: Target, row?: { dkimName: string }) =>
    (inEnv && dkimInEnv) || row?.dkimName || '';

  /** What is known, or a new look when that is too old. */
  async function read(target: Target, age: number) {
    const old = await saved(target);
    const isFresh = old && Date.now() - old.checkedAt.getTime() < age;
    return isFresh ? old : check(target, dkimNameOf(target, old));
  }

  async function show(sender: string, age: number) {
    const target = await findTarget(sender);
    if (!target) {
      return null;
    }
    const { domain, service, inEnv } = target;
    const row = await read(target, age);
    const parts = domainParts.map((name) => {
      const part = row.result[name];
      const seen = markOf(part);
      return { ...part, part: name, seen, dismissed: row.dismissed[name] === seen };
    });
    return {
      ...{ domain, checkedAt: row.checkedAt, parts },
      // The other services say it themselves.
      dkimName: service.checkDomain
        ? null
        : { name: dkimNameOf(target, row), inEnv: Boolean(inEnv && dkimInEnv) },
    };
  }

  const router = Router();
  router.get('/', allow('mail.view'), async (request, response) => {
    const { sender } = OfSender.parse(request.query);
    response.json({ check: await show(sender, freshFor) });
  });

  router.post('/', allow('mail.view'), async (request, response) => {
    const { sender } = OfSender.parse(request.body);
    response.json({ check: await show(sender, leastTime) });
  });

  /** A warning stays away for everyone, until the result is another one. */
  router.put('/dismissed', allow('mail.edit'), async (request, response) => {
    const { sender, part, seen, dismissed } = Dismiss.parse(request.body);
    const target = await findTarget(sender);
    const row = target && (await saved(target));
    if (!row || markOf(row.result[part]) !== seen) {
      throw fail(409, 'The result is another one now.', 'changed-meanwhile');
    }
    if ((row.dismissed[part] === seen) !== dismissed) {
      await db.transaction().execute(async (transaction) => {
        const change = JSON.stringify({ [part]: dismissed ? seen : null });
        await transaction
          .updateTable('domainChecks')
          .set({ dismissed: sql`jsonb_strip_nulls(dismissed || ${change}::jsonb)` })
          .where('domain', '=', row.domain)
          .where('service', '=', row.service)
          .execute();
        await record(transaction, {
          ...{ kind: 'mail.warning', userId: request.user.id, address: request.ip },
          details: { part, domain: row.domain, dismissed },
        });
      });
    }
    response.json({});
  });

  router.put('/dkim', allow('mail.edit'), async (request, response) => {
    const { sender, name: typed, was } = ChangeDkim.parse(request.body);
    const target = await findTarget(sender);
    if (!target) {
      throw fail(409, 'This sender has no domain to check.', 'changed-meanwhile');
    }
    if (target.inEnv && dkimInEnv) {
      throw fromEnv();
    }
    const { data: name, error } = DkimName.safeParse(typed);
    if (error) {
      throw fail(400, `The name ${sure(error.issues[0]).message}.`, 'bad-dkim-name');
    }
    await db.transaction().execute(async (transaction) => {
      const changed = await transaction
        .updateTable('domainChecks')
        // Makes the next one look again. What someone dismissed stays.
        .set({ dkimName: name, checkedAt: new Date(0) })
        .where('domain', '=', target.domain)
        .where('service', '=', target.accountId)
        .where('dkimName', '=', was)
        .returning('domain')
        .executeTakeFirst();
      if (!changed) {
        throw changedMeanwhile();
      }
      await record(transaction, {
        ...{ kind: 'mail.dkim', userId: request.user.id, address: request.ip },
        details: { to: name, domain: target.domain },
      });
    });
    response.json({});
  });

  /** Makes the next one look again, after a change of a mail service. */
  const forget = (service: string) =>
    db
      .updateTable('domainChecks')
      .set({ checkedAt: new Date(0) })
      .where('service', '=', service)
      .execute();

  return {
    router,
    forget,
    /** For the command. Gives the parts of each domain that need attention. */
    async run() {
      const found: { domain: string; wrong: DomainPartName[] }[] = [];
      // One by one, because a mail service does not like many questions at once.
      for (const target of await allTargets()) {
        found.push({ domain: target.domain, wrong: wrongIn(await read(target, 0)) });
      }
      return found;
    },
    /** What the last check found for each sender, without a new look. */
    async states() {
      const states = new Map<string, 'good' | 'wrong'>();
      for (const target of await allTargets()) {
        const row = await saved(target);
        const state = row && (wrongIn(row).length ? 'wrong' : 'good');
        if (state) {
          for (const sender of target.senders) {
            states.set(sender, state);
          }
        }
      }
      return states;
    },
    /** The same for the dashboard, with only what is wrong. */
    async wrong() {
      const found: { domain: string; sender: string; wrong: DomainPartName[] }[] = [];
      for (const target of await allTargets()) {
        const row = await saved(target);
        const wrong = row ? wrongIn(row) : [];
        const { domain, senders } = target;
        if (wrong.length) {
          found.push({ domain, sender: sure(senders[0]), wrong });
        }
      }
      return found;
    },
  };
}

export type DomainCheck = ReturnType<typeof createDomainCheck>;

const wrongIn = ({ result, dismissed }: { result: Result; dismissed: Dismissed }) =>
  domainParts.filter(
    (part) => result[part].state === 'wrong' && dismissed[part] !== markOf(result[part]),
  );

/** Another one for every other result. The order in the database is not the one of the code. */
function markOf(part: DomainPart) {
  const { state, why, name, found, records = [] } = part;
  const lines = records.map(({ type, name, value }) => [type, name, value]).sort();
  const text = JSON.stringify([state, why, name, found, lines]);
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}
