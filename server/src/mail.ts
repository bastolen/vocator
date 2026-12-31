import type { Generated, Kysely, Selectable } from 'kysely';
import { z } from 'zod';

import type { Email } from '@vocator/emails';
import type {
  Bounce,
  Database,
  MailProvider,
  MailReports,
  MailSetting,
  ProviderProblem,
  Unchecked,
} from '@vocator/plugin-kit/server';

import { openMailboxSettings } from './bounce-mailbox.ts';
import { providerService } from './mail-providers.ts';
import { mailjet } from './mailjet.ts';
import { ses } from './ses.ts';
import {
  namesOf,
  type Setting,
  type Settings,
  type SettingsGroup,
  type Values,
} from './settings.ts';
import { smtp } from './smtp.ts';
import { sure } from './sure.ts';
import { isTestAddress } from './test-addresses.ts';
import type { TestMode } from './test-mode.ts';
import type { EmailKind } from './unsubscribing.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    mailServices: { id: string; kind: string; name: Generated<string>; createdAt: Generated<Date> };
    mailSenders: {
      id: Generated<string>;
      name: string;
      address: string;
      /** Empty is the one in .env. */
      service: string | null;
      version: Generated<number>;
      createdAt: Generated<Date>;
    };
  }
}

type Message = Email & {
  id?: string;
  to: string;
  replyTo?: string;
  /** Where it comes back to when it cannot arrive. */
  returnTo?: string;
  headers?: Record<string, string>;
  /** For an email to a contact, the settings at the mail service say whether it counts opens. */
  mayTrackOpens?: true;
  openCode?: string;
};
export type SendMail = (mail: Message) => Promise<unknown>;

/** Sends Vocator's own emails, such as invitations. */
export interface Mail {
  /** Whether there is something to send with. Screens then offer it. */
  canSend(): Promise<boolean>;
  /** Who emails can come from, and the ids of the defaults. */
  senders(): Promise<{
    all: (MailSender & { id: string })[];
    marketing?: string;
    service?: string;
  }>;
  /** Test mode holds an email back without an error. */
  send(mail: Message & Choice & Always): Promise<{ isHeld: boolean }>;
  /** Whether test mode lets an email go to this address. */
  mayReach(address: string): Promise<boolean>;
  /** Sends an email that can be tried again. Gives what went wrong, or how the service calls it. */
  attempt(mail: Message & Choice): Promise<Failure | { serviceId?: string }>;
}

interface Always {
  /** Also goes out in test mode. Only for what someone needs to get into Vocator, or to keep it safe. */
  always?: true;
}

/** Why an email did not go out, and what to do now. */
export interface Failure {
  problem: MailProblem | 'no-service' | 'test-mode';
  /** Whether it can work later without someone changing anything. */
  forNow: boolean;
  /** The service got it and did not answer. Sending it again can mean that someone gets it twice. */
  maybeSent: boolean;
  /** When the service says right away that the address is wrong. */
  bounce?: Bounce;
  /** How the service calls it, when it may have been sent. */
  serviceId?: string;
}

export interface Sender {
  name: string;
  address: string;
}

/** A sender, and the service that its emails go through. */
export interface MailSender extends Sender {
  service: { title: string; titles?: Record<string, string> };
}

/** What was wrong when an email could not be sent. The screens have a text for each. */
export type MailProblem = ProviderProblem | 'unreachable' | 'timeout' | 'tls' | 'login' | 'address';

/** A way to send emails, such as an SMTP server. */
export interface MailService<S extends Record<string, Setting> = Unchecked> {
  /** For example `smtp`. That of a plugin starts with `plugin.`, so it is never one of Vocator. */
  id: string;
  title: string;
  titles?: Record<string, string>;
  description: string;
  descriptions?: Record<string, string>;
  settings: S;
  /** What the screen asks for. SMTP has its own form. */
  fields?: (Omit<MailSetting, 'env' | 'pattern'> & { key: string })[];
  /** What the screen shows of it, without anything secret. */
  describe(values: Values<S>): object;
  /**
   * Makes the settings of what someone typed. An empty password or key means the saved one, but only
   * when everything that it belongs to is the same.
   */
  complete(typed: unknown, saved?: Values<S>): { [Key in keyof S]: string };
  send(values: Values<S>, mail: Message & { from: Sender }): Promise<unknown>;
  /** Whether the same email can work later, without a change of the settings. */
  isForNow(error: unknown): boolean;
  problemOf(error: unknown): MailProblem;
  /** How it tells later what happened to an email. */
  reports?: MailReports;
  /** Whether its emails come back in a mailbox, because it does not tell anything itself. */
  hasMailbox?: boolean;
  /** How it finds out whether the domain of a sender is right. */
  checkDomain?: MailProvider['checkDomain'];
}

