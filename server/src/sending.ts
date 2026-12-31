import { randomBytes } from 'node:crypto';

import {
  sql,
  type ColumnType,
  type Expression,
  type Generated,
  type Kysely,
  type Selectable,
  type SqlBool,
} from 'kysely';

import type { Bounce, Database, EmailHold, SentEmail } from '@vocator/plugin-kit/server';

import type { Bounces } from './bounces.ts';
import { addEvent, type AppName, type ContactChanges } from './contact-events.ts';
import { currentId } from './contacts.ts';
import { followedLink, newOpenCode, storedOpens, withPixel } from './email-clicks.ts';
import { dataPrefix, type Part, type Person } from './email-content.ts';
import { followingOf, type EmailFollowing } from './email-following.ts';
import { fullUntil, reachedLimit, type EmailLimit } from './email-limit.ts';
import type { Pacer } from './email-pace.ts';
import { fieldsIn, fill, fillHtml, fillSubject, piecesOf } from './email-render.ts';
import { isTheirAddress, readEntryValues } from './entry-values.ts';
import { fail } from './errors.ts';
import { findNewestHtml, lockHtml } from './finished-html.ts';
import type { Failure, Mail } from './mail.ts';
import { linksFor, unsubscribeAddress } from './merge-sources.ts';
import { readPerson } from './merge-values.ts';
import { withSources } from './old-fields.ts';
import type { PageSite } from './page-site.ts';
import { linksToPages } from './personal-pages.ts';
import type { Maker } from './plugin-blocks.ts';
import { withRun } from './run-values.ts';
import { sure } from './sure.ts';
import { isTestAddress } from './test-addresses.ts';
import type { TestMode } from './test-mode.ts';
import { needsLine, withLine, type CurrentLine } from './unsubscribe-line.ts';
import type { Line } from './unsubscribe-text.ts';
import { refusalFor, type EmailKind } from './unsubscribing.ts';
import { within } from './within.ts';

/** What sent an email. The names are copies, for when it is gone. */
export type EmailSource =
  | { type: 'user'; id: string; name: string }
  | { type: 'plugin'; id: string; name: string; why?: string }
  /** The reply to an entry of a form. */
  | { type: 'form'; id: string; name: string; entry: string }
  /** An app of the API, with the user that it acts for. */
  | { type: 'app'; id: string; name: string; userId?: string }
  /** The user is who sent it, or the app. */
  | { type: 'broadcast'; id: string; userId: string | null; app?: AppName }
  | { type: 'campaign'; id: string; name: string; run: string };

const statuses = ['waiting', 'sending', 'sent', 'failed', 'held', 'unclear'] as const;
export type SentStatus = (typeof statuses)[number];

type Json<T> = ColumnType<T, string | undefined, string>;

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Every email to a contact, also the ones that wait. */
    sentEmails: {
      id: Generated<string>;
      contactId: string;
      emailId: string | null;
      name: string;
      version: number | null;
      htmlId: string | null;
      subject: ColumnType<Part[] | null, string | undefined, string | null>;
      /** What was filled in, also of sensitive fields. Use `hideSensitive` for a colleague. */
      filled: Json<Person>;
      address: string | null;
      /** What an app sent along, for the merge tags with `data:`. */
      data: Json<Record<string, string>>;
      code: string;
      /** Behind the links to landing pages in it, for the merge tags on those. */
      pageCode: string | null;
      source: ColumnType<EmailSource, string, never>;
      once: string | null;
      status: Generated<SentStatus>;
      problem: string | null;
      createdAt: Generated<Date>;
      tries: Generated<number>;
      tryAt: Generated<Date>;
      startedAt: Date | null;
      endedAt: Date | null;
      kind: EmailKind | null;
      line: ColumnType<Line | null, never, string | null>;
      broadcastId: string | null;
      /** Whether its links go through Vocator. */
      followsClicks: Generated<boolean>;
      /** How opens count. Empty is not at all. */
      opens: 'person' | 'totals' | null;
      openedAt: Date | null;
      /** When this person unsubscribed with the link in it. */
      unsubscribedAt: Date | null;
      /** What the mail service calls it, after the name of the service. */
      serviceId: string | null;
      arrivedAt: Date | null;
      bouncedAt: Date | null;
      bounce: Json<Bounce | null>;
      spamAt: Date | null;
    };
  }
}

