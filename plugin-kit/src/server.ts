import type { RequestHandler, Router } from 'express';
import type { ColumnType, Expression, Generated, Kysely, SqlBool } from 'kysely';

import type { BlockLook } from './email.ts';
import type { Unchecked } from './unchecked.ts';

export type { Unchecked };

/** The database tables. Vocator and plugins add theirs with `declare module`. */
export interface Database {
  users: {
    id: Generated<string>;
    name: string;
    email: string;
    roleId: string;
    active: Generated<boolean>;
    invitedBy: string | null;
    invitedAt: Date | null;
    lastSeenAt: Date | null;
    /** Whether a password alone is not enough to sign in. */
    twoFactorEnabled: Generated<boolean>;
    /** Light, dark or like the device. Empty until they choose. */
    mode: string | null;
    /** Whether they want to see Dot in the setup and in empty lists. */
    showDot: Generated<boolean>;
    createdAt: Generated<Date>;
  };
  roles: {
    id: Generated<string>;
    name: string;
    description: Generated<string>;
    admin: Generated<boolean>;
    permissions: Permissions;
  };
  /** Read them with `reach('contacts.view', 'contacts.ownerId')`, because a role can be limited. */
  contacts: {
    id: Generated<string>;
    /** In small letters. Contacts can only share one if each has an external ID. */
    email: string | null;
    /** The number or code that someone has in another system. */
    externalId: string | null;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    /** The colleague who looks after this person. */
    ownerId: string | null;
    createdBy: string | null;
    /** The import that added it. Empty when it came in another way. */
    importId: ColumnType<string | null, string | undefined, never>;
    createdAt: Generated<Date>;
    changedAt: Generated<Date>;
    /** When they last did something themselves. Change it only with `contactWasActive`. */
    activeAt: ColumnType<Date | null, Date | null | undefined, Date>;
    /** False for an anonymous contact, without an email address and an external ID. */
    known: ColumnType<boolean, never, never>;
    /** Since when they get no marketing. Empty for who gets it. */
    unsubscribedAt: Date | null;
    unsubscribedReason: string | null;
    /** Vocator did it by itself, because the address does not work or they marked an email as spam. */
    unsubscribedCause: 'bounce' | 'spam' | null;
    /** The address that does not work, since when, and why. It gets no email at all. */
    bouncedAddress: string | null;
    bouncedAt: Date | null;
    bouncedReason: BounceReason | null;
    /** Since when they get no email at all. */
    blockedAt: Date | null;
    blockedReason: string | null;
    /** Since when they have no scores, because they do not want that. */
    leftOutOfScoresAt: Date | null;
    /** Vocator added it with the email address of another one, because it was not clear who was meant. */
    sharesEmail: Generated<boolean>;
    /** The external ID that it may have together with another contact, because an import said so. */
    sharedExternalId: string | null;
    sortName: ColumnType<string | null, never, never>;
    search: ColumnType<string, never, never>;
    /** The values of custom fields, by the name of the field, also of sensitive ones. */
    fields: ColumnType<Record<string, unknown>, string | undefined, string>;
    /** What the search box finds in `fields`. */
    fieldsSearch: ColumnType<string, never, never>;
  };
  tags: { id: Generated<string>; name: string };
  contactTags: { contactId: string; tagId: string };
}

/** Makes SQL for the value of one contact. Empty is `null`. */
export type ContactRuleValue = (contactId: Expression<string>) => Expression<unknown>;

/** Something that contacts do or that happens to them, so a rule can count how often. */
export interface ContactEventRule {
  /**
   * Makes a query with a line for each time: the `contact_id`, and `at` for when it happened, as a
   * `timestamptz`. It gets the values that someone chose for each detail. Nothing is everything.
   */
  find: (chosen: Partial<Record<string, string[]>>) => Expression<unknown>;
  /** What people can choose now, by the key of each detail in the package.json. */
  options?: (db: Kysely<Database>) => Promise<Record<string, { value: string; label: string }[]>>;
}

/** Whose items a permission covers: your own, those of everyone with your role, or all. */
export type Reach = 'own' | 'role' | 'all';

/** What a role allows, for example `{ "contacts.view": "all", "contacts.edit": "own" }`. */
export type Permissions = Record<string, Reach>;

/** Who sent a request. Every route of a plugin can read it from `request.user`. */
export interface User {
  id: string;
  name: string;
  email: string;
  roleId: string;
  /** The name of the role. */
  role: string;
  /** Administrators may do everything. */
  admin: boolean;
  permissions: Permissions;
  may(permission: string): boolean;
  /** Selects the rows this permission covers: `.where(user.reach('contacts.view', 'ownerId'))`. */
  reach(permission: string, ownerColumn: string): Expression<SqlBool>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express only reads it from here.
  namespace Express {
    interface Request {
      user: User;
    }
  }
}

/** Changes to the database tables. They run once each, in the order of their names. */
export type Migrations = Record<string, (db: Kysely<Unchecked>) => Promise<void>>;

/** One line in the activity log, which administrators read under Activity in the settings. */
export interface ActivityEntry {
  /** One of the keys under `activity` in the package.json of the plugin. */
  kind: string;
  /** Who did it: `request.user.id`. Leave it out for something that happens by itself. */
  userId?: string;
  /** To whom or what. Give the id too when it is a user, so the filter on a person finds it. */
  subject?: { id?: string; name: string };
  /**
   * What else to know. A value that changed is `[old, new]`: `{ name: ['Spring', 'Summer'] }`.
   * Never put a password, link or code in it.
   */
  details?: Record<string, unknown>;
  /** The address of the visitor: `request.ip`. */
  address?: string;
}

/** What to do with scores. With both, a score is set first. */
export interface ScoreChange {
  /** Points to add by the name of the score, such as `{ donor: 25 }`. Below zero takes them away. */
  add?: Record<string, number>;
  /** What a score becomes. */
  set?: Record<string, number>;
  /** Why, for in the timeline, such as "Donation 7001". */
  reason?: string;
}

/** Something for the timeline of a contact. */
export interface NewContactEvent {
  contactId: string;
  /** One of the keys under `contactEvents` in the package.json of the plugin. */
  kind: string;
  /** The colleague who did it: `request.user.id`. Leave it out for what the contact did. */
  userId?: string;
  /** When it was. Without it, it is now. */
  at?: Date;
  /** For `{what}` in the title, such as the number of an order. */
  what?: string;
  /** A line under the title. */
  detail?: string;
  /**
   * What caused it, in a few words, such as "Campaign Spring". It has a place of its own, next to who
   * did it or the name of the plugin.
   */
  why?: string;
}

/** One thing to fill in for a mail provider, such as an API key. It is text, and never empty. */
export interface MailSetting {
  /** Its name in .env. For a plugin it starts with the id of the plugin: `HELLO_API_KEY`. */
  env: string;
  /** In front of the field, and in other languages: `{ nl: 'API-sleutel' }`. */
  title: string;
  titles?: Record<string, string>;
  /** Under the field, such as where to find it or an example. */
  hint?: string;
  hints?: Record<string, string>;
  /** What it has to look like. */
  pattern?: RegExp;
  /** Encrypts it in the database, and never shows it again. */
  secret?: true;
}

/**
 * Why an email did not arrive, the same for every provider:
 *
 * - `no-mailbox` and `no-domain`: the address does not exist, or nothing after the @ takes email.
 * - `full`: the mailbox is full.
 * - `suppressed`: the provider does not send there any more, because of what happened before.
 * - `content` and `too-large`: the inbox does not want this email.
 * - `refused`: the inbox gave no better reason.
 * - `unknown`: anything else. People then see the answer.
 */
export type BounceReason =
  | ('no-mailbox' | 'no-domain' | 'full' | 'suppressed')
  | ('content' | 'too-large' | 'refused' | 'unknown');