const services: MailService[] = [
  smtp,
  providerService('ses', ses),
  providerService('mailjet', mailjet),
];

const address = '[^\\s<>"(),;:\\\\@]+@[^\\s<>"(),;:\\\\@]+';
const Sender = z
  .string()
  .max(500, 'is too long.')
  .transform((text, context): Sender => {
    const [, name, inBrackets, alone] =
      text.match(new RegExp(`^(?:([^<>\\p{Cc}]*?)\\s*<(${address})>|(${address}))$`, 'u')) ?? [];
    if (inBrackets || alone) {
      const quoted = name?.match(/^"(.*)"$/)?.[1];
      const plain = quoted === undefined ? (name ?? '') : quoted.replace(/\\(.)/g, '$1');
      return { name: plain, address: sure(inBrackets ?? alone) };
    }
    context.addIssue({
      code: 'custom',
      message: 'has to be an email address, or a name with one: Vocator <vocator@example.com>',
    });
    return z.NEVER;
  });

const envSender = {
  name: 'mail.env-sender',
  settings: { from: { env: 'MAIL_FROM', rule: Sender } },
} satisfies SettingsGroup;

/** The mail service of the sender in .env, when there is no service in .env. */
const envSenderService = {
  name: 'mail.env-sender-service',
  settings: { id: { rule: z.string() } },
} satisfies SettingsGroup;

/** The id of who sends an email that does not choose a sender itself. */
const defaultSenders = {
  name: 'mail.default-senders',
  settings: { marketing: { rule: z.string() }, service: { rule: z.string() } },
} satisfies SettingsGroup;

/** What is in .env has this id, both the service and the sender. */
export const inEnvId = 'env';

/** Writes a sender as in .env. */
export const writeSender = ({ name, address }: Sender) =>
  name ? `"${name.replace(/["\\]/g, '\\$&')}" <${address}>` : address;

/** Checks what someone typed in the same way as .env. */
export const readSender = (sender: Sender) => Sender.safeParse(writeSender(sender)).data;

/** A mail service that is set up, with its own keys. There can be several of one kind. */
export interface Account {
  id: string;
  /** Such as `mailjet`. */
  kind: string;
  /** Empty is the name of the kind. */
  name: string;
  inEnv: boolean;
  /** Goes up with every change. */
  version: number;
  /** Nothing when it belongs to a plugin that is not there now. */
  service?: MailService;
  values?: Values<Unchecked>;
  /** Its secret is not in SECRET any more. */
  broken: boolean;
}

/** Someone that emails come from. */
export interface SavedSender extends Sender {
  id: string;
  /** The id of its mail service. */
  service?: string;
  version: number;
  inEnv: boolean;
}

export type MailSettings = ReturnType<typeof openMailSettings>;

