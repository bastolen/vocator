import { sql, type Generated, type Kysely } from 'kysely';

import type { BounceReason, Database } from '@vocator/plugin-kit/server';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactEvents: {
      id: Generated<string>;
      contactId: string;
      at: Generated<Date>;
      kind: string;
      userId: string | null;
      userName: string | null;
      details: Generated<Record<string, unknown>>;
      note: string | null;
      changedAt: Date | null;
    };
  }
}

/** What changed is `[old, new]`, and `null` is empty. */
export type Change<Value = unknown> = [Value | null, Value | null];

/** Why the details of another system changed this contact, or why someone may be this person too. */
export interface Match {
  by: 'id' | 'externalId' | 'oldExternalId' | 'email' | 'unique' | 'rule';
  /** The fields of the rule, or the unique ones, such as `last_name`. */
  fields?: string[];
}

export interface AppName {
  id: string;
  name: string;
}

/** Points that someone got or lost, or what their score became. */
export type ShownPoints = { title: string } & ({ add: number } | { set: number });

/** What is in `contact.changed`, and in `contact.merged`. Only what is different is in it. */
export interface ContactChanges {
  /** The main fields, such as `email`. */
  main?: Record<string, Change<string>>;
  /** The names of the owners, which stay the same when someone leaves. */
  owner?: Change<string>;
  addedTags?: string[];
  removedTags?: string[];
  /** The custom fields by name. `null` says that one changed, without what it was or became. */
  fields?: Record<string, Change | null>;
  match?: Match;
  /** How many contacts someone changed at once, when it was more than this one. */
  bulk?: number;
  /**
   * How many contacts were in the file that someone downloaded, in `contact.exported`. With a form, how
   * many of its entries.
   */
  exported?: number;
  /** It followed from something else: someone replaced an option of a field, or deleted the owner. */
  reason?: 'option' | 'owner-deleted' | 'new-address';
  /** The title of the plugin that did it. */
  plugin?: string;
  /** The app that did it with the API. The name stays when someone deletes the app. */
  app?: AppName;
  /** The import that it came from. */
  import?: { id: string; name: string };
  /** The form that this person sent, maybe through an app. The entry has the answers. */
  form?: { id: string; name: string; entry: string };
  /** The email that Vocator sent to this person, or tried to. `sent` is the id of what they got. */
  email?: { id?: string; name: string; version?: number; sent?: string };
  /** The link that this person clicked, with the merge tags still in it. */
  click?: { id: string; link: string };
  /** How many clicks came from a program that checks links, and not from this person. */
  automatic?: number;
  /** Why an email did not arrive, with what the other server said. */
  bounce?: { reason: BounceReason; permanent?: boolean; answer?: string };
  /** Why Vocator unsubscribed this person by itself. */
  cause?: 'bounce' | 'spam';
  /** The broadcast that it was a part of. */
  broadcast?: { id: string };
  /** The run of a campaign. What it did is read from the run itself. */
  campaign?: { id: string; name: string; run: string };
  /** The campaign with the step that started this one. */
  by?: { id?: string; name: string };
  /** The segment that started the campaign, because this person joined it. */
  joined?: { id?: string; name: string };
  /** What started the campaign, in the words of a plugin. */
  began?: { title: string; titles: Record<string, string> };
  /** The website that someone visited, in `contact.added` and in what they said there. */
  website?: string;
  /** The other website with the link that they clicked. */
  from?: string;
  /** They signed in on the website, in `visitor.recognized`. */
  signedIn?: boolean;
  /** Only the browser said who sent the form. That changes nothing about a contact that is not anonymous. */
  byBrowser?: boolean;
  /** The visit of `visitor.visited`. Its pages are read from the visit itself. */
  visit?: string;
  /** With what someone visited a website, or opened or clicked in an email. */
  device?: string;
  /** The mail service that told that they opened an email, when Vocator did not see it itself. */
  reportedBy?: { title: string; titles?: Record<string, string> };
  /** Why it did not go out, such as `recipient`. */
  problem?: string;
  /** Why something of a plugin held the email back. */
  held?: { text: string; texts?: Record<string, string> };
  /** The score that got more or fewer points, or another level. */
  score?: { id: string; title: string };
  /**
   * What it did with scores. It is only text to show, on a line about anything. Vocator never counts
   * with it.
   */
  points?: ShownPoints[];
  /** The names of the level before and after. */
  level?: [string, string];
  /** Why the level is another one, when it was not only about the points of this contact. */
  because?: 'levels' | 'merged';
  /** What caused it, in the words of a plugin or of who did it. */
  why?: string;
  /** Who was merged into this contact. */
  merged?: string;
  /** That was an anonymous contact, or the one of this visitor in `visitor.recognized`. */
  wasAnonymous?: boolean;
  /** What that contact had, and what did not stay. */
  notKept?: { main?: Record<string, string>; fields?: Record<string, unknown>; owner?: string };
  /** Whether someone said that `otherId` is another person, or took that back. */
  different?: boolean;
  otherId?: string;
}

