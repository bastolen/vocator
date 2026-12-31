import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { Router, type Request } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import { emails } from '@vocator/emails';
import type { Database, PluginContext, Unchecked } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import type { Auth } from './auth.ts';
import { imapUrl, isAddress, type Mailboxes } from './bounce-mailbox.ts';
import type { DomainCheck } from './domain-check.ts';
import { Following, type EmailFollowing } from './email-following.ts';
import { Limit, type EmailLimit } from './email-limit.ts';
import { mayEmail } from './email-limits.ts';
import { Pace, type openPace } from './email-pace.ts';
import { fail } from './errors.ts';
import { isSilent, lastReports, remember, type ReportAddress } from './mail-reports.ts';
import {
  inEnvId,
  readSender,
  type Account,
  type MailService,
  type MailSettings,
  type Sender,
} from './mail.ts';
import { changedMeanwhile, check, inEnv as fromEnv, namesOf, type Values } from './settings.ts';
import { sure } from './sure.ts';

const Name = z.string().trim().max(100);
const SenderFields = z.object({ name: Name, address: z.string().trim() });

const NewService = z.object({
  /** Such as `mailjet`. */
  kind: z.string(),
  name: Name.default(''),
  /** What someone typed for this kind, which knows itself what to expect. */
  typed: z.unknown(),
  /** The first one that uses it, which the test email comes from. */
  sender: SenderFields.optional(),
});

const ChangeService = z.object({
  name: Name,
  typed: z.unknown(),
  /** Of the settings that they saw. */
  version: z.int(),
});

/** The one in .env only has a service to choose. */
const ChangeSender = SenderFields.partial().extend({
  service: z.string(),
  /** Of the sender that they saw. Without it, this is a new one. */
  version: z.int().optional(),
});

const ChangeMailbox = z.object({
  /** Where emails come back to. */
  address: z.string().trim(),
  /** What someone typed about the server. */
  typed: z.unknown(),
  /** Of the settings that they saw. */
  version: z.int(),
});

const ChangeDefaults = z.object({
  marketing: z.string(),
  service: z.string(),
  version: z.int(),
});

const ChangeFollowing = z.object({
  /** How opens count, unless an email says something else. */
  opens: Following.opens,
  /** Whether clicks count in new emails. */
  clicks: Following.clicks,
  /** Of the settings that they saw. */
  versions: z.object({ opens: z.int(), clicks: z.int() }),
});

const ChangePace = z.object({
  perSecond: z.string(),
  /** Of the setting that they saw. */
  version: z.int(),
});

const ChangeLimit = z.object({
  ...{ emails: z.string(), days: z.string() },
  /** Of the setting that they saw. */
  version: z.int(),
});

interface Options {
  db: Kysely<Database>;
  auth: Auth;
  allow: PluginContext['allow'];
  settings: MailSettings;
  pace: ReturnType<typeof openPace>;
  following: EmailFollowing;
  limit: EmailLimit;
  reportAddress: ReportAddress;
  domains: Pick<DomainCheck, 'forget' | 'router' | 'states'>;
  mailboxes: Mailboxes;
}