/** Everything about sending email that can be set. Throws when .env is not right. */
export function openMailSettings(open: Settings, db: Kysely<Database>) {
  const { env: fromEnv } = open(envSender);
  const envService = open(envSenderService);
  const defaults = open(defaultSenders);
  const openKind = (service: MailService) => ({
    service,
    env: open({ name: 'mail.env', settings: service.settings }).env,
  });
  const kinds: ReturnType<typeof openKind>[] = [];
  const inEnv = () => kinds.find(({ env }) => env);

  /** Only adds: a plugin cannot take the place of another service, or read its settings. */
  function add(service: MailService) {
    const taken = ['MAIL_FROM', ...kinds.flatMap(({ service }) => namesOf(service.settings))];
    const twin = namesOf(service.settings).find((name) => taken.includes(name));
    if (twin) {
      throw new Error(`${twin} is already the name of another setting.`);
    }
    const kind = openKind(service);
    const other = inEnv();
    if (kind.env && other) {
      const both = [other.service, service].map(({ settings }) => namesOf(settings)[0]);
      throw new Error(`Set ${both.join(' or ')}, not both. You can add the other one in Vocator.`);
    }
    if (kind.env && !fromEnv) {
      throw new Error('Set MAIL_FROM to the address that Vocator sends its emails from.');
    }
    kinds.push(kind);
  }
  services.forEach(add);
  const mailbox = openMailboxSettings(open, inEnv()?.service.hasMailbox);

  const kindOf = (id: string) => kinds.find(({ service }) => service.id === id)?.service;

  /** Where the settings of one that is not in .env are. */
  const storeOf = (id: string, service: MailService) =>
    open({
      name: `mail.${id}`,
      settings: Object.fromEntries(
        Object.entries(service.settings as Record<string, Setting>).map(([key, setting]) => [
          key,
          { ...setting, env: undefined },
        ]),
      ),
    });

  async function readAccount({ id, kind, name }: Selectable<Database['mailServices']>) {
    const service = kindOf(kind);
    const saved = service && (await storeOf(id, service).saved());
    return {
      ...{ id, kind, name, service, inEnv: false },
      ...{ version: saved?.version ?? 0, values: saved?.values, broken: Boolean(saved?.broken) },
    } satisfies Account;
  }

  function envAccount(): Account | undefined {
    const kind = inEnv();
    if (!kind) {
      return;
    }
    const { service, env: values } = kind;
    return {
      ...{ id: inEnvId, kind: service.id, name: '', service, values },
      ...{ inEnv: true, version: 0, broken: false },
    };
  }

  const rows = () => db.selectFrom('mailServices').selectAll().orderBy('createdAt').orderBy('id');

  /** The one in .env goes first. */
  async function accounts(): Promise<Account[]> {
    const saved = await Promise.all((await rows().execute()).map(readAccount));
    return [envAccount() ?? [], saved].flat();
  }

  async function account(id: string): Promise<Account | undefined> {
    if (id === inEnvId) {
      return envAccount();
    }
    const row = await rows().where('id', '=', id).executeTakeFirst();
    return row && readAccount(row);
  }

  /** The one in .env goes first, so that one counts until someone chooses another default. */
  async function senders(): Promise<SavedSender[]> {
    const saved = await db
      .selectFrom('mailSenders')
      .select(['id', 'name', 'address', 'service', 'version'])
      .orderBy('createdAt')
      .orderBy('id')
      .execute();
    const all = saved.map(({ service, ...sender }) => ({
      ...{ ...sender, inEnv: false },
      service: service ?? inEnvId,
    }));
    if (!fromEnv) {
      return all;
    }
    const { version, values } = await envService.saved();
    const known = inEnv()
      ? [{ id: inEnvId }]
      : await db.selectFrom('mailServices').select('id').orderBy('createdAt').execute();
    const service = known.find(({ id }) => id === values?.id) ?? known[0];
    return [{ ...fromEnv.from, id: inEnvId, service: service?.id, version, inEnv: true }, ...all];
  }

  /** Who sends each kind of email, when the email itself does not say it. */
  async function readDefaults(all: SavedSender[]) {
    const { version, values } = await defaults.saved();
    const find = (id?: string) => (all.find((sender) => sender.id === id) ?? all[0])?.id;
    return { version, marketing: find(values?.marketing), service: find(values?.service) };
  }

  return {
    kinds,
    kindOf,
    add,
    storeOf,
    mailbox,
    accounts,
    account,
    senders,
    defaults,
    readDefaults,
    envService,
    /** Whether MAIL_FROM can go with any mail service, because there is none in .env. */
    canMoveEnvSender: () => !inEnv(),

    /** Who an email comes from, and the service that sends it. An unknown sender is the default. */
    async find({ sender: id, kind = 'service' }: Choice = {}) {
      const all = await senders();
      const usual = async () => {
        const wanted = (await readDefaults(all))[kind];
        return all.find((sender) => sender.id === wanted);
      };
      const sender = all.find((sender) => sender.id === id) ?? (await usual());
      const found = sender?.service && (await account(sender.service));
      if (!found || !found.service || !found.values) {
        return;
      }
      const { service, values } = found;
      const { name, address } = sender;
      const { values: returns } = service.hasMailbox ? await mailbox(found.id).read() : {};
      return {
        ...{ account: found.id, service, values, from: { name, address } },
        returnTo: returns?.address,
      };
    },
  };
}