/** Why an email did not go out. The screens have a text for each. */
export type SendProblem =
  | Failure['problem']
  | ('no-address' | 'no-email' | 'no-entry' | 'broken' | 'unsubscribed' | 'blocked')
  | ('bounced' | 'enough');

export interface SendResult {
  id: string;
  status: SentStatus;
  problem: SendProblem | null;
  /** An email of a campaign that was not added, because this person can get no more until then. */
  fullUntil?: Date;
}

/** Looks at an email right before it goes out. */
type Check = (
  db: Kysely<Database>,
  email: SentEmail,
) => Promise<(EmailHold & { plugin?: string }) | undefined>;
type Told = (email: SentEmail) => Promise<unknown>;

/** After how many minutes it tries again. The last one repeats, until a day has passed. */
const pauses = [1, 5, 15, 30, 60, 120, 240, 480];
const longest = 24 * 60 * 60_000;
/** Emails of a broadcast can wait long for their first try, so for those only the tries count. */
const mostTries = 9;
/** How many go out at the same time. Each needs a connection to the database or two. */
const atOnce = 4;

/** No service takes longer, so an email that is still being sent then belongs to a server that stopped. */
const mostMinutes = 5;
/** The request that adds an email also sends it. The command only does so when that did not happen. */
const headStart = 2;

/** An email that is being sent for too long. Nobody knows whether it went out. */
export const isStuck = sql<boolean>`(
  status = 'sending' and started_at < now() - ${mostMinutes} * interval '1 minute'
)`;

interface Options {
  db: Kysely<Database>;
  maker: Maker;
  pageSite: PageSite;
  mail: Mail;
  timeZone: (from?: Kysely<Database>) => Promise<string>;
  /** The line to unsubscribe. */
  currentLine: CurrentLine;
  pacer: Pacer;
  /** What counts when an email says nothing about it. */
  following: EmailFollowing['current'];
  /** After how many marketing emails a broadcast leaves someone out, and a campaign waits. */
  limit: EmailLimit['today'];
  bounces: Pick<Bounces, 'refused'>;
  testMode: Pick<TestMode, 'list'>;
}

interface NewEmail {
  contactId: string;
  emailId: string;
  source: EmailSource;
  /** The same text twice sends one email. */
  once?: string;
  /** The address that someone filled in, for the reply to an entry. Others go to the one of the contact. */
  address?: string;
  /** What an app sent along, by the name in the merge tag. */
  data?: Record<string, string>;
}

/**
 * How many replies to forms one address gets in a day. Otherwise anyone can fill the inbox of someone
 * else by sending a form with their address again and again.
 */
export const mostReplies = 5;

export type Sending = ReturnType<typeof createSending>;

/**
 * Sends emails to contacts. Everything that sends one goes through here: people, plugins, and the
 * parts of Vocator that do it by themselves.
 */