/** The routes for how Vocator sends email, at `/auth/api/mail`. */
export function mailRouter(options: Options) {
  const { db, auth, allow, settings, pace, following, limit, reportAddress, domains, mailboxes } =
    options;
  const router = Router();
  router.use('/domain', domains.router);

  router.get('/', allow('mail.view'), async (request, response) => {
    const heard = await lastReports(db);
    // Whoever has the address can report anything, so it is only for who may set it up.
    const mayEdit = request.user.may('mail.edit');
    const accounts = await settings.accounts();
    const senders = await settings.senders();
    const [emailsOf, domainOf] = await Promise.all([countEmails(), domains.states()]);
    response.json({
      kinds: settings.kinds.map(({ service }) => {
        const { id, title, titles, description, descriptions, fields } = service;
        return { id, title, titles, description, descriptions, fields };
      }),
      services: await Promise.all(
        accounts.map(async ({ service, values, ...account }) => {
          const { id } = account;
          return {
            ...account,
            // Without the plugin that it belongs to, nothing about it is known.
            gone: !service,
            saved: service && values && service.describe(values),
            env: account.inEnv && service ? namesOf(service.settings) : [],
            ...(service?.reports && {
              reports: {
                steps: service.reports.steps,
                stepsIn: service.reports.stepsIn,
                canTurnOn: Boolean(service.reports.turnOn),
                address: mayEdit ? await reportAddress.of(db, id) : null,
                turnedOnAt: heard.get(id)?.turnedOnAt ?? null,
                heardAt: heard.get(id)?.heardAt ?? null,
                isSilent: await isSilent(db, id, heard.get(id)),
              },
            }),
            ...(service?.hasMailbox && {
              mailbox: {
                ...(await mailboxes.describe(id)),
                heardAt: heard.get(id)?.heardAt ?? null,
              },
            }),
          };
        }),
      ),
      senders: senders.map((sender) => ({
        ...sender,
        /** How many emails choose this one. */
        emails: emailsOf.get(sender.id) ?? 0,
        domain: domainOf.get(sender.id) ?? null,
      })),
      canMoveEnvSender: settings.canMoveEnvSender(),
      defaults: await settings.readDefaults(senders),
      // Where the test email goes.
      to: request.user.email,
      pace: {
        perSecond: await pace.current(),
        version: (await pace.saved()).version,
        inEnv: Boolean(pace.env),
      },
      limit: {
        ...(await limit.current()),
        version: (await limit.saved()).version,
        inEnv: Boolean(limit.env),
      },
      following: await readFollowing(),
    });
  });

  /** How many emails choose each sender, now or in what is published. */
  async function countEmails() {
    const { rows } = await sql<{ sender: string; count: number }>`
      select sender, count(distinct id)::int as count from (
        select id, draft ->> 'sender' as sender from emails where deleted_at is null
        union all
        select email_id, content ->> 'sender' from (
          select distinct on (email_id) email_id, content
          from email_versions join emails on emails.id = email_id
          where deleted_at is null order by email_id, number desc
        ) newest
      ) choices where sender is not null group by sender`.execute(db);
    return new Map(rows.map(({ sender, count }) => [sender, count]));
  }

  /** How many emails go out in a second. Nothing about it can be wrong, so there is no test email. */
  router.put('/pace', allow('mail.edit'), async (request, response) => {
    const { perSecond, version } = ChangePace.parse(request.body);
    if (pace.env) {
      throw fromEnv();
    }
    const { data: to, error } = Pace.safeParse(perSecond);
    if (error) {
      throw fail(400, `The number ${sure(error.issues[0]).message}.`, 'bad-pace');
    }
    const from = await pace.current();
    if (from !== to) {
      await db.transaction().execute(async (transaction) => {
        await pace.save(transaction, { perSecond: String(to) }, version);
        const { id: userId } = request.user;
        await record(transaction, {
          ...{ kind: 'mail.pace', userId, address: request.ip },
          details: { from: String(from), to: String(to) },
        });
      });
    }
    response.json({});
  });

  /** After how many marketing emails a broadcast leaves someone out. */
  router.put('/limit', allow('mail.edit'), async (request, response) => {
    const { version, ...typed } = ChangeLimit.parse(request.body);
    if (limit.env) {
      throw fromEnv();
    }
    const { data: to } = z.object(Limit).safeParse(typed);
    if (!to) {
      const isEmails = !Limit.emails.safeParse(typed.emails).success;
      throw isEmails
        ? fail(400, 'The number of emails has to be from 0 to 100.', 'bad-limit-emails')
        : fail(400, 'The number of days has to be from 1 to 365.', 'bad-limit-days');
    }
    const from = await limit.current();
    if (from.emails !== to.emails || from.days !== to.days) {
      await db.transaction().execute(async (transaction) => {
        const texts = { emails: String(to.emails), days: String(to.days) };
        await limit.save(transaction, texts, version);
        const { id: userId } = request.user;
        await record(transaction, {
          ...{ kind: 'mail.limit', userId, address: request.ip },
          details: texts,
        });
      });
    }
    response.json({});
  });

  /** Tells the mail service where its reports go. */
  router.post('/services/:id/reports', allow('mail.edit'), async (request, response) => {
    const now = await settings.account(String(request.params.id));
    const turnOn = now?.service?.reports?.turnOn;
    if (!now?.service || !now.values || !turnOn) {
      throw fail(409, 'This service has no reports to turn on.', 'no-reports');
    }
    const address = await reportAddress.of(db, now.id);
    if (!address.startsWith('https:')) {
      throw fail(409, 'Reports need an address with https.', 'reports-need-https');
    }
    try {
      await turnOn(now.values as Record<string, string>, address);
    } catch (error) {
      if ((error as { problem?: string }).problem === 'taken') {
        throw fail(409, 'The service sends its reports to something else.', 'reports-taken');
      }
      const problem = now.service.problemOf(error);
      console.warn(`The reports could not be turned on: ${problem}.`);
      throw fail(400, 'The reports could not be turned on.', `reports-${problem}`);
    }
    await remember(db, now.id, { turnedOnAt: new Date() });
    await record(db, {
      ...{ kind: 'mail.reports', userId: request.user.id, address: request.ip },
      subject: { name: nameOf(now) },
    });
    response.json({});
  });

  async function readFollowing() {
    const { opens, clicks } = await following.current();
    return {
      ...{ opens, clicks: clicks ? ('on' as const) : ('off' as const) },
      versions: {
        opens: (await following.opens.saved()).version,
        clicks: (await following.clicks.saved()).version,
      },
      inEnv: { opens: Boolean(following.opens.env), clicks: Boolean(following.clicks.env) },
    };
  }

  /** What counts in emails. What is in .env stays as it is there. */
  router.put('/following', allow('mail.edit'), async (request, response) => {
    const { versions, ...wanted } = ChangeFollowing.parse(request.body);
    const now = await readFollowing();
    const keys = (['opens', 'clicks'] as const).filter((key) => wanted[key] !== now[key]);
    if (keys.some((key) => now.inEnv[key])) {
      throw fromEnv();
    }
    await db.transaction().execute(async (transaction) => {
      for (const key of keys) {
        await following[key].save(transaction, { way: wanted[key] }, versions[key]);
        await record(transaction, {
          ...{ kind: 'mail.following', userId: request.user.id, address: request.ip },
          details: { what: key, from: now[key], to: wanted[key] },
        });
      }
    });
    response.json({});
  });

  /** Sends an email with exactly these settings, because only what works is saved. */
  async function tryOut(
    request: Request,
    service: MailService,
    values: Values<Unchecked>,
    from: Sender,
  ) {
    const { id: userId, name, email: to } = request.user;
    if (!(await mayEmail(db, userId, 'test'))) {
      throw fail(429, 'Too many tests. Wait an hour.', 'too-many-tests');
    }
    const mail = await emails(request.headers['accept-language']).test({ name });
    try {
      // Not through `emails`, so it also arrives in test mode. It only goes to whoever asks for it.
      await service.send(values, { ...mail, to, from });
    } catch (error) {
      const problem = service.problemOf(error);
      // Only the kind, because the answer of the server can say things that are nobody's business.
      console.warn(`A test email could not be sent: ${problem}.`);
      throw fail(400, 'The test email could not be sent.', `mail-${problem}`);
    }
    return to;
  }

  const about = (request: Request) => ({ userId: request.user.id, address: request.ip });

  /** Another mail service, with the first sender that uses it. */
  router.post('/services', allow('mail.edit'), auth.confirmChanges, async (request, response) => {
    const { kind, name, typed, sender } = NewService.parse(request.body);
    const service = settings.kindOf(kind);
    if (!service) {
      throw fail(400, 'Vocator cannot send email in this way.', 'check-input');
    }
    const texts = service.complete(typed);
    // The one in .env can still be without a service.
    const own = (await settings.senders()).find(({ inEnv, service }) => inEnv && !service);
    const from = sender ? checkSender(sender) : own;
    if (!from) {
      throw badSender();
    }
    const to = await tryOut(request, service, check(service.settings, texts), from);
    const id = `${kind}-${randomBytes(6).toString('hex')}`;
    await db.transaction().execute(async (transaction) => {
      await transaction.insertInto('mailServices').values({ id, kind, name }).execute();
      await settings.storeOf(id, service).save(transaction, texts);
      if (sender) {
        await transaction
          .insertInto('mailSenders')
          .values({ ...from, service: id })
          .execute();
      } else {
        await settings.envService.save(transaction, { id });
      }
      await record(transaction, {
        ...{ kind: 'mail.service.added', ...about(request) },
        subject: { name: name || service.title },
      });
      if (sender) {
        await record(transaction, {
          ...{ kind: 'mail.sender.added', ...about(request), subject: { name: labelOf(from) } },
        });
      }
    });
    response.json({ id, to });
  });

  router.put(
    '/services/:id',
    allow('mail.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const { name, typed, version } = ChangeService.parse(request.body);
      const now = await findAccount(request);
      const { id, service } = now;
      if (!service) {
        throw fail(409, 'The plugin of this service is not there.', 'service-gone');
      }
      if (version !== now.version) {
        throw changedMeanwhile();
      }
      const texts = service.complete(typed, now.values);
      const values = check(service.settings, texts);
      const isSame = isDeepStrictEqual(values, now.values);
      if (isSame && name === now.name) {
        return void response.json({});
      }
      // Nothing goes out with one that has no senders, so the first sender tests it.
      const from = isSame
        ? undefined
        : (await settings.senders()).find((one) => one.service === id);
      const to = from && (await tryOut(request, service, values, from));
      await db.transaction().execute(async (transaction) => {
        await settings.storeOf(id, service).save(transaction, texts, version);
        await transaction.updateTable('mailServices').set({ name }).where('id', '=', id).execute();
        await record(transaction, {
          ...{ kind: 'mail.service.changed', ...about(request) },
          subject: { name: name || service.title },
        });
      });
      if (!isSame) {
        await domains.forget(id);
      }
      response.json({ to });
    },
  );

  router.delete(
    '/services/:id',
    allow('mail.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const now = await findAccount(request);
      const { id } = now;
      if ((await settings.senders()).some(({ service }) => service === id)) {
        throw fail(409, 'A sender uses this mail service.', 'service-used');
      }
      await db.transaction().execute(async (transaction) => {
        // A sender that someone adds at this moment stops this.
        await transaction.deleteFrom('mailServices').where('id', '=', id).execute();
        await transaction.deleteFrom('settings').where('name', '=', `mail.${id}`).execute();
        await transaction.deleteFrom('mailReports').where('service', '=', id).execute();
        await mailboxes.forget(transaction, id);
        await transaction.deleteFrom('domainChecks').where('service', '=', id).execute();
        await record(transaction, {
          ...{ kind: 'mail.service.deleted', ...about(request), subject: { name: nameOf(now) } },
        });
      });
      response.json({});
    },
  );

  /** The mailbox where emails come back. The mail service itself can be the one in .env. */
  router.put(
    '/services/:id/mailbox',
    allow('mail.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const { address, typed, version } = ChangeMailbox.parse(request.body);
      const { account, store, now } = await findMailbox(request);
      if (version !== now.version) {
        throw changedMeanwhile();
      }
      if (!isAddress(address)) {
        throw fail(400, 'This is not an email address.', 'bad-bounce-address');
      }
      const texts = { address, url: imapUrl.complete(typed, now.values?.url) };
      const server = imapUrl.rule.parse(texts.url);
      if (!server.user) {
        throw fail(400, 'A mailbox needs a username.', 'mailbox-user');
      }
      const isSameServer = isDeepStrictEqual(server, now.values?.url);
      if (isSameServer && address === now.values?.address) {
        return void response.json({});
      }
      if (!isSameServer) {
        await tryMailbox(request, server);
      }
      const isSameBox = server.host === now.values?.url.host && server.user === now.values.url.user;
      await db.transaction().execute(async (transaction) => {
        await store.save(transaction, texts, version);
        if (!isSameBox) {
          await mailboxes.startAgain(transaction, account.id);
        }
        await record(transaction, {
          ...{
            kind: 'mail.mailbox.changed',
            ...about(request),
            subject: { name: nameOf(account) },
          },
          details: { address },
        });
      });
      response.json({});
    },
  );

  router.delete(
    '/services/:id/mailbox',
    allow('mail.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const { account } = await findMailbox(request);
      await db.transaction().execute(async (transaction) => {
        await mailboxes.forget(transaction, account.id);
        await record(transaction, {
          ...{
            kind: 'mail.mailbox.deleted',
            ...about(request),
            subject: { name: nameOf(account) },
          },
        });
      });
      response.json({});
    },
  );

  /** Only a mailbox that Vocator can read is saved. */
  async function tryMailbox(request: Request, server: Parameters<Mailboxes['tryOut']>[0]) {
    if (!(await mayEmail(db, request.user.id, 'test'))) {
      throw fail(429, 'Too many tests. Wait an hour.', 'too-many-tests');
    }
    try {
      await mailboxes.tryOut(server);
    } catch (error) {
      const problem = mailboxes.problemOf(error);
      console.warn(`A mailbox could not be read: ${problem}.`);
      throw fail(400, 'The mailbox could not be read.', `mailbox-${problem}`);
    }
  }

  async function findMailbox(request: Request) {
    const account = await settings.account(String(request.params.id));
    if (!account?.service?.hasMailbox) {
      throw fail(404, 'This mail service has no mailbox.', 'no-service');
    }
    const store = settings.mailbox(account.id);
    if (store.env) {
      throw fromEnv();
    }
    return { account, store, now: await store.read() };
  }

  router.post('/senders', allow('mail.edit'), auth.confirmChanges, async (request, response) => {
    const { name = '', address = '', service } = ChangeSender.parse(request.body);
    const from = checkSender({ name, address });
    const to = await tryService(request, service, from);
    const { id } = await db.transaction().execute(async (transaction) => {
      await record(transaction, {
        ...{ kind: 'mail.sender.added', ...about(request), subject: { name: labelOf(from) } },
      });
      return transaction
        .insertInto('mailSenders')
        .values({ ...from, service: inTable(service) })
        .returning('id')
        .executeTakeFirstOrThrow();
    });
    response.json({ id, to });
  });

  /** Only sends the test email, also for a sender in .env. */
  router.post('/senders/:id/test', allow('mail.edit'), async (request, response) => {
    const sender = await findSender(request);
    response.json({ to: await tryService(request, sender.service ?? '', sender) });
  });

  router.put('/senders/:id', allow('mail.edit'), auth.confirmChanges, async (request, response) => {
    const { name = '', address = '', service, version } = ChangeSender.parse(request.body);
    const now = await findSender(request);
    const { id, inEnv } = now;
    if (inEnv && !settings.canMoveEnvSender()) {
      throw fromEnv();
    }
    if (version !== now.version) {
      throw changedMeanwhile();
    }
    const from = inEnv ? { name: now.name, address: now.address } : checkSender({ name, address });
    if (from.name === now.name && from.address === now.address && service === now.service) {
      return void response.json({});
    }
    const to = await tryService(request, service, from);
    await db.transaction().execute(async (transaction) => {
      if (inEnv) {
        await settings.envService.save(transaction, { id: service }, version);
      } else {
        const changed = await transaction
          .updateTable('mailSenders')
          .set({ ...from, service: inTable(service), version: version + 1 })
          .where('id', '=', id)
          .where('version', '=', version)
          .returning('id')
          .executeTakeFirst();
        if (!changed) {
          throw changedMeanwhile();
        }
      }
      await record(transaction, {
        ...{ kind: 'mail.sender.changed', ...about(request), subject: { name: labelOf(from) } },
      });
    });
    response.json({ to });
  });

  router.delete(
    '/senders/:id',
    allow('mail.edit'),
    auth.confirmChanges,
    async (request, response) => {
      const now = await findSender(request);
      if (now.inEnv) {
        throw fromEnv();
      }
      const { marketing, service } = await settings.readDefaults(await settings.senders());
      if ([marketing, service].includes(now.id)) {
        throw fail(409, 'This sender is a default.', 'sender-default');
      }
      await db.transaction().execute(async (transaction) => {
        await transaction.deleteFrom('mailSenders').where('id', '=', now.id).execute();
        await record(transaction, {
          ...{ kind: 'mail.sender.deleted', ...about(request), subject: { name: labelOf(now) } },
        });
      });
      response.json({});
    },
  );

  /** Who sends the emails that do not choose a sender themselves. */
  router.put('/defaults', allow('mail.edit'), auth.confirmChanges, async (request, response) => {
    const { version, ...wanted } = ChangeDefaults.parse(request.body);
    const all = await settings.senders();
    const now = await settings.readDefaults(all);
    const find = (id?: string) => all.find((sender) => sender.id === id);
    if (!find(wanted.marketing) || !find(wanted.service)) {
      throw noSender();
    }
    const keys = (['marketing', 'service'] as const).filter((key) => wanted[key] !== now[key]);
    if (!keys.length) {
      return void response.json({});
    }
    await db.transaction().execute(async (transaction) => {
      await settings.defaults.save(transaction, wanted, version);
      for (const key of keys) {
        await record(transaction, {
          ...{ kind: 'mail.sender.default', ...about(request) },
          subject: { name: labelOf(sure(find(wanted[key]))) },
          details: { for: key },
        });
      }
    });
    response.json({});
  });

  async function findAccount(request: Request) {
    const found = await settings.account(String(request.params.id));
    if (!found) {
      throw fail(404, 'This mail service is not there.', 'no-service');
    }
    if (found.inEnv) {
      throw fromEnv();
    }
    return found;
  }

  async function findSender(request: Request) {
    const found = (await settings.senders()).find(({ id }) => id === request.params.id);
    if (!found) {
      throw noSender();
    }
    return found;
  }

  async function tryService(request: Request, id: string, from: Sender) {
    const found = await settings.account(id);
    if (!found?.service || !found.values) {
      throw fail(409, 'This mail service cannot send.', 'service-broken');
    }
    return tryOut(request, found.service, found.values, from);
  }

  return router;
}

/** For the activity log. */
const labelOf = ({ name, address }: Sender) => (name ? `${name} (${address})` : address);
const inTable = (service: string) => (service === inEnvId ? null : service);
const nameOf = ({ name, service, kind }: Account) => name || service?.title || kind;

const badSender = () => fail(400, 'This is not an email address.', 'bad-sender');
const noSender = () => fail(404, 'This sender is not there.', 'no-sender');

function checkSender(typed: Sender) {
  const from = readSender(typed);
  if (!from) {
    throw badSender();
  }
  return from;
}