/** What an email says about who it comes from. */
export interface Choice {
  /** The id of a sender. */
  sender?: string;
  /** Which default counts. Everything of Vocator itself is a service email. */
  kind?: EmailKind;
}

/**
 * Looks at the settings for every email, so a change counts at once. `otherwise` sends them when
 * nothing is set. All email leaves Vocator here, so this is also where test mode holds it back.
 */
export function createMail(
  settings: MailSettings,
  testMode: Pick<TestMode, 'list'>,
  otherwise?: SendMail,
  /** Who the emails of `otherwise` come from. */
  otherSender?: MailSender,
): Mail {
  async function mayReach(address: string) {
    const list = await testMode.list();
    return !list || isTestAddress(address, list);
  }
  return {
    mayReach,
    canSend: async () => Boolean(otherwise ?? (await settings.find())),
    async senders() {
      const all = await settings.senders();
      const { marketing, service } = await settings.readDefaults(all);
      const accounts = await settings.accounts();
      const known = all.flatMap(({ id, name, address, service: accountId }) => {
        const account = accounts.find(({ id }) => id === accountId);
        if (!account?.values || !account.service) {
          return [];
        }
        const { title, titles } = account.service;
        const about = account.name ? { title: account.name } : { title, titles };
        return [{ id, name, address, service: about }];
      });
      if (!known.length && otherSender) {
        return { all: [{ ...otherSender, id: '' }], marketing: '', service: '' };
      }
      return { all: known, marketing, service };
    },
    async send({ sender, kind, always, ...mail }) {
      if (!always && !(await mayReach(mail.to))) {
        return { isHeld: true };
      }
      const found = await settings.find({ sender, kind });
      if (found) {
        const { service, values, from, returnTo } = found;
        await service.send(values, { from, returnTo, ...mail });
      } else if (otherwise) {
        await otherwise(mail);
      } else {
        throw new Error('Vocator has no mail server to send this with.');
      }
      return { isHeld: false };
    },
    /**
     * Tries to send an email once. It does not throw, but says what went wrong and if a later try
     * can work.
     */
    async attempt({ sender, kind, ...mail }) {
      if (!(await mayReach(mail.to))) {
        return { problem: 'test-mode', forNow: false, maybeSent: false };
      }
      const found = await settings.find({ sender, kind });
      if (!found && !otherwise) {
        return { problem: 'no-service', forNow: true, maybeSent: false };
      }
      /** What it gave back, or the error, can say how the service calls the email. */
      const nameIn = (answer: unknown) => {
        const { id } = (answer ?? {}) as { id?: unknown };
        const tellsLater = found?.service.reports || found?.service.hasMailbox;
        return tellsLater && typeof id === 'string' && id
          ? { serviceId: `${found.account}:${id}` }
          : {};
      };
      try {
        if (!found) {
          return nameIn(await sure(otherwise)(mail));
        }
        const { service, values, from, returnTo } = found;
        return nameIn(await service.send(values, { from, returnTo, ...mail }));
      } catch (error) {
        const { maybeSent = false, bounce, ...rest } = (error ?? {}) as Partial<Failure>;
        // A wrong address says something about one person, and nothing about the service.
        const problem = bounce
          ? 'recipient'
          : (found?.service.problemOf(error) ?? rest.problem ?? 'refused');
        const forNow = found?.service.isForNow(error) ?? rest.forNow ?? false;
        // Only the kind, because the answer of a server can have an email address in it.
        console.warn(`An email could not be sent: ${problem}.`);
        return {
          ...{ problem, forNow, maybeSent },
          ...(bounce && { bounce }),
          ...(maybeSent && nameIn(error)),
        };
      }
    },
  };
}