export function createSending(options: Options) {
  const { db, maker, mail, timeZone, currentLine, pacer, following, limit, bounces, pageSite } =
    options;
  const { testMode } = options;
  const checks: Check[] = [];
  const listeners: Told[] = [];
  const { publicUrl, plugins } = maker;

  /** Adds an email and sends it right away. When that does not work now, `email:send` tries again. */
  async function send(email: NewEmail): Promise<SendResult> {
    const { source, once, address } = email;
    const added = await db.transaction().execute(async (transaction) => {
      if (source.type === 'form') {
        await checkReplies(transaction, sure(address), once);
      }
      return insert(transaction, email);
    });
    if (added) {
      if (!(await isForTest(added.id))) {
        await pacer.skip();
      }
      const { fullUntil } = await attempt(added.id);
      if (fullUntil) {
        return { id: added.id, status: 'waiting', problem: 'enough', fullUntil };
      }
    }
    return resultOf(db, added ?? { once: sure(once) });
  }

  async function insert(transaction: Kysely<Database>, { contactId, emailId, ...more }: NewEmail) {
    const { source, once, address, data = {} } = more;
    const email = await transaction
      .selectFrom('emails')
      .select('name')
      .where('id', '=', emailId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    return transaction
      .insertInto('sentEmails')
      .values({
        ...{ contactId: await currentId(transaction, contactId), name: email?.name ?? '' },
        ...{ emailId: email ? emailId : null, source: JSON.stringify(source), once, address },
        data: JSON.stringify(data),
        code: randomBytes(24).toString('base64url'),
        tryAt: sql<Date>`now() + ${headStart} * interval '1 minute'`,
      })
      .onConflict((conflict) => conflict.column('once').doNothing())
      .returning('id')
      .executeTakeFirst();
  }

  const resultOf = (from: Kysely<Database>, which: { id: string } | { once: string }) =>
    from
      .selectFrom('sentEmails')
      .select(['id', 'status'])
      .select((row) => row.ref('problem').$castTo<SendProblem | null>().as('problem'))
      .where('id' in which ? 'id' : 'once', '=', 'id' in which ? which.id : which.once)
      .executeTakeFirstOrThrow();

  /**
   * Adds an email in the transaction of someone else. It says right away when this person does not get
   * it. If they do, call `soon` after the transaction.
   */
  async function add(transaction: Kysely<Database>, email: NewEmail): Promise<SendResult> {
    const { id } = sure(await insert(transaction, email));
    const row = await transaction
      .selectFrom('sentEmails')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    await findReader(transaction, row);
    return resultOf(transaction, { id });
  }

  /** Sends these in the background, a few at the same time. After a restart, `email:send` does it. */
  const line: string[] = [];
  let busy = 0;
  function soon(id: string) {
    line.push(id);
    if (busy < atOnce) {
      void work();
    }
  }
  async function work() {
    busy++;
    try {
      for (let id = line.shift(); id; id = line.shift()) {
        if (!(await isForTest(id))) {
          await pacer.skip();
        }
        await attempt(id);
      }
    } catch (error) {
      console.error('Could not send an email now.', error);
    } finally {
      busy--;
    }
  }

  /** Refuses one more reply to an address that got enough of them. The same one again is no problem. */
  async function checkReplies(transaction: Kysely<Database>, address: string, once = '') {
    // Two entries at the same time would both see the same number.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`reply:${address.toLowerCase()}`}, 0))`.execute(
      transaction,
    );
    const { rows } = await sql`
      select from sent_emails
      where source ->> 'type' = 'form' and lower(address) = lower(${address})
        and created_at > now() - interval '1 day' and once is distinct from ${once}
      limit ${mostReplies}`.execute(transaction);
    if (rows.length === mostReplies) {
      throw fail(429, 'This address got enough emails today.', 'too-many-replies');
    }
  }

  /** Who can get an email in test mode. A broadcast that started in it stays a test until its end. */
  async function testListFor(from: Kysely<Database>, broadcastId: string | null) {
    const list = await testMode.list();
    if (list || !broadcastId) {
      return list;
    }
    const broadcast = await from
      .selectFrom('broadcasts')
      .select('testAddresses')
      .where('id', '=', broadcastId)
      .executeTakeFirst();
    return broadcast?.testAddresses ?? undefined;
  }

  /** Whether test mode holds this one back. Then it takes no place in the pace of the mail service. */
  async function isForTest(id: string) {
    const row = await db
      .selectFrom('sentEmails')
      .innerJoin('contacts', 'contacts.id', 'contactId')
      .select(['broadcastId', 'source', 'address', 'email'])
      .where('sentEmails.id', '=', id)
      .executeTakeFirst();
    const address = row?.source.type === 'form' ? row.address : row?.email;
    const list = address && (await testListFor(db, row?.broadcastId ?? null));
    return Boolean(address && list && !isTestAddress(address, list));
  }

  /** Tries to send one that waits. Says whether it went out, and the problem if there is one. */
  async function attempt(id: string): Promise<Attempt> {
    let ready: Awaited<ReturnType<typeof prepare>>;
    try {
      ready = await db.transaction().execute((transaction) => prepare(transaction, id));
    } catch (error) {
      console.error('Could not make an email ready to send.', error);
      await later(id, 'broken');
      return { went: false, problem: 'broken' };
    }
    if (!ready) {
      return { went: false };
    }
    if ('problem' in ready) {
      return { went: false, ...ready };
    }
    const { email, message, broadcastId } = ready;
    // From here on it can have gone out, so it never goes back to waiting without an answer.
    const answer = await mail.attempt(message);
    if (!('problem' in answer)) {
      await end(id, 'sent', answer);
      for (const tell of listeners) {
        await tell(email).catch((error) =>
          console.error('Something after an email failed.', error),
        );
      }
      return { went: true };
    }
    const failure = answer;
    if (failure.problem === 'test-mode') {
      // Someone turned it on while this one was made ready.
      await end(id, 'held', failure);
    } else if (failure.maybeSent) {
      await end(id, 'unclear', failure);
    } else if (failure.bounce) {
      await end(id, 'failed', failure);
      await bounces.refused(id, failure.bounce);
    }
    // Everyone else would get the same answer, so the whole broadcast waits for someone.
    else if (broadcastId && settingsProblems.includes(failure.problem)) {
      await pauseBroadcast(broadcastId, id, failure.problem);
    } else if (failure.forNow) {
      await later(id, failure.problem);
    } else {
      await end(id, 'failed', failure);
    }
    return {
      ...{ went: false, problem: failure.problem },
      ...{
        isServiceBusy: failure.forNow && serviceProblems.includes(failure.problem),
        broadcastId,
      },
    };
  }

  /** Stops a broadcast for now. The email that it stopped at gets its turn again after that. */
  const pauseBroadcast = (broadcastId: string, id: string, problem: SendProblem) =>
    db.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('broadcasts')
        .set({ status: 'paused', problem })
        .where('id', '=', broadcastId)
        .where('status', '=', 'sending')
        .execute();
      await transaction
        .updateTable('sentEmails')
        .set({ status: 'waiting', tryAt: sql`now()`, tries: sql`greatest(tries - 1, 0)` })
        .set({ htmlId: null, subject: null, filled: '{}' })
        .where('id', '=', id)
        .where('status', '=', 'sending')
        .execute();
    });

  /**
   * Makes an email with the newest version and the details of now, and says that it is being sent. The
   * transaction holds the row, so two servers never take the same one.
   */
  async function prepare(transaction: Kysely<Database>, id: string) {
    // Otherwise someone can delete the finished HTML while this reads it.
    await lockHtml(transaction, 'one');
    const row = await transaction
      .selectFrom('sentEmails')
      .selectAll()
      .where('id', '=', id)
      .where('status', '=', 'waiting')
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();
    if (!row) {
      return;
    }
    const { contactId, code, source, broadcastId } = row;
    if (broadcastId) {
      // Without a lock, or a fast broadcast would keep someone who pauses it waiting.
      const broadcast = await transaction
        .selectFrom('broadcasts')
        .select('status')
        .where('id', '=', broadcastId)
        .executeTakeFirst();
      if (broadcast?.status !== 'sending') {
        return;
      }
      // Two contacts became one since it started. Their emails can be here at the same time, so the
      // second one waits until the first one is known.
      const both = `${broadcastId} ${contactId}`;
      await sql`select pg_advisory_xact_lock(hashtextextended(${both}, 0))`.execute(transaction);
      const other = await transaction
        .selectFrom('sentEmails')
        .select('id')
        .where('contactId', '=', contactId)
        .where('broadcastId', '=', broadcastId)
        .where('status', 'in', ['sending', 'sent', 'unclear'])
        .executeTakeFirst();
      if (other) {
        await transaction.deleteFrom('sentEmails').where('id', '=', id).execute();
        return;
      }
    }
    const reader = await findReader(transaction, row);
    if ('problem' in reader) {
      return reader;
    }
    const { newest, address } = reader;
    const { kind } = newest;
    // Another broadcast can have sent them something while this one waited. Two at the same moment
    // take turns, so together they never send too many.
    const isCampaign = source.type === 'campaign';
    const most = (broadcastId || isCampaign) && kind === 'marketing' ? await limit() : undefined;
    if (most) {
      const turn = `email-limit ${contactId}`;
      await sql`select pg_advisory_xact_lock(hashtextextended(${turn}, 0))`.execute(transaction);
      if (isCampaign) {
        const until = await fullUntil(transaction, contactId, most, await timeZone(transaction));
        if (until) {
          // The campaign adds it again then, so that its days and hours count too.
          await forget(transaction, id, contactId);
          return { problem: 'enough' as const, fullUntil: until };
        }
      }
      const { rows } = await sql<{ reached: boolean }>`
        select ${reachedLimit(sql`${contactId}::uuid`, most)} as reached`.execute(transaction);
      if (rows[0]?.reached) {
        await end(id, 'held', { problem: 'enough' }, transaction);
        return { problem: 'enough' as const };
      }
    }

    const zone = await timeZone(transaction);
    const answers =
      source.type === 'form' ? await readEntryValues(transaction, source.entry, zone) : {};
    if (!answers) {
      await end(id, 'failed', { problem: 'no-entry' }, transaction);
      return { problem: 'no-entry' as const };
    }

    const email: SentEmail = {
      ...{ id, contactId, emailId: newest.emailId },
      ...{ name: newest.name, kind, version: newest.number },
      source: source.type === 'plugin' ? `plugin:${source.id}` : source.type,
      ...(broadcastId && { broadcastId }),
    };
    for (const check of checks) {
      const hold = await within(10_000, check(transaction, email));
      if (!hold) {
        continue;
      }
      await end(id, 'held', { hold }, transaction);
      return;
    }

    const { subject, replyTo = '' } = withSources(newest.content);
    const made = await findNewestHtml(transaction, newest.id);
    const line = needsLine({ ...made, kind }) ? await currentLine() : null;
    const { html, plain, htmlId } = line ? withLine(made, line) : made;
    const pieces = subject.map((part) => (part.type === 'text' ? part.text : part));
    // A link that someone fixed can have a merge tag that is not in this version.
    const fixes = await transaction
      .selectFrom('emailLinkFixes')
      .select('address')
      .where('emailId', '=', newest.emailId)
      .where('htmlId', '=', htmlId)
      .execute();
    const fixed = fixes.map(({ address }) => piecesOf(address));
    const used = [...new Set([html, plain, pieces, ...fixed].flatMap(fieldsIn))];
    const mayKnow =
      source.type !== 'form' || (await isTheirAddress(transaction, contactId, address));
    const person: Person = {
      ...(mayKnow &&
        (await readPerson(transaction, contactId, used, {
          values: withRun(plugins.values, source, timeZone),
          timeZone,
        }))),
      ...Object.fromEntries(Object.entries(answers).filter(([id]) => used.includes(id))),
      ...Object.fromEntries(
        Object.entries(row.data)
          .map(([name, value]) => [`${dataPrefix}${name}`, value] as const)
          .filter(([id]) => used.includes(id)),
      ),
      ...Object.fromEntries(
        Object.entries(linksFor(publicUrl, code)).filter(([link]) => used.includes(link)),
      ),
    };
    const { clicks, opens } = followingOf(newest.content, await following());
    const openCode =
      opens === 'totals'
        ? await newOpenCode(transaction, { emailId: email.emailId, broadcastId })
        : undefined;
    const pageCode = randomBytes(24).toString('base64url');
    const linkTo = clicks
      ? followedLink(publicUrl, code, openCode)
      : await linksToPages(transaction, pageSite, { html, plain }, { person, code: pageCode });
    const page = opens === 'off' ? html : withPixel(html, publicUrl, openCode ?? code);
    await transaction
      .updateTable('sentEmails')
      .set({
        ...{ followsClicks: clicks, opens: storedOpens(opens) },
        ...{ status: 'sending', startedAt: sql`now()`, tries: sql`tries + 1`, problem: null },
        ...{ name: newest.name, version: newest.number, htmlId, address, kind, pageCode },
        line: line && JSON.stringify(line),
        ...{ subject: JSON.stringify(subject), filled: JSON.stringify(person) },
      })
      .where('id', '=', id)
      .execute();
    return {
      ...{ email, broadcastId },
      message: {
        ...{ id, to: address, subject: fillSubject(subject, person), attachments: [] },
        html: fillHtml(page, person, linkTo),
        text: fill(plain, person, undefined, linkTo),
        ...{ sender: newest.content.sender, kind, mayTrackOpens: true as const, openCode },
        ...(replyTo.trim() && { replyTo: replyTo.trim() }),
        ...(kind === 'marketing' && {
          headers: inboxButton(unsubscribeAddress(publicUrl, code)),
        }),
      },
    };
  }

  /**
   * The version that goes out and who gets it. When it cannot or may not go to them, it ends the email
   * and gives the problem.
   */
  async function findReader(
    transaction: Kysely<Database>,
    row: Selectable<Database['sentEmails']>,
  ) {
    const { id, contactId, emailId, source } = row;
    const stop = async (problem: SendProblem) => {
      await end(id, 'failed', { problem }, transaction);
      return { problem };
    };
    const newest =
      emailId &&
      (await transaction
        .selectFrom('emailVersions')
        .innerJoin('emails', 'emails.id', 'emailId')
        .select(['emailVersions.id', 'name', 'number', 'content', 'kind'])
        .where('emailId', '=', emailId)
        .where('emails.deletedAt', 'is', null)
        .orderBy('number', 'desc')
        .limit(1)
        .executeTakeFirst());
    if (!newest) {
      return stop('no-email');
    }
    const { kind } = newest;
    const { email: own, ...state } = await transaction
      .selectFrom('contacts')
      .select(['email', 'unsubscribedAt', 'blockedAt', 'bouncedAt'])
      .where('id', '=', contactId)
      .executeTakeFirstOrThrow();
    const address = source.type === 'form' ? row.address : own;
    if (!address) {
      return stop('no-address');
    }
    // Right before it goes out, because someone can unsubscribe while it waits.
    const refusal = refusalFor(state, kind);
    if (refusal) {
      await end(id, 'held', { problem: refusal }, transaction);
      return { problem: refusal };
    }
    const list = await testListFor(transaction, row.broadcastId);
    if (list && !isTestAddress(address, list)) {
      await end(id, 'held', { problem: 'test-mode' }, transaction);
      return { problem: 'test-mode' as const };
    }
    return { newest: { ...newest, emailId }, address };
  }

  /** Takes away an email that did not go out, with what the timeline says about it. */
  async function forget(transaction: Kysely<Database>, id: string, contactId: string) {
    await dropEvents(transaction, id, contactId);
    await transaction.deleteFrom('sentEmails').where('id', '=', id).execute();
  }

  const dropEvents = (from: Kysely<Database>, id: string, contactId: string) =>
    from
      .deleteFrom('contactEvents')
      .where('contactId', '=', contactId)
      .where(
        'kind',
        'in',
        statuses.map((status) => `email.${status}`),
      )
      .where(sql<boolean>`details #>> '{email,sent}' = ${id}`)
      .execute();

  /** Lets an email wait for a next try, or gives up after a day. */
  async function later(id: string, problem: SendProblem) {
    const row = await db
      .selectFrom('sentEmails')
      .select(['tries', 'createdAt', 'status', 'broadcastId'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row) {
      return;
    }
    // One that could not be made ready did not count yet.
    const tries = row.status === 'waiting' ? row.tries + 1 : row.tries;
    const next = new Date(Date.now() + sure(pauses[Math.min(tries, pauses.length) - 1]) * 60_000);
    const isOver = row.broadcastId
      ? tries > mostTries
      : next.getTime() > row.createdAt.getTime() + longest;
    if (isOver) {
      return end(id, 'failed', { problem });
    }
    await end(id, 'waiting', { problem, tries, tryAt: next });
  }

  interface Ending {
    problem?: SendProblem;
    serviceId?: string;
    hold?: EmailHold & { plugin?: string };
    tries?: number;
    tryAt?: Date;
  }

  /** Saves how it went, and writes it in the timeline in the place of what was there about this email. */
  async function end(
    id: string,
    status: Exclude<SentStatus, 'sending'>,
    { problem, serviceId, hold, tries, tryAt }: Ending = {},
    from?: Kysely<Database>,
  ) {
    /** Saves the status, and replaces the event in the timeline by one that says how it went. */
    const save = async (transaction: Kysely<Database>) => {
      const went = status === 'sent' || status === 'unclear';
      const row = await transaction
        .updateTable('sentEmails')
        .set({ status, problem: problem ?? null, serviceId })
        .set(
          status === 'waiting' ? { tries, tryAt } : { endedAt: sql`clock_timestamp()`, data: '{}' },
        )
        // Nobody got it, so there is nothing to show again.
        .set(went ? {} : { htmlId: null, subject: null, filled: '{}' })
        .where('id', '=', id)
        // An answer that comes very late still says more than that it is not clear.
        .where('status', 'in', ['waiting', 'sending', 'unclear'])
        .returning(['contactId', 'emailId', 'name', 'version', 'source'])
        .executeTakeFirst();
      if (!row) {
        return;
      }
      const { contactId, emailId, name, version, source } = row;
      await dropEvents(transaction, id, contactId);
      const details: ContactChanges = {
        email: {
          ...{ name, sent: id },
          ...(emailId && { id: emailId }),
          ...(version !== null && { version }),
        },
        ...(problem && { problem }),
        ...(hold && { held: { text: hold.text, texts: hold.texts } }),
        // Who held it back says more than who wanted to send it.
        ...(hold?.plugin
          ? { plugin: hold.plugin }
          : source.type === 'plugin' && { plugin: source.name, why: source.why }),
        ...(source.type === 'form' && {
          form: { id: source.id, name: source.name, entry: source.entry },
        }),
        ...(source.type === 'broadcast' && { broadcast: { id: source.id } }),
        ...(source.type === 'campaign' && {
          campaign: { id: source.id, name: source.name, run: source.run },
        }),
        ...(source.type === 'broadcast' && source.app && { app: source.app }),
        ...(source.type === 'app' && { app: { id: source.id, name: source.name } }),
      };
      const sender = source.type === 'user' ? source.id : 'userId' in source ? source.userId : null;
      const userId = sender && !hold?.plugin ? await stillThere(transaction, sender) : undefined;
      await addEvent(transaction, { contactId, kind: `email.${status}`, userId, details });
    };
    await (from ? save(from) : db.transaction().execute(save));
  }

  return {
    send,
    add,
    soon,
    /** Adds a reason to hold back emails. An error in it means that the email waits. */
    holdBack: (check: Check) => void checks.push(check),
    /** Runs after an email went out. */
    whenSent: (tell: Told) => void listeners.push(tell),

    /** Ends what a server that stopped was sending. Gives how many that were. */
    async settleStuck() {
      const stuck = await db.selectFrom('sentEmails').select('id').where(isStuck).execute();
      for (const { id } of stuck) {
        await end(id, 'unclear', { problem: 'timeout' });
      }
      return stuck.length;
    },

    /**
     * Sends the next emails of those that `which` finds, a few at the same time. It gives nothing when
     * none of them can go out now.
     */
    async sendSome(
      which: Which,
      { most = 20, signal }: { most?: number; signal?: AbortSignal } = {},
    ) {
      const found = await db
        .selectFrom('sentEmails')
        .select('sentEmails.id')
        .where('sentEmails.status', '=', 'waiting')
        .where('tryAt', '<=', sql<Date>`now()`)
        .where(which)
        // An email that someone sent by itself never waits for a broadcast.
        .orderBy(sql`broadcast_id is not null`)
        .orderBy('tryAt')
        .orderBy('sentEmails.id')
        .limit(most)
        // Another server is busy with those.
        .forUpdate()
        .skipLocked()
        .execute();
      if (!found.length) {
        return;
      }
      const ids = found.map(({ id }) => id);
      const results: Attempt[] = [];
      const work = async () => {
        for (let id = ids.shift(); id; id = ids.shift()) {
          if (!(await isForTest(id))) {
            await pacer.turn(signal);
          }
          if (signal?.aborted) {
            return;
          }
          const result = await attempt(id);
          results.push(result);
          // Most of the others would only get the same answer. They get another turn.
          if (result.isServiceBusy) {
            ids.length = 0;
          }
        }
      };
      await Promise.all(Array.from({ length: atOnce }, work));
      return results;
    },
  };
}

interface Attempt {
  went: boolean;
  problem?: SendProblem;
  /** Since a campaign adds it again then, this email is gone. */
  fullUntil?: Date;
  /** The mail service takes nothing for now, whoever it is for. */
  isServiceBusy?: boolean;
  broadcastId?: string | null;
}

type Which = Expression<SqlBool>;

/** Gives inboxes such as Gmail their own button to unsubscribe. With one click it needs https. */
const inboxButton = (address: string): Record<string, string> => ({
  'List-Unsubscribe': `<${address}>`,
  ...(address.startsWith('https:') && { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }),
});

/** What someone has to change in the settings of Vocator or at the service. */
export const settingsProblems: SendProblem[] = [
  'no-service',
  'key',
  'access',
  'sender',
  'login',
  'broken',
];

/** The service cannot be reached, or takes no more for now. */
const serviceProblems: SendProblem[] = ['offline', 'limit', 'unreachable', 'timeout', 'tls'];

const stillThere = async (db: Kysely<Database>, id: string) =>
  (await db.selectFrom('users').select('id').where('id', '=', id).executeTakeFirst())?.id;
