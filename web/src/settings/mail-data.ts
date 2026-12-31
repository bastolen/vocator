import type { OpensWay } from '../../../server/src/email-following.ts';

export type Titles = Record<string, string>;
export type Security = 'tls' | 'starttls';

/** What the server tells about a saved mail server. */
export interface Server {
  host: string;
  port: number;
  security: Security;
  user: string;
  hasPassword: boolean;
  /** Whether it is on the same computer as Vocator. */
  local: boolean;
}

/** A way to send email. Its texts come from the server, because a plugin can add one. */
export interface Kind {
  id: string;
  title: string;
  titles?: Titles;
  description: string;
  descriptions?: Titles;
  /** What to fill in. Only SMTP has none, because it has its own form here. */
  fields?: {
    key: string;
    title: string;
    titles?: Titles;
    hint?: string;
    hints?: Titles;
    secret?: boolean;
  }[];
}

/** A mail service that is set up. There can be several of one kind. */
export interface Service {
  id: string;
  kind: string;
  /** Empty is the name of the kind. */
  name: string;
  version: number;
  inEnv: boolean;
  /** Its password cannot be read any more. */
  broken: boolean;
  /** It belongs to a plugin that is not there now. */
  gone: boolean;
  /** What is set now, without anything secret. */
  saved?: Titles | Server;
  /** What it is called in .env. */
  env: string[];
  /** How it tells later what happened to an email, when it can. */
  reports?: {
    steps?: string[];
    stepsIn?: Record<string, string[]>;
    canTurnOn: boolean;
    /** Only for who may change these settings. */
    address: string | null;
    turnedOnAt: string | null;
    heardAt: string | null;
    /** Many emails went out, and it told nothing about them. */
    isSilent: boolean;
  };
  /** Where its emails come back, when it does not tell it itself. */
  mailbox?: Mailbox;
}

export interface Mailbox {
  version: number;
  /** Its password cannot be read any more. */
  broken: boolean;
  inEnv: boolean;
  /** What it is called in .env. */
  env: string[];
  saved?: Server & { address: string };
  /** When the command last tried to read it. */
  checkedAt: string | null;
  /** Why that did not work. */
  problem: string | null;
  /** When the last email came back. */
  heardAt: string | null;
}

export interface Sender {
  id: string;
  name: string;
  address: string;
  /** The id of its mail service. */
  service?: string;
  version: number;
  inEnv: boolean;
  /** How many emails choose this one. */
  emails: number;
  /** What the last domain check found. */
  domain: 'good' | 'wrong' | null;
}

export interface MailData {
  kinds: Kind[];
  services: Service[];
  senders: Sender[];
  /** Whether the sender in .env can have another mail service. */
  canMoveEnvSender: boolean;
  /** The ids of who sends when an email does not say it. */
  defaults: { marketing?: string; service?: string; version: number };
  /** Where the test email goes. */
  to: string;
  pace: { perSecond: number; version: number; inEnv: boolean };
  /** The most marketing emails that someone gets in a number of days. 0 emails is no limit. */
  limit: { emails: number; days: number; version: number; inEnv: boolean };
  following: {
    opens: OpensWay;
    clicks: 'on' | 'off';
    versions: { opens: number; clicks: number };
    inEnv: { opens: boolean; clicks: boolean };
  };
}

/** The name that someone gave it, or else the one of its kind. */
export function nameOf(service: Service, kinds: Kind[], language: string) {
  const kind = kinds.find(({ id }) => id === service.kind);
  return service.name || (kind?.titles?.[language] ?? kind?.title ?? service.kind);
}

/** Keeps an address in one piece in a sentence, also from right to left. As `<bdi>` does. */
export const isolate = (address: string) => `\u2066${address}\u2069`;