export interface Bounce {
  reason: BounceReason;
  /** Whether nothing will ever arrive at this address. Vocator then stops sending there. */
  permanent: boolean;
  /** What the other server said, as it came in. */
  answer?: string;
}

/** What a mail provider tells about an email after it took it. */
export type MailReport = {
  /** What `send` gave back for this email. */
  id: string;
  /** When it was. Without it, it is now. */
  at?: Date;
} & (
  | { kind: 'arrived' | 'spam' | 'unsubscribed' }
  | ({ kind: 'bounced' } & Bounce)
  | {
      /** Only counts when Vocator did not see it itself, so report every open. */
      kind: 'opened';
      /** The `openCode` of the email. With only totals, an open without it does not count. */
      code?: string;
      /**
       * What the program that opened it calls itself. Vocator leaves out the same programs as in its
       * own numbers, and does not save it. Leave it out when the provider does not tell it.
       */
      userAgent?: string;
    }
);

/** A request that came in at the address for reports. Everyone can send one, so check it. */
export interface ReportRequest {
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export interface MailReports<Key extends string = string> {
  /** What someone has to do at the provider, one step at a time. Leave it out with `turnOn`. */
  steps?: string[];
  stepsIn?: Record<string, string[]>;
  /**
   * Tells the provider itself where the reports go. The page about email then has a button for it. Throw
   * an error with a `problem` when that does not work, and `taken` when another address is there already.
   */
  turnOn?(settings: Record<Key, string>, address: string): Promise<unknown>;
  /**
   * Reads what the provider sent. The address has a secret in it, so it is hard to guess. Check a
   * signature too when there is one, and throw an error when it is not right. With the `problem`
   * `offline` on the error, Vocator asks the provider to send it again later.
   */
  read(settings: Record<Key, string>, request: ReportRequest): Promise<MailReport[]>;
}

/** Something to add at the company that manages the domain. */
export interface DnsRecord {
  type: 'TXT' | 'CNAME' | 'MX';
  /** The whole name, such as `mail._domainkey.example.com`. */
  name: string;
  value: string;
}

/**
 * How one part of a domain is. The page about email has a text for each `why`:
 *
 * - `missing`, `several` and `invalid`: about the record itself.
 * - `too-many`: the SPF record needs more than ten lookups. With `everyone`, it allows all servers.
 * - `empty` and `short`: the key of DKIM is taken back, or too short.
 * - `pending`: the provider did not see the records yet.
 * - `not-there`: the provider does not know the domain. With `only-address`, it knows one address of it.
 * - `off`: the provider does not sign emails from this domain yet.
 * - `at-service`: something is not right, and only the provider says what.
 * - `own-domain`: the provider uses its own domain for this part, which is good.
 * - `no-name`: Vocator has to know the name of the record first.
 * - `none`, `quarantine` and `testing`: DMARC works, and can be stronger.
 * - `offline`, `key`, `access` and `dns`: Vocator could not find out.
 */
export type DomainWhy =
  | ('missing' | 'several' | 'invalid' | 'too-many' | 'everyone' | 'empty' | 'short')
  | ('pending' | 'not-there' | 'only-address' | 'off' | 'at-service' | 'own-domain' | 'no-name')
  | ('none' | 'quarantine' | 'testing')
  | ('offline' | 'key' | 'access' | 'dns');

export interface DomainPart {
  /** With `advice`, it works and can be better. With `unknown`, Vocator could not find out. */
  state: 'good' | 'advice' | 'wrong' | 'unknown';
  why?: DomainWhy;
  /** What to add, or what to put in the place of a record with the same name. */
  records?: DnsRecord[];
  /** The name of the record that is there, and what is in it. */
  name?: string;
  found?: string;
}

export interface DomainTools {
  /** Finds the TXT records with a name. */
  findTxt(name: string): Promise<string[]>;
}

export interface OutgoingMail {
  /** What Vocator calls it. It is only there for an email to a contact. */
  id?: string;
  from: { name: string; address: string };
  to: string;
  /** Where answers go. Without it, they go to the sender. */
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  /** Pictures in the HTML, which points to them with `cid:`. */
  attachments: { filename: string; contentType: string; base64: string; cid: string }[];
  /** More headers, such as `List-Unsubscribe`. Inboxes need them to show a button to unsubscribe. */
  headers?: Record<string, string>;
  /**
   * Whether the provider may count opens, as its own settings say. It is only there for an email to a
   * contact. Without it, turn that off for this email. Counting clicks is always off.
   */
  mayTrackOpens?: true;
  /**
   * With only totals, this comes back in the report of an open. Never keep it together with who gets the
   * email, also not in a log.
   */
  openCode?: string;
}

/**
 * Why a provider did not take an email. The page about email has a text for each:
 *
 * - `offline`: Vocator could not reach it, or it did not answer.
 * - `key`: it does not know the key, or the secret is not right.
 * - `access`: the key is right, but may not send this email.
 * - `sender` and `recipient`: it does not send from or to this address yet.
 * - `limit`: it takes no more emails for now.
 * - `refused`: anything else.
 */
export type ProviderProblem =
  'offline' | 'key' | 'access' | 'sender' | 'recipient' | 'limit' | 'refused';

/** A service that Vocator can send emails with, to colleagues and to contacts. */
export interface MailProvider<Key extends string = string> {
  /** Its name, and one short line about it, both also in other languages. */
  title: string;
  titles?: Record<string, string>;
  description: string;
  descriptions?: Record<string, string>;
  settings: Record<Key, MailSetting>;
  /**
   * Sends one email, and is done when the provider took it. Throw an error when it did not, with a
   * `problem` if you know why: `Object.assign(new Error('No such key'), { problem: 'key' })`. After
   * `offline` and `limit`, Vocator tries again later. When the provider may have taken the email, such as
   * when no answer came, add `maybeSent: true`. Vocator then never sends it twice.
   * Turn off the tracking of clicks, because these emails have links to sign in with. `mayTrackOpens`
   * says whether to turn off that of opens too.
   *
   * Give back an `id` when the provider has `reports`, so Vocator knows which email they are about. When
   * the address turns out to be wrong right away, add a `bounce` to the error.
   */
  send(settings: Record<Key, string>, mail: OutgoingMail): Promise<{ id?: string } | unknown>;
  /** How Vocator hears later what happened to an email. */
  reports?: MailReports<Key>;
  /**
   * Finds out whether SPF and DKIM are right for the domain of a sender, without sending an email. Throw
   * an error with a `problem` when the provider does not say it. Without this, Vocator looks in the DNS,
   * and asks people for the name of the DKIM record. It always looks up DMARC itself.
   */
  checkDomain?(
    settings: Record<Key, string>,
    sender: { address: string; domain: string },
    tools: DomainTools,
  ): Promise<{ spf: DomainPart; dkim: DomainPart }>;
}

export type { BlockLook };

/** A text, or parts of one with merge tags. `MergeTextField` of the UI kit gives such parts. */
export type EmailText = string | readonly object[];
/** Makes a text safe to put in an email, and fills in the merge tags for everyone. */
export type WriteText = (text: EmailText) => string;

/** An element of MJML. The attributes are plain text, because Vocator makes them safe. */
export interface MjmlNode {
  /** Such as `mj-text`. It has to be one that can be in a column. */
  tagName: string;
  attributes?: Record<string, string | number | undefined>;
  children?: MjmlNode[];
  /** HTML. Put everything that someone wrote in it with `text` and `link`. */
  content?: string;
}

/** What a block gets to draw itself. */
export interface DrawTools {
  /** For in the HTML of `content`. */
  text: WriteText;
  /** An address for in an `href`, or nothing when it is not a good one. */
  link(address: string): string | undefined;
  /** What someone chose for the block, the email and the theme. */
  look: BlockLook;
}

/** What a block of a plugin does on the server. How it looks in the editor is in `screen.tsx`. */
export interface EmailBlock<Settings = unknown> {
  /** Checks what is stored, such as a Zod schema. It also has to take what is not finished yet. */
  settings: { parse(value: unknown): Settings };
  /** What someone still has to do before the email can be published. */
  findProblems?(settings: Settings): { text: string; texts?: Record<string, string> }[];
  /**
   * The block in the email. Vocator adds the space around it, the background and the text style,
   * unless an element has those attributes already.
   */
  draw(settings: Settings, tools: DrawTools): MjmlNode | MjmlNode[];
  /** The block in the version of the email that is only text. */
  plain(settings: Settings, tools: Pick<DrawTools, 'text' | 'link'>): string;
  /** MJML components of your own, for in `draw`. Start their names with `mj-` and your id. */
  components?: unknown[];
}

/** What a block of a plugin gets to draw itself on a landing page. */
export type PageTools = DrawTools;

/**
 * What a block of a plugin does on the server for landing pages. The same block can also be for
 * emails, with `addEmailBlock`. How it looks in the editor is in `screen.tsx`.
 */
export interface PageBlock<Settings = unknown> {
  /** Checks what is stored, such as a Zod schema. It also has to take what is not finished yet. */
  settings: { parse(value: unknown): Settings };
  /** What someone still has to do before the page can be published. */
  findProblems?(settings: Settings): { text: string; texts?: Record<string, string> }[];
  /**
   * The HTML of the block. Vocator puts it in an element with the space, the background and the
   * text style that someone chose. Show what matters without JavaScript, and let `src/page.ts` add
   * the rest. Browsers refuse a `<script>` and a `style` attribute in it.
   */
  draw(settings: Settings, tools: PageTools): string;
  /**
   * Styles for these blocks. They are on a page once. Start the names of your classes with your id.
   */
  css?: string;
}

/** What a question of a plugin does on the server. How it looks in the builder is in `screen.tsx`. */
export interface FormQuestion<Settings = unknown> {
  /** Checks what is stored, such as a Zod schema. It also has to take what is not finished yet. */
  settings: { parse(value: unknown): Settings };
  /** What someone still has to do before the form can be published. */
  findProblems?(settings: Settings): { text: string; texts?: Record<string, string> }[];
  /**
   * The part below the title, as HTML for visitors. It has to work without JavaScript, because scripts
   * do not run in it. Put everything that someone wrote in it with `text`.
   */
  draw(settings: Settings, tools: FormTools): string;
  /**
   * Makes the answer of what the fields with your `name` sent, or `null` when it is empty. Throw an error
   * when it is not right. Without this, it is the first one, read as the `base` of the question.
   */
  read?(sent: string[], settings: Settings): string | number | boolean | string[] | null;
}

/** What a question gets to draw itself in a form. */
export interface FormTools {
  /** The `name` of every field in it. */
  name: string;
  /** The `id` for the field, or the start of it when there are more. */
  id: string;
  /** Attributes for every field, such as `aria-describedby` and `required`. They are safe already. */
  attributes: string;
  /** What someone sent before, when another answer was not right. It is empty at the start. */
  sent: string[];
  /** Makes a text safe for in HTML, also in an attribute with double quotes. */
  text(text: string): string;
}

/** Something that a campaign needs. Vocator warns before someone deletes it. */
export interface CampaignUse {
  type: 'email' | 'form' | 'field' | 'segment' | 'campaign' | 'score' | 'level';
  /**
   * The id of an email, a form, a segment, another campaign or a level of a score. For a field, the
   * name in a merge tag, such as `contact:birthdate`, and for a score its API name, such as `donor`.
   */
  id: string;
}

/** What someone still has to do in a step, and the same in other languages. */
export interface CampaignStepProblem {
  text: string;
  texts?: Record<string, string>;
}

/** What a step of a campaign gets to look at its settings. */
export interface CampaignStepTools {
  db: Kysely<Database>;
  /**
   * What the step can use: what came with the start, such as `entry:course` for an answer in a form,
   * and the fields of the contact, such as `contact:city`. The type is one of a contact field.
   */
  fields: { id: string; title: string; type?: string }[];
}

/**
 * What a step of a plugin in campaigns does on the server. How it looks on the canvas is in
 * `screen.tsx`. The steps of Vocator itself are made with this too.
 */
export interface CampaignStep<Settings = unknown> {
  /** Checks what is stored, such as a Zod schema. It also has to take what is not finished yet. */
  settings: { parse(value: unknown): Settings };
  /** What someone still has to do in this step. */
  findProblems?(
    settings: Settings,
    tools: CampaignStepTools,
  ): CampaignStepProblem[] | Promise<CampaignStepProblem[]>;
  /** The emails, forms, fields and segments that it needs. */
  uses?(settings: Settings): CampaignUse[];
  /**
   * For a step that splits: the ids of the paths after it, in the same order as in `screen.tsx`. They
   * have letters, numbers, `-` and `_`, and at most 40 of them.
   */
  paths?(settings: Settings): string[];
  /**
   * Does the step for one contact. The command `campaign:run` calls it when it is their turn. After an
   * error it tries again, for a day at most. When the server stops halfway, it can also happen a second
   * time, so give another system the `key`, which is the same then. A step that splits says which path
   * it is.
   */
  run?(settings: Settings, run: CampaignRun): Promise<{ path?: string } | void>;
  /**
   * Says what the step would do, for someone who tests the campaign with this contact. Change nothing
   * here, and tell other systems nothing. Without this, a test goes past the step, and whoever tests
   * chooses the path of a step that splits.
   */
  test?(settings: Settings, run: CampaignRun): Promise<CampaignStepTest>;
}

/** What a step would do in a test. Everyone who works on campaigns can read it. */
export interface CampaignStepTest {
  /** Such as "Gives a discount of 10%". */
  text?: string;
  /** The same in other languages, such as `{ nl: 'Geeft 10% korting' }`. */
  texts?: Record<string, string>;
  /** For a step that splits. Without it, whoever tests chooses one. */
  path?: string;
}

/** Something that happened to a contact in a plugin, which starts campaigns. */
export interface CampaignStart {
  contactId: string;
  /**
   * What it is about, such as the number of the order. The same `once` never starts a campaign twice,
   * so you can call it again after an error.
   */
  once: string;
  /**
   * What the steps can use, by the names of the `fields` in the package.json. A date is like
   * `2027-03-31`, and a moment is a `Date`. Everyone who works on campaigns can use them, so leave out
   * what is sensitive.
   */
  values?: Record<string, string | number | boolean | Date | null | undefined>;
}

/** A contact who is at a step of a campaign. */
export interface CampaignRun {
  db: Kysely<Database>;
  /** Different for every step of every run. */
  key: string;
  campaign: { id: string; name: string };
  contactId: string;
  /** What came with the start, such as `entry:course`. It stays as it was then. */
  values: Record<string, string | number | boolean | string[]>;
}

/** An entry that a spam check looks at. */
export interface FormVisit {
  form: { id: string; name: string };
  /** By the name of the question. Answers for sensitive contact fields are not in it. */
  answers: Record<string, string | number | boolean | string[]>;
  address?: string;
  /** The page with the form, when the browser says so. */
  page?: string;
  /** How long someone took to fill it in. Nobody knows that of a form in HTML that someone wrote. */
  seconds?: number;
}

/**
 * Whether an entry looks like spam. Vocator only asks when its own checks found nothing, and does not
 * wait longer than five seconds. Without an answer, it is not spam.
 */
export type SpamCheck = (visit: FormVisit) => boolean | Promise<boolean>;

/**
 * A few blocks that are ready to insert in an email. The blocks are written as in a theme.
 */
export interface EmailPattern {
  /** The version of how the blocks are written. */
  format: number;
  name: string;
  names?: Record<string, string>;
  /** Such as "Headers". Patterns with the same category are together. */
  category?: string;
  categories?: Record<string, string>;
  /** For a block of the plugin: `{ type: 'plugin', block: 'greeting', settings: { … } }`. */
  blocks: object[];
}

/** A field that a plugin adds to contacts. People can change it, except its name and type. */
export interface NewContactField {
  /** Starts with the id of the plugin: `webshop_last_order`. Only a-z, 0-9 and underscores. */
  name: string;
  title: string;
  type:
    | 'text'
    | 'long-text'
    | 'number'
    | 'date'
    | 'date-time'
    | 'yes-no'
    | 'choice'
    | 'choices'
    | 'email'
    | 'phone'
    | 'url';
  /** A type of your own, by its key under `fieldTypes`. Then `type` is the base of it. */
  fieldType?: string;
  /** Shows below the field when someone fills it in. */
  description?: string;
  /** The title of a group, which is a tab on the contact page. Vocator adds one that is not there. */
  group?: string;
  /** For one choice and several choices. People read the label. */
  options?: { label: string; value: string }[];
  /** Helps to find duplicates, for example for the number of a customer in another system. */
  isUnique?: boolean;
  searchable?: boolean;
}

/**
 * Gets a value that fits the base of the type, and gives what to save. Throw an error when it is not
 * right. It cannot wait for something else.
 */
export type FieldCheck = (value: Unchecked) => string | number | boolean | string[];

/** What another system knows about someone. What you leave out stays as it is. */
export interface NewContactDetails {
  email?: string | null;
  /** The number or code that they have in the other system. Then an email address is not needed. */
  externalId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  /** By the name of the field. `null` empties a field, and 0 does not. */
  fields?: Record<string, string | number | boolean | string[] | null>;
  addTags?: string[];
  removeTags?: string[];
}

export interface SavedContact {
  /** `refused` when a value does not fit, or when it needs a person to decide. Nothing changed then. */
  status: 'added' | 'updated' | 'refused';
  /** Empty when it was refused before there was a contact. */
  id?: string;
  /** The ids of contacts that may be the same person. People see them under Possible duplicates. */
  possibleDuplicates: string[];
  /** Why it was refused, such as `field-value` or `contact-email-taken`. */
  problem?: string;
  /** The field that the problem is about. */
  field?: string;
}

/** A way to compare two values in a duplicate rule. */
export interface Comparison {
  /**
   * Makes keys of a value, at most about twenty. Vocator only compares contacts with a key in common,
   * so two values that are the same need at least one that is equal.
   */
  keys(value: string): string[];
  /** Whether two values are close enough. The order of the two does not matter. */
  same(one: string, other: string): boolean;
}

/** Does something with at most 500 contacts. An error undoes all of it, and stops the change. */
export type ContactAction = (
  db: Kysely<Database>,
  action: {
    contactIds: string[];
    /** The colleague who does it. */
    userId: string;
  },
) => Promise<void>;

/**
 * Does something after someone sent a form. The visitor does not wait for it. An error undoes what it
 * did in the database, and `form:entry:retry` runs it again later. So when it also does something in
 * another system, make sure that twice does no harm.
 */
export type FormActionRun = (
  db: Kysely<Database>,
  about: {
    form: { id: string; name: string };
    entry: { id: string; createdAt: Date };
    /** Who sent it. Empty when nobody knows. */
    contactId: string | null;
    /** By the name of the question. Answers for sensitive contact fields are not in it. */
    answers: Record<string, string | number | boolean | string[]>;
    /** What someone filled in for this form, by the key of the field. */
    settings: Record<string, string>;
  },
) => Promise<void>;

/** Where people can import contacts from, next to a file. */
export interface ImportSource {
  /**
   * Gets the people when someone chooses this source. They then match the columns, check what will
   * happen and start the import, in the same way as with a file. An error in it only says that the
   * source did not answer.
   */
  read(request: { user: User }): Promise<{
    /** What people see in the list of imports and in the timeline. Without it, the title. */
    name?: string;
    /** The titles. One with the name of a contact field is matched already. */
    columns: string[];
    /** In the order of the columns. Nothing in a cell leaves a field as it is. */
    rows:
      | Iterable<(string | number | boolean | string[] | null)[]>
      | AsyncIterable<(string | number | boolean | string[] | null)[]>;
  }>;
}

/** Nothing is `null`. A moment is written as 2026-12-31T19:00:00Z, and several choices are a list. */
export type ExportValue = string | number | boolean | string[] | null;

export interface ExportColumn {
  /** Such as `email`, or `field:city` for a custom field. */
  id: string;
  /** What the person who exports it calls it. */
  title: string;
  /** The type of a contact field, such as `text` or `date-time`. */
  type: string;
}

/**
 * Makes a file of contacts, part by part. Each row has the values in the order of the columns. Give
 * something back often, because a file can have more contacts than fit in the memory.
 */
export type ExportFormat = (file: {
  columns: ExportColumn[];
  rows: AsyncIterable<ExportValue[]>;
}) => AsyncIterable<string | Uint8Array>;

/** What counting for the dashboard gets. It is not about one person, because others get the same numbers. */
export interface DashboardTools {
  db: Kysely<Database>;
  /**
   * As `request.user.reach`: selects the rows that a permission covers. A role can be limited, so use it
   * for every `owned` permission that you name.
   */
  reach(permission: string, ownerColumn: string): Expression<SqlBool>;
  may(permission: string): boolean;
  /** Decides when a day starts, such as `Europe/Amsterdam`. */
  timeZone: string;
}

interface DashboardSource<Data> {
  /**
   * What else decides which numbers someone gets, such as `contacts.view` when you count contacts. Only
   * people with the same rights share numbers. `reach` and `may` know the permissions that you name
   * here, and the one of the part.
   */
  dependsOn?: string[];
  /** `false` when nothing in the answer belongs to someone, also when the permission is `owned`. */
  reach?: boolean;
  /**
   * Counts, for everyone with the same rights. Vocator keeps the answer for five minutes and stops after
   * ten seconds. The answer has to fit in JSON.
   */
  load(tools: DashboardTools): Promise<Data>;
}

/** The numbers of a part of the dashboard. What it looks like is in `screen.tsx`. */
export type DashboardPart<Data = unknown> = DashboardSource<Data>;

/** The icons for what a plugin adds from `server.ts`, such as something that needs attention. */
export type AttentionIcon =
  | 'command'
  | 'import'
  | 'file'
  | 'form'
  | 'people'
  | 'email'
  | 'key'
  | 'money'
  | 'calendar'
  | 'connection'
  | 'campaign'
  | 'segment'
  | 'page'
  | 'theme'
  | 'field'
  | 'role'
  | 'plugin'
  | 'folder'
  | 'score'
  | 'list'
  | 'warning';

/** Something under "Needs attention" on the dashboard. */
export interface AttentionRow {
  /** `bad` when something does not work, `warning` when it soon will not, and `info` for the rest. */
  level: 'bad' | 'warning' | 'info';
  icon: AttentionIcon;
  /** What is going on, in a few words, such as "{count} orders were not paid". */
  text: string;
  texts?: Record<string, string>;
  /** One line that helps, such as what to do. */
  detail?: string;
  details?: Record<string, string>;
  /**
   * For the places in the texts. Vocator writes a number and a moment in the language of the reader, and
   * `code` in the letters of code.
   */
  values?: Record<string, string | number | { at: Date | string } | { code: string }>;
  /** The button, such as "Open orders". */
  action: string;
  actions?: Record<string, string>;
  /** The screen that it opens, such as `/plugins/webshop/orders`. */
  to: string;
}

/** Finds what needs attention. Without any, it gives an empty list. */
export interface AttentionSource extends DashboardSource<AttentionRow[]> {
  /** Only people with this permission see it, such as `webshop.view`. */
  permission?: string;
}

/** Something that is going to happen with a contact, in the list "Planned" on their page. */
export interface PlannedLine {
  icon: AttentionIcon;
  /** What it is, such as "Order 1042". */
  title: string;
  titles?: Record<string, string>;
  /** What kind of thing it is and where it is from, such as "Delivery · Webshop". */
  detail: string;
  details?: Record<string, string>;
  /** When you expect it. Leave it out when nobody knows. */
  at?: Date;
  /** Nothing happens until someone continues it. The list then says "Paused" and no time. */
  paused?: boolean;
  /** The choice in the menu that does the same as a click on the line, such as "Go to order". */
  action: string;
  actions?: Record<string, string>;
  /** The screen that it opens, such as `/plugins/webshop/orders/1042`. */
  to: string;
  /**
   * What else is in the menu, by the keys of your parts with the place `planned.action`. Each opens its
   * `Dialog`. Whoever does not have the permission of one does not see it.
   */
  choices?: string[];
  /** Says to that dialog which line it is about, such as the id of the order. */
  item?: string;
}

/** Finds what is planned for a contact. Without anything, it gives an empty list. */
export interface PlannedSource {
  /** Only people with this permission see it, such as `webshop.view`. When it is `owned`, use `reach`. */
  permission?: string;
  /** `false` when none of the lines belongs to someone, also when the permission is `owned`. */
  reach?: boolean;
  /**
   * Runs each time that someone who may see the contact opens their page, so keep it quick. With an
   * error, or after five seconds, the list is there without these lines.
   */
  load(about: {
    db: Kysely<Database>;
    contactId: string;
    may(permission: string): boolean;
    /** As `request.user.reach`: selects the rows that a permission covers. */
    reach(permission: string, ownerColumn: string): Expression<SqlBool>;
  }): Promise<PlannedLine[]>;
}

/** Something that can be in a category, such as a product. */
export interface CategoryItem {
  /** At most 200 characters. It stays the same when the name changes. */
  id: string;
  name: string;
  /** The screen that it opens, such as `/plugins/webshop/products/1042`. */
  to: string;
  /** What else people have to know, in a few words, such as "Sold out". */
  detail?: string;
  details?: Record<string, string>;
}

/** A kind of item that people can put in categories, next to those of Vocator. */
export interface CategoryKind {
  /** The name of more than one, such as "Products". */
  title: string;
  titles?: Record<string, string>;
  icon: AttentionIcon;
  /** Only people with this permission see the items, such as `webshop.view`. When it is `owned`, use `reach`. */
  permission: string;
  /** Who may put an item in a category. Without it, that is everyone who sees the items. */
  editPermission?: string;
  /** `false` when none of the items belongs to someone, also when the permission is `owned`. */
  reach?: boolean;
  /**
   * Gives all items, or only the ones with these `ids`. Leave out those that are not there any more.
   * Vocator does the searching, and puts them in the order of their names.
   */
  load(about: {
    db: Kysely<Database>;
    ids?: string[];
    may(permission: string): boolean;
    /** As `request.user.reach`: selects the rows that a permission covers. */
    reach(permission: string, ownerColumn: string): Expression<SqlBool>;
  }): Promise<CategoryItem[]>;
}

/** Something that a search found. */
export interface SearchResult {
  /** What it is called, such as "Order 1042". What matches is marked. */
  title: string;
  titles?: Record<string, string>;
  /** A second line, such as "Paid, 3 items". What matches in here is marked too. */
  detail?: string;
  details?: Record<string, string>;
  /** The screen that it opens, such as `/plugins/webshop/orders/1042`. */
  to: string;
  /** What finds this one and nothing else, such as its number. It then comes first. */
  exact?: string[];
}

/** What someone searches for in "Find anything". */
export interface SearchTools {
  /** You can only read with it. */
  db: Kysely<Database>;
  /** What someone typed, without spaces around it. Never write it to a log. */
  typed: string;
  /** The words in it, in small letters and without accents. */
  words: string[];
  /**
   * Makes the condition for your query: every word has to be in one of these columns, in the same way as
   * in the rest of Vocator.
   */
  matches(...columns: string[]): Expression<SqlBool>;
  /** The same for what is not in the database. */
  hasWords(...texts: (string | null | undefined)[]): boolean;
  may(permission: string): boolean;
  /** As `request.user.reach`: selects the rows that a permission covers. */
  reach(permission: string, ownerColumn: string): Expression<SqlBool>;
}

/** A group of results in "Find anything", such as "Orders". */
export interface SearchGroup {
  title: string;
  titles?: Record<string, string>;
  icon: AttentionIcon;
  /** Only people with this permission see it, such as `webshop.view`. When it is `owned`, use `reach`. */
  permission?: string;
  /** `false` when none of the results belongs to someone, also when the permission is `owned`. */
  reach?: boolean;
  /** The last line when there is more than fits, which opens the whole list. */
  list?: {
    /** Such as "All orders". `{typed}` becomes what someone typed. */
    text: string;
    texts?: Record<string, string>;
    /** Such as `/plugins/webshop/orders`. It can have `{typed}` too, best after a `#`. */
    to: string;
  };
  /**
   * Runs while someone types, so keep it quick. Give at most 200 results: Vocator shows the best five.
   * With an error, or after a second, the window says that this group is missing.
   */
  find(search: SearchTools): Promise<SearchResult[]> | SearchResult[];
}

/** A step of the setup, which administrators go through after installing Vocator. */
export interface SetupStep {
  /**
   * Whether there is nothing left to do here, such as when the key is filled in. Vocator asks it often,
   * so keep it quick. With an error, or after five seconds, the step counts as not done.
   */
  done(about: { db: Kysely<Database> }): Promise<boolean> | boolean;
}

/** A line of the server check. */
export interface ServerCheckLine {
  /** False when someone should have a look. */
  fine: boolean;
  /** What it is about, in a few words. */
  title: string;
  titles?: Record<string, string>;
  /** What you found, and what to do when it is not fine. Never put a password or key in it. */
  text: string;
  texts?: Record<string, string>;
}

/** Looks at something for the server check. Gives nothing when there is nothing to say. */
export type ServerCheck = (about: {
  db: Kysely<Database>;
}) => Promise<ServerCheckLine | undefined> | ServerCheckLine | undefined;

/** An email to a contact. */
export interface SentEmail {
  id: string;
  contactId: string;
  emailId: string;
  /** What colleagues call the email. */
  name: string;
  /** Someone who unsubscribed only gets service emails. */
  kind: 'marketing' | 'service';
  /** The version that this person gets. */
  version: number;
  /**
   * What sends it: `user`, `broadcast`, `app` for one of the API, `plugin:` with the id of a plugin, or
   * `form` for the reply to an entry. More will follow.
   */
  source: string;
  /** The broadcast that it is a part of, which has the same id for everyone who gets it. */
  broadcastId?: string;
}

/** An email to a contact that came back, or that they marked as spam. */
export interface BouncedEmail {
  /** The ID of what this contact got. */
  id: string;
  contactId: string;
  /** Empty when someone deleted the email. */
  emailId: string | null;
  name: string;
  version: number | null;
  broadcastId?: string;
  /** Empty for a spam report. */
  bounce?: Bounce;
}

/** A click of a person on a link in an email that they got. */
export interface ClickedEmail {
  /** The email that this person got, with the same id as in `SentEmail`. */
  id: string;
  contactId: string;
  /** Empty when someone deleted the email. */
  emailId: string | null;
  name: string;
  version: number | null;
  broadcastId?: string;
  /** The address with the merge tags still in it, so it is the same for everyone. */
  link: string;
  /**
   * The address that it opened, when someone fixed the link before this click, or when `link` starts
   * with a merge tag. The value of a sensitive field never comes here.
   */
  opened?: string;
  at: Date;
}

/** Something that a person did on a website or a landing page, or in another place that a plugin tells about. */
export interface ContactVisit {
  /** Also of an anonymous contact. */
  contactId: string;
  /** Such as `shop.example.com`, without `www.`. */
  website: string;
  at: Date;
  /** The page that they opened. */
  page?: {
    address: string;
    title: string;
    /** The website that they came from, such as `google.com`. */
    source?: string;
    /** What was in the address, such as `utm_source`. */
    utm: Partial<Record<string, string>>;
  };
  /** What they did. `event` is one that the website or a plugin sends itself. */
  event?: {
    kind: 'bottom' | 'link' | 'download' | 'search' | 'event';
    /** The page where it happened. */
    address: string;
    name: string;
    details: Record<string, string>;
  };
  /** The id of the plugin that added it with `addVisit`. */
  plugin?: string;
}

/** A page or an event from another place than the script, such as an app. */
export interface NewContactVisit {
  contactId: string;
  /** A name that looks like a website, such as `app.example.com`. People choose it in segments. */
  website: string;
  /** When it happened. Without it, that is now. */
  at?: Date;
  page?: {
    /** Such as `/courses/pottery`. */
    address: string;
    title?: string;
    source?: string;
    utm?: Record<string, string>;
  };
  event?: { name: string; address?: string; details?: Record<string, string> };
}

/** An email that someone wants to publish. A merge tag is in it as `{{contact:first_name|friend}}`. */
export interface EmailToCheck {
  id: string;
  name: string;
  kind: 'marketing' | 'service';
  subject: string;
  html: string;
  /** The version of the email that is only text. */
  text: string;
}

/** What someone has to know before they publish an email. */
export interface EmailWarning {
  /** What is the matter, and what it does to the people who get the email. */
  text: string;
  texts?: Record<string, string>;
  /** Where to change it. Without it, that is the editor. */
  at?: 'subject' | 'preview';
}

/** Why an email does not go out, in a few words for the timeline, such as "Is on holiday". */
export interface EmailHold {
  text: string;
  texts?: Record<string, string>;
}

export interface SendEmailResult {
  id: string;
  /**
   * - `sent`: the mail service took it.
   * - `waiting`: it did not work now, and Vocator tries again for a day.
   * - `failed`: it did not work, and `problem` says why.
   * - `held`: a plugin held it back.
   * - `unclear`: nobody knows whether it went out, so Vocator does not send it again.
   * - `sending`: another request is busy with it.
   */
  status: 'waiting' | 'sending' | 'sent' | 'failed' | 'held' | 'unclear';
  problem?: string;
}

/** How many places of a link in an email got another address. */
export interface FixedLink {
  /** None when the link is not in the email, or when it had this address already. */
  fixed: number;
  /** Places in a synced pattern, which stay as they are. */
  inPattern: number;
}

/** Gives the values of a source of merge tags for one contact, by the name of the field. */
export type MergeValues = (
  db: Kysely<Database>,
  contactId: string,
) => Promise<Record<string, string | null | undefined>> | Record<string, string | null | undefined>;

/** Moves what a plugin keeps about `oldId` to `contactId`. */
export type ContactsMerged = (
  db: Kysely<Database>,
  contacts: { oldId: string; contactId: string },
) => Promise<void>;

/** The app that sent a request to the API. */
export interface ApiApp {
  id: string;
  /** What people call it, such as "Webshop". */
  name: string;
  /**
   * The user that the app acts for, with OAuth. They only have the permissions here that the app has too,
   * so nobody is an administrator. Empty for an app that acts for itself.
   */
  user?: User;
  /** What the app may do, such as `contacts.view`. For a user, this is what both of them may do. */
  permissions: string[];
  may(permission: string): boolean;
  /**
   * Selects the rows this permission covers: `.where(app.reach('contacts.view', 'ownerId'))`. An app that
   * acts for itself reaches those of everyone. For a user, it is what the user reaches.
   */
  reach(permission: string, ownerColumn: string): Expression<SqlBool>;
}

/** Checks what is in a request, and describes it in the documentation. A Zod 4 schema is one. */
export interface ApiSchema<Output = Unchecked> {
  '~standard': {
    validate(value: unknown): unknown;
    jsonSchema: Record<
      'input' | 'output',
      (options: { target: Unchecked }) => Record<string, unknown>
    >;
    types?: { output: Output } | undefined;
  };
}

/** A request that apps can send to the API. Everything in it is in English, also the errors. */
export interface ApiRequest<
  Params = Unchecked,
  Query = Unchecked,
  Body = Unchecked,
  Answer = Unchecked,
> {
  /** A `GET` only reads. Anything else runs in one transaction, so an error undoes all of it. */
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Such as `/greetings/{id}`. */
  path: string;
  /**
   * One with `"api": true` in the package.json, or `null` when every app may send it. With a list, the
   * app needs all of them.
   */
  permission: string | string[] | null;
  /**
   * After an `owned` permission, the answer has to come from a query with `app.reach`. `false` is for an
   * answer without items of others, such as after making a new one.
   */
  reach?: boolean;
  title: string;
  description: string;
  /** Leaves this request out of the limit per minute of the app. It is still in its log. */
  unlimited?: boolean;
  /**
   * For a `POST` that changes nothing, such as a search for an email address. Personal data belongs in
   * the body, because servers write addresses down.
   */
  onlyReads?: boolean;
  /** The status of the answer. Without it, that is 201 for a `POST` that adds something, or 200. */
  status?: 200 | 201 | 202;
  /** What is between { and } in the path. Every value is a text. */
  params?: ApiSchema<Params>;
  /** What comes after the ? in the address. Every value is a text, or a list of them. */
  query?: ApiSchema<Query>;
  /** The JSON in the request. */
  body?: ApiSchema<Body>;
  /** What comes back, as JSON. What is not in it is left out. Without it, there is no answer. */
  answer?: ApiSchema<Answer>;
  /** For in the documentation. */
  example?: { body?: unknown; answer?: unknown };
  /** Throw an error with a `status` from 400 to 499, a `code` and a message to refuse something. */
  run(request: {
    app: ApiApp;
    params: Params;
    query: Query;
    body: Body;
    /** Use only this one, because it is the transaction. */
    db: Kysely<Database>;
    /** The address that the request came from. */
    address?: string;
    /**
     * Does something once the change is saved, such as sending an email. It does not run after an error.
     * The app waits for it, so keep it short. When it fails, that is only in the log of the server.
     */
    afterwards(work: () => Promise<unknown>): void;
  }): Promise<Answer>;
}

/** What Vocator gives to the server part of a plugin. */
/** What Vocator does with a kind of thing of a plugin in the bin. Use the `db` that you get. */
export interface BinKind {
  /** Shows it everywhere again. Give its new name when it got one, because the old one was taken. */
  restore(db: Kysely<Database>, id: string): Promise<string | void>;
  /** Deletes it for good, with everything that belongs to it. */
  erase(db: Kysely<Database>, id: string): Promise<void>;
}

export interface NewBinItem {
  /** Its key under `binKinds` in the package.json. */
  kind: string;
  id: string;
  /** What people see in the bin. */
  name: string;
  /** Who deleted it. */
  userId?: string;
  /** Whose it is, for a permission that is `owned`. */
  ownerId?: string;
}

export interface PluginContext {
  /** An Express router. Its routes live under `/auth/api/plugins/<id>`, only for logged-in users. */
  router: Router;
  db: Kysely<Database>;
  /** Creates or changes the tables of this plugin. Start their names with the id of the plugin. */
  migrate(migrations: Migrations): Promise<void>;
  /**
   * Says who may use a route, and has to come first in every one:
   * `router.get('/list', allow('hello.greet'), …)`. A plugin with a route without it does not start.
   *
   * - `allow('signed-in')` is for everyone who is signed in.
   * - After an `owned` permission, the answer has to come from a query with `request.user.reach`.
   *   `{ reach: false }` is for an answer without items of others, such as after making a new one.
   */
  allow(permission: string, options?: { reach?: boolean }): RequestHandler;
  /**
   * Writes down what someone did, in the activity log. Give it the transaction of the change, so
   * there is never one without the other. Without a transaction, give it `db`.
   */
  record(db: Kysely<Database>, entry: ActivityEntry): Promise<void>;
  /**
   * Says that a contact did something themselves, such as placing an order. It sets their last
   * activity, which only goes forward, so an older `at` changes nothing. Without `at` it is now.
   * What a colleague does with a contact is no activity.
   */
  contactWasActive(db: Kysely<Database>, contactId: string, at?: Date): Promise<void>;
  /**
   * The id of a contact now. After two contacts are merged, the old id leads to the one that stayed. Use
   * it for an id that you got from elsewhere, or that you kept without a reference to `contacts`.
   */
  currentContactId(db: Kysely<Database>, id: string): Promise<string>;
  /**
   * Runs when someone merges two contacts, before the old one goes away. Move what you keep about the old
   * one to the contact that stays, with the `db` that you get. When it fails, the contacts are not merged.
   */
  whenContactsMerge(move: ContactsMerged): void;
  /**
   * Sends a request to another system, such as a web shop. It only goes to the hosts that an administrator
   * allows, so nobody can send data somewhere else. It never follows a redirect. When there is no answer within ten
   * seconds, or the address is not allowed, it throws an error. Vocator itself uses this for campaigns.
   *
   * It also throws when test mode stops data to other systems. Let that error through in a campaign step or
   * the action of a form. The campaign then goes on, and Vocator says that nothing was sent.
   */
  callSystem(request: {
    address: string;
    /** Such as `POST`. */
    method: string;
    headers?: Record<string, string>;
    content?: string;
  }): Promise<{ status: number; content: string }>;
  /**
   * Whether test mode is on, and whether data may go to other systems now. `sendEmail` and `callSystem` look
   * at it themselves. Look here first when your plugin makes a connection of its own.
   */
  readTestMode(): Promise<{ isOn: boolean; sendsData: boolean }>;
  /**
   * Adds a contact, or changes the one that is there already. The duplicate rules decide which. Give it
   * your transaction to save something of your own along with it, and keep that short, because others
   * who save a contact wait for it.
   */
  saveContact(db: Kysely<Database>, details: NewContactDetails): Promise<SavedContact>;
  /**
   * Unsubscribes a contact from marketing, blocks them for every email, or takes one of the two back.
   * Give it your transaction. The timeline says it, with the name of the plugin and the reason. Says
   * whether it changed anything. Only take it back when the person asked for that.
   */
  setContactable(
    db: Kysely<Database>,
    contactId: string,
    way: 'unsubscribed' | 'subscribed' | 'blocked' | 'unblocked',
    reason: string,
  ): Promise<boolean>;
  /**
   * Changes the scores of a contact, by the names of the scores in the API, and gives all scores after
   * it. Give it the transaction of what gave the points, so there is never one without the other. Each
   * score is a line in the timeline, with the name of the plugin and the reason:
   *
   *   await changeScores(transaction, contactId, { add: { donor: 25 }, reason: 'Donation 7001' });
   *
   * Several changes at the same moment all count. It fails for a score that does not exist, and for an
   * anonymous contact, who has no scores. For someone who is left out of scores it does nothing, and
   * gives `{}`.
   */
  changeScores(
    db: Kysely<Database>,
    contactId: string,
    change: ScoreChange,
  ): Promise<Record<string, number>>;
  /** The scores that there are, such as for a choice in your settings. People make and delete them. */
  readScores(db: Kysely<Database>): Promise<{ name: string; title: string }[]>;
  /**
   * Adds a way to compare fields in duplicate rules, by its key under `comparisons` in the
   * package.json. Values of sensitive fields do not come here.
   */
  addComparison(key: string, comparison: Comparison): void;
  /** Adds a source to import contacts from, by its key under `importSources` in the package.json. */
  addImportSource(key: string, source: ImportSource): void;
  /**
   * Adds something to the timeline of a contact. Give it the transaction of the change, so there is
   * never one without the other. Everyone who sees the contact can read it. When the contact did it
   * themselves, call `contactWasActive` too. It gives the ID of the line.
   */
  addContactEvent(db: Kysely<Database>, event: NewContactEvent): Promise<string>;
  /**
   * Adds a field to contacts, the first time that the plugin starts. The field and its values stay
   * when the plugin is gone, and a field that people deleted does not come back. The values are in
   * `contacts.fields`, by the name of the field. Leave the fields that are sensitive alone.
   */
  addContactField(field: NewContactField): Promise<void>;
  /**
   * Checks what someone fills in for a type of field, by its key under `fieldTypes` in the
   * package.json. Values of sensitive fields do not come here.
   */
  checkFieldType(key: string, check: FieldCheck): void;
  /**
   * Adds something that segments can have a rule about, by its key under `rules` in the package.json.
   * Give the value of one contact as SQL. Vocator makes the operators and the fields for its type:
   *
   *   addContactRule('orders', (contact) => sql`
   *     select count(*) from shop_orders where contact_id = ${contact}`)
   *
   * It runs for every contact, so put an index on what it looks for.
   */
  addContactRule(key: string, value: ContactRuleValue): void;
  /**
   * Adds something that people do, for a rule with the type `event` under `rules` in the package.json.
   * Vocator counts how often it happened in the period that someone chooses:
   *
   *   addContactEventRule('bought', {
   *     find: ({ product }) => sql`
   *       select contact_id, bought_at as at from shop_orders
   *       where ${product ? sql`product_id = any(${product})` : sql`true`}`,
   *     options: async (db) => ({
   *       product: await db.selectFrom('shopProducts').select(['id as value', 'name as label']).execute(),
   *     }),
   *   })
   *
   * Put an index on the contact, and one on what people can choose.
   */
  addContactEventRule(key: string, event: ContactEventRule): void;
  /**
   * Adds something that people can do with many contacts at once, by its key under `contactActions` in
   * the package.json. With many contacts, Vocator calls it again for each part of them. It only gets
   * contacts that this person may see. Use the `db` that it gives, and `addContactEvent` for each
   * contact that is different after it.
   */
  addContactAction(key: string, run: ContactAction): void;
  /**
   * Adds a kind of thing that people can restore from the bin, by its key under `binKinds` in the
   * package.json. Vocator shows it there, and deletes it for good after 30 days.
   */
  addBinKind(key: string, kind: BinKind): void;
  /**
   * Puts something in the bin. Give it the transaction in which you hide it everywhere else, for example with
   * a `deleted_at` in your own table.
   */
  moveToBin(db: Kysely<Database>, item: NewBinItem): Promise<void>;
  /**
   * Adds a kind of file to export contacts to, by its key under `exportFormats` in the package.json.
   * Values of sensitive fields do not come here.
   */
  addExportFormat(key: string, format: ExportFormat): void;
  /**
   * Gives the numbers for a part of the dashboard, by its key under `parts` in the package.json. Vocator
   * keeps them, so it does not count again each time that someone opens the dashboard.
   */
  addDashboardPart<Data>(key: string, part: DashboardPart<Data>): void;
  /** Adds something to "Needs attention" on the dashboard. The key is only for the log. */
  addAttention(key: string, source: AttentionSource): void;
  /**
   * Adds lines to what is planned for a contact, on their page. Vocator puts them between its own, with
   * the soonest first. The key is only for the log.
   */
  addPlanned(key: string, source: PlannedSource): void;
  /**
   * Lets people put your items in categories. They are then on the page of a category and in "Add items".
   * `CategoryField` and `useCategoryFilter` do the same on your own screens, with your id in front of the
   * key: `webshop:products`.
   */
  addCategoryKind(key: string, kind: CategoryKind): void;
  /** Takes an item out of all its categories. Call it when you delete one, in the same transaction. */
  forgetCategoryItem(db: Kysely<Database>, key: string, id: string): Promise<void>;
  /** Puts a copy in the same categories as the original. */
  copyCategories(db: Kysely<Database>, key: string, from: string, to: string): Promise<void>;
  /**
   * Adds a group of results to "Find anything", the search for all of Vocator. The key is only for the
   * log. To start something new from there, use `quickActions` in the package.json.
   */
  addSearchGroup(key: string, group: SearchGroup): void;
  /**
   * Says whether a step of the setup is done, by its key under `setupSteps` in the package.json. It comes
   * after the steps of Vocator, before the server check, and can always be skipped.
   */
  addSetupStep(key: string, step: SetupStep): void;
  /** Adds a line to the server check, the last step of the setup. The key is only for the log. */
  addServerCheck(key: string, check: ServerCheck): void;
  /**
   * Adds a request to the API, under `/api/v1/plugins/<id>`. Vocator checks the key, the permission,
   * the limit and what is in the request, writes it in the log of the app and adds it to the
   * documentation. The key says which one it is in the log, such as `greetings.list`.
   */
  addApiRequest<Params, Query, Body, Answer>(
    key: string,
    request: ApiRequest<Params, Query, Body, Answer>,
  ): void;
  /**
   * Adds a way to send email to the page about email, next to those of Vocator. One for each plugin.
   * It is used once an administrator chooses it.
   */
  addMailProvider(provider: MailProvider): void;
  /** Adds a block to the email editor. Its key is one under `blocks` in the package.json. */
  addEmailBlock<Settings>(key: string, block: EmailBlock<Settings>): void;
  /**
   * Sends a published email to a contact right away, with the details of that contact. Call it after your
   * transaction. The timeline of the contact says how it went, with the name of the plugin.
   */
  sendEmail(email: {
    contactId: string;
    emailId: string;
    /** What caused it, in a few words, such as "Order 1024". */
    why?: string;
    /** Sends one email for the same text, however often you call this, such as `order-1024`. */
    once?: string;
  }): Promise<SendEmailResult>;
  /**
   * Looks at every email to a contact right before it goes out. Give a reason to hold it back, or nothing.
   * With an error, or after ten seconds, the email waits and Vocator tries again.
   */
  holdBackEmails(
    check: (db: Kysely<Database>, email: SentEmail) => Promise<EmailHold | undefined>,
  ): void;
  /**
   * Looks at an email when someone wants to publish it. Give a warning, or nothing. People see it first,
   * and can always publish the email anyway. The key says which warning they saw, so use one for each
   * thing that you look for. An error, or no answer within five seconds, is no warning.
   */
  addEmailWarning(
    key: string,
    check: (email: EmailToCheck) => EmailWarning | undefined | Promise<EmailWarning | undefined>,
  ): void;
  /**
   * Gives a link another address in what was already sent of an email, everywhere it is in there. It works
   * right away, for every link that goes through Vocator to count clicks. The live version gets the new
   * address too. Do the same with the old address to take it back. It throws an error for an address that
   * is wrong. Call it after your transaction.
   */
  fixEmailLink(link: {
    emailId: string;
    /** The address that it opens now, with the merge tags in it, such as `link` of `ClickedEmail`. */
    link: string;
    /** It can only have merge tags that are in the email already. */
    address: string;
    /** Whether a draft with other changes gets it too. A draft without other changes always does. */
    draft?: boolean;
    /** The colleague who did it: `request.user.id`. Without it, it was the plugin. */
    userId?: string;
  }): Promise<FixedLink>;
  /** Runs after an email to a contact went out. An error in it changes nothing for the email. */
  whenEmailSent(run: (email: SentEmail) => Promise<unknown>): void;
  /**
   * Runs about ten seconds after a person clicked a link in an email. Clicks of programs that check links,
   * and of colleagues who are logged in, do not come here. When Vocator stops in those seconds, it does
   * not run for that click.
   */
  whenEmailClicked(run: (click: ClickedEmail) => Promise<unknown>): void;
  /**
   * Runs after someone whom Vocator follows opened a page or did something there. An error in it changes
   * nothing for the visit. When Vocator stops at that moment, it does not run.
   */
  whenContactVisits(run: (visit: ContactVisit) => Promise<unknown>): void;
  /**
   * Adds a page or an event to the visits of a contact, as the script on a website does. Only for people
   * who agreed that you follow them. Call it after your transaction. Gives `false`, and adds nothing,
   * while website tracking is off.
   */
  addVisit(visit: NewContactVisit): Promise<boolean>;
  /**
   * Tells who uses a browser. The earlier visits of an anonymous contact then go to this contact. The
   * browser gives its number with `vo.visitor()`. Gives `false` while website tracking is off, and for
   * someone who does not want to be followed any more.
   */
  recognizeVisitor(visitor: {
    /** The number from `vo.visitor()`. */
    visitor: string;
    contactId: string;
    /** Where they are, such as `shop.example.com`. */
    website: string;
  }): Promise<boolean>;
  /** Runs after an email to a contact did not arrive, or after they marked it as spam. */
  whenEmailBounced(run: (bounce: BouncedEmail) => Promise<unknown>): void;
  /**
   * Fills in the fields of a source of merge tags, by its key under `mergeSources` in the package.json.
   * It only runs for an email that has one of those. Everyone who may see emails can see the values.
   */
  addMergeValues(source: string, values: MergeValues): void;
  /**
   * Says how a block is on a landing page. Its key is one under `blocks` in the package.json, with
   * `"page"` in its `on`.
   */
  addPageBlock<Settings>(key: string, block: PageBlock<Settings>): void;
  /** Adds a pattern to the email editor. People insert it, and then change it as they like. */
  addEmailPattern(key: string, pattern: EmailPattern): void;
  /** Says how a question for forms works, by its key under `questions` in the package.json. */
  addFormQuestion<Settings>(key: string, question: FormQuestion<Settings>): void;
  /** Adds something that can happen after someone sent a form, by its key under `formActions`. */
  addFormAction(key: string, run: FormActionRun): void;
  /** Adds a step to campaigns. Its key is one under `campaignSteps` in the package.json. */
  addCampaignStep<Settings>(key: string, step: CampaignStep<Settings>): void;
  /**
   * Starts the campaigns that are live and begin with this, by its key under `campaignStarts` in the
   * package.json. Whoever waits for it in a campaign goes on. Give it the transaction that saves what happened. No step happens here: the command
   * `campaign:run` does those.
   */
  startCampaigns(db: Kysely<Database>, key: string, start: CampaignStart): Promise<void>;
  /**
   * Gives the points of the rules in scores that are about this, by its key under `scoreRules` in the
   * package.json. Give it the transaction that saves what happened, and the ID that `addContactEvent`
   * gave. The points show on that line in the timeline:
   *
   *   const event = await addContactEvent(db, { contactId, kind: 'ordered', what: 'A mug' });
   *   await giveScorePoints(db, 'ordered', { contactId, event });
   */
  giveScorePoints(
    db: Kysely<Database>,
    key: string,
    given: { contactId: string; event: string },
  ): Promise<void>;
  /** Looks for spam in the entries of forms, by its key under `spamChecks` in the package.json. */
  addSpamCheck(key: string, check: SpamCheck): void;
}

/** The default export of a plugin's `src/server.ts`. */
export type ServerPlugin = (vocator: PluginContext) => void | Promise<void>;