interface NewEvent {
  contactId: string;
  /** One of a plugin looks like `hello:greeted`. */
  kind:
    | `contact.${'added' | 'changed' | 'merged' | 'different' | 'exported'}`
    | `contact.${'unsubscribed' | 'subscribed' | 'blocked' | 'unblocked'}`
    | `segment.${'joined' | 'left'}`
    | 'form.sent'
    | `campaign.${'started' | 'taken-out'}`
    | `email.${'sent' | 'waiting' | 'failed' | 'held' | 'unclear' | 'opened' | 'clicked'}`
    | `email.${'bounced' | 'spam'}`
    | `visitor.${'agreed' | 'withdrew' | 'visited' | 'forgotten' | 'recognized'}`
    | `score.${'changed' | 'level' | 'left-out' | 'let-in'}`
    | 'note'
    | `${string}:${string}`;
  /** The colleague who did it. */
  userId?: string;
  /** Without it, it is now. */
  at?: Date;
  details?: object;
  note?: string;
}

/**
 * Adds something to the timeline of a contact. Everything that adds or changes a contact goes through
 * here, except an update of a segment, which adds many at once. Give it the transaction of the change,
 * so there is never one without the other. Never put the value of a sensitive field in it.
 */
export async function addEvent(
  db: Kysely<Database>,
  { contactId, kind, userId, at, details = {}, note }: NewEvent,
) {
  const { id } = await db
    .insertInto('contactEvents')
    .values({
      ...{ contactId, kind, note, userId },
      details: { ...details },
      userName: userId && sql<string>`(select name from users where id = ${userId})`,
      // Not when the transaction began, because it can wait for another change. A clock that is wrong
      // would otherwise keep something at the top.
      at: sql<Date>`least(${at ?? null}::timestamptz, clock_timestamp())`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** Adds the same kind of event to the timelines of many contacts, as `addEvent` does for one. */
export const addEvents = (
  db: Kysely<Database>,
  events: { contactId: string; details: object }[],
  { kind, userId }: Pick<NewEvent, 'kind' | 'userId'>,
) =>
  sql`
    insert into contact_events (contact_id, at, kind, user_id, user_name, details)
    select contact_id, clock_timestamp(), ${kind}, ${userId ?? null}::uuid,
      (select name from users where id = ${userId ?? null}::uuid), details
    from jsonb_to_recordset(${JSON.stringify(
      events.map(({ contactId, details }) => ({ contact_id: contactId, details })),
    )}::jsonb) as event(contact_id uuid, details jsonb)`.execute(db);

/** Erases the values of a field from every timeline. That it changed stays. */
export async function forgetValues(db: Kysely<Database>, field: string) {
  for (const path of [['fields'], ['notKept', 'fields']]) {
    await sql`
      update contact_events set details = jsonb_set(details, ${[...path, field]}::text[], 'null')
      where details #> ${path}::text[] ? ${field}`.execute(db);
  }
}
