import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

import { Router, type Request, type Response } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';

import type { ClickedEmail, Database, MailReport } from '@vocator/plugin-kit/server';

import { addEvent, type ContactChanges } from './contact-events.ts';
import { contactWasActive } from './contacts.ts';
import type { Devices } from './devices.ts';
import { usualPatience, type OpensWay } from './email-following.ts';
import {
  addressOf,
  escape,
  linkName,
  linksIn,
  piecesOf,
  type Pieces,
  type WebLink,
} from './email-render.ts';
import type { Finished } from './finished-html.ts';
import { pixelHeaders, redirectHeaders } from './headers.ts';
import type { PageSite } from './page-site.ts';
import { isBrowserName, isPerson } from './page-views.ts';
import { isCode, toPersonalPage } from './personal-pages.ts';
import type { Happened, ScoreRules } from './score-rules.ts';
import { readOpened } from './sent-values.ts';
import { drawPage, languageOf } from './small-page.ts';
import { beforeEnd } from './unsubscribe-line.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Every click on a link in an email to a contact. */
    emailClicks: {
      id: Generated<string>;
      sentId: string;
      number: number;
      link: string;
      at: Generated<Date>;
      automatic: Generated<boolean>;
      deviceId: string | null;
      /** The address that it opened, when someone fixed the link before. */
      opened: string | null;
    };
    /** How many people opened an email for the first time, for every hour. */
    emailOpens: { emailId: string; broadcastId: string | null; hour: Date; opens: number };
    /** Emails that nobody opened yet, without who got them. */
    emailOpenCodes: {
      code: string;
      emailId: string;
      broadcastId: string | null;
      day: Generated<string>;
    };
  }
}

/** Clicks on other links in this time say that a program goes through all of them. */
const together = 5;
const manyLinks = 3;
/** Someone reads an email before they click, but a scanner looks at it when it arrives. */
const early = 30;
/** A click on the same link so soon after the last one is the same click. */
const double = 3;
/** Whoever has the address of a link can open it as often as they like. */
const mostClicks = 200;
/** After so many days, an open does not count any more. */
const keepCodes = 90;

const site = (publicUrl: string) => publicUrl.replace(/\/+$/, '');

/** Gives the links in an email that goes through Vocator their address. */
export const followedLink =
  (publicUrl: string, code: string, openCode?: string) =>
  ({ number }: Pick<WebLink, 'number'>) =>
    `${site(publicUrl)}/r/${code}/${number}${openCode ? `?o=${openCode}` : ''}`;

/** Adds the picture that says that someone opened the email. */
export const withPixel = (html: Pieces, publicUrl: string, code: string) =>
  beforeEnd(html, [
    `<img src="${escape(`${site(publicUrl)}/r/${code}.gif`)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`,
  ]);

/** Makes the code for an email whose opens only count in the totals. Nothing says who gets it. */
export async function newOpenCode(
  db: Kysely<Database>,
  email: { emailId: string; broadcastId: string | null },
) {
  const code = randomBytes(24).toString('base64url');
  await db
    .insertInto('emailOpenCodes')
    .values({ ...email, code })
    .execute();
  return code;
}

export const forgetOpenCodes = (db: Kysely<Database>) =>
  db
    .deleteFrom('emailOpenCodes')
    .where('day', '<', sql<string>`current_date - ${keepCodes}::int`)
    .execute();

interface Options {
  db: Kysely<Database>;
  pageSite: PageSite;
  /** Whether a colleague asks for it. What they click does not count. */
  isColleague: (request: Request, response: Response) => Promise<boolean>;
  devices: Devices;
  /** Adds a code to the address of a website with the script, so it can say who came. */
  forLink: (address: string, person: { contactId: string; sentId: string }) => Promise<string>;
  scores: ScoreRules;
  patience?: number;
}

interface Clicked {
  id: string;
  number: number;
  link: string;
  /** The address that a colleague gave the link. */
  fixed?: string;
}

type Told = (click: ClickedEmail) => Promise<unknown>;

/**
 * Counts who clicks and opens. The links in an email go to `/r/<code>/<number>`, and the picture for
 * opens is at `/r/<code>.gif`. Only when Vocator follows them per person, it stores the device.
 */
export function createEmailClicks({
  db,
  pageSite,
  isColleague,
  devices,
  forLink,
  scores,
  patience = usualPatience,
}: Options) {
  const listeners: Told[] = [];
  const router = Router();

  router.get('/:file', async (request, response, next) => {
    const code = request.params.file.match(/^(.+)\.gif$/)?.[1];
    if (!isCode(code)) {
      return next();
    }
    // The same for every code, so nobody finds out which ones there are.
    response.set(pixelHeaders).type('gif').send(emptyPicture);
    if (!isPerson(request)) {
      return;
    }
    await quietly(() => opened(code, request));
  });

  router.get('/:code/:number', async (request, response) => {
    const { code, number } = request.params;
    response.set(redirectHeaders);
    const isComplete = isCode(code) && /^\d{1,5}$/.test(number);
    const found = isComplete ? await find(code, Number(number)) : undefined;
    if (!found) {
      return void response
        .status(404)
        .type('html')
        .send(drawPage(languageOf(request), 'no-link'));
    }
    const isOwn = await isColleague(request, response).catch(() => false);
    const isFollowed = found.followsClicks && !isOwn && isPerson(request);
    const { address, contactId, id: sentId } = found;
    // Without the code, the link still has to work.
    const target = isFollowed
      ? await forLink(address, { contactId, sentId }).catch((error) => {
          console.error('Vocator could not add who clicked to a link.', error);
          return address;
        })
      : address;
    response.redirect(302, target);
    // After the answer, so nobody waits for it and a mistake does not keep them from the page.
    if (isOwn || !found.followsClicks) {
      return;
    }
    await quietly(() => clicked(found, request));
  });

  /**
   * The link in what this person got. Only an address that is in the email comes out, or the one that a
   * colleague put in its place.
   */
  async function find(code: string, number: number) {
    const row = await db
      .selectFrom('sentEmails')
      .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
      .leftJoin('emailLinkFixes as fix', (join) =>
        join
          .onRef('fix.emailId', '=', 'sentEmails.emailId')
          .onRef('fix.htmlId', '=', 'emailHtml.id')
          .on('fix.number', '=', number),
      )
      .select(['sentEmails.id', 'followsClicks', 'filled', 'html', 'plain', 'pageCode'])
      .select(['contactId', 'fix.address as fixed'])
      .where('code', '=', code)
      .executeTakeFirst();
    const link = row && linksIn(row).find((link) => link.number === number);
    if (!link) {
      return;
    }
    const { fixed } = row;
    const now = fixed === null ? link : { ...link, address: piecesOf(fixed) };
    const written = addressOf(now, row.filled);
    if (!URL.canParse(written)) {
      return;
    }
    const address = await toPersonalPage(db, pageSite, written, row.pageCode);
    const { id, followsClicks, contactId } = row;
    return {
      ...{ id, followsClicks, contactId, number, address, link: linkName(link) },
      ...(fixed !== null && { fixed }),
    };
  }

  async function clicked({ id: sentId, number, link, fixed }: Clicked, request: Request) {
    const isProgram = !isPerson(request);
    const click = await db.transaction().execute(async (transaction) => {
      // Clicks on the same email wait for each other, so they always see the ones before.
      const sent = await transaction
        .selectFrom('sentEmails')
        .select('contactId')
        .select(sql<boolean>`started_at > now() - ${early} * interval '1 second'`.as('isEarly'))
        .where('id', '=', sentId)
        .forUpdate()
        .executeTakeFirst();
      if (!sent) {
        return;
      }
      const before = await transaction
        .selectFrom('emailClicks')
        .select(['id', 'number', 'automatic', 'deviceId'])
        .select(sql<number>`extract(epoch from clock_timestamp() - at)::float8`.as('ago'))
        .where('sentId', '=', sentId)
        .orderBy('at', 'desc')
        .limit(mostClicks)
        .execute();
      if (before.length >= mostClicks) {
        return;
      }
      const recent = before.filter(({ ago }) => ago < together);
      const links = new Set([number, ...recent.map(({ number }) => number)]).size;
      const automatic =
        isProgram ||
        recent.some((click) => click.automatic) ||
        links >= manyLinks ||
        // Each of these alone can be a person.
        (links > 1 && sent.isEarly);
      const isSame = recent.some(
        (click) => click.number === number && click.automatic === automatic && click.ago < double,
      );
      if (isSame) {
        return;
      }
      const device = automatic
        ? undefined
        : await devices.save(transaction, sent.contactId, request);
      const { id } = await transaction
        .insertInto('emailClicks')
        .values({
          ...{ sentId, number, link, automatic, deviceId: device, opened: fixed },
          at: sql`clock_timestamp()`,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (!automatic) {
        await tellTimeline(transaction, sentId, { click: { id, link: fixed ?? link }, device });
        return id;
      }
      // The ones just before it were the same program.
      const people = recent.filter((click) => !click.automatic);
      const wrong = people.map(({ id }) => id);
      if (wrong.length) {
        await transaction
          .updateTable('emailClicks')
          .set({ automatic: true })
          .where('id', 'in', wrong)
          .execute();
        const wrongDevices = people.flatMap(({ deviceId }) => deviceId ?? []);
        await transaction
          .deleteFrom('contactDevices')
          .where((is) => is('id', '=', is.fn.any(is.val(wrongDevices))))
          .execute();
        await eventsOf(transaction, sentId)
          .where(sql<boolean>`details #>> '{click,id}' = any(${wrong}::text[])`)
          .execute();
      }
      await tellAutomatic(transaction, sentId);
    });
    if (!click) {
      return;
    }
    // Later clicks can still show that it was a program.
    await wait(patience, undefined, { ref: false });
    await settle(click, request.query.o);
  }

  /** What follows from a click of a person: they opened the email, and they are active. */
  async function settle(clickId: string, openCode: unknown) {
    const click = await db
      .selectFrom('emailClicks')
      .innerJoin('sentEmails', 'sentEmails.id', 'sentId')
      .select(['sentId', 'contactId', 'emailId', 'name', 'version', 'broadcastId', 'at', 'link'])
      .select(['opened', 'kind'])
      .where('emailClicks.id', '=', clickId)
      .where('automatic', '=', false)
      .executeTakeFirst();
    if (!click) {
      return;
    }
    const { sentId, contactId, emailId, name, version, broadcastId, at, link, opened, kind } =
      click;
    if (isCode(openCode)) {
      await openedInTotals(openCode);
    }
    await db.transaction().execute(async (transaction) => {
      const isOpened = !isCode(openCode) && (await openedByPerson(transaction, { id: sentId }));
      const which = whichEmail({ emailId, kind });
      const happened: Happened[] = [
        ...(isOpened ? [{ kind: 'email:opened', values: which }] : []),
        {
          kind: 'email:clicked',
          values: { ...which, link: [link, ...(opened === null ? [] : [opened])] },
        },
      ];
      await scores.give(transaction, contactId, happened, {
        ...{ kind: 'email.clicked', about: ['click', 'id'], id: clickId },
      });
    });
    await contactWasActive(db, contactId, at);
    // As with everything that plugins hear about, without what is sensitive.
    const openedBy = await readOpened(db, [{ sent: sentId, link: opened ?? link }], {
      may: (permission) => permission !== 'contacts.sensitive',
    });
    const address = openedBy({ sent: sentId, link: opened ?? link }) ?? opened;
    const told: ClickedEmail = {
      ...{ id: sentId, contactId, emailId, name, version, link, at },
      ...(broadcastId && { broadcastId }),
      ...(address !== null && { opened: address }),
    };
    for (const tell of listeners) {
      await tell(told).catch((error) => console.error('Something after a click failed.', error));
    }
  }

  /** The two kinds of codes look the same, and only one of them exists. */
  const opened = async (code: string, request: Request) =>
    (await openedInTotals(code)) ||
    (await db
      .transaction()
      .execute((transaction) => openedByPerson(transaction, { code }, { request })));

  const openedInTotals = (code: string, at?: Date) =>
    db.transaction().execute(async (transaction) => {
      const open = await transaction
        .deleteFrom('emailOpenCodes')
        .where('code', '=', code)
        .returning(['emailId', 'broadcastId'])
        .executeTakeFirst();
      if (open) {
        await countOpen(transaction, open, at);
      }
      return Boolean(open);
    });

  /**
   * Only the first time counts, and it says whether it was. Without `seen` it was a click, which says so
   * in the timeline itself.
   */
  async function openedByPerson(
    db: Kysely<Database>,
    which: { id: string } | { code: string } | { serviceId: string },
    seen?: { request: Request } | { at?: Date; reportedBy: ContactChanges['reportedBy'] },
  ) {
    const at = seen && 'at' in seen ? seen.at : undefined;
    const open = await db
      .updateTable('sentEmails')
      .set({ openedAt: past(at) })
      .where((is) => is.and(which))
      .where('opens', '=', 'person')
      .where('openedAt', 'is', null)
      .returning(['id', 'emailId', 'broadcastId', 'contactId', 'kind'])
      .executeTakeFirst();
    if (!open) {
      return false;
    }
    const { id, emailId, contactId } = open;
    if (emailId) {
      await countOpen(db, { ...open, emailId }, at);
    }
    if (seen) {
      const how =
        'request' in seen
          ? { device: await devices.save(db, contactId, seen.request) }
          : { reportedBy: seen.reportedBy };
      const line = await tellTimeline(db, id, how, { kind: 'email.opened', at });
      await scores.give(
        db,
        contactId,
        [{ kind: 'email:opened', values: whichEmail(open), at }],
        line,
      );
    }
    return true;
  }

  /**
   * An open that the mail service saw, for when the picture of Vocator was not loaded. With a code it
   * only counts in the totals, and then nothing may say who it was. So `serviceId` is not used.
   */
  async function reported(
    { code, at, userAgent }: Omit<Extract<MailReport, { kind: 'opened' }>, 'id' | 'kind'>,
    serviceId: string,
    reportedBy: ContactChanges['reportedBy'],
  ) {
    if (userAgent !== undefined && !isBrowserName(userAgent)) {
      return;
    }
    if (code !== undefined) {
      return void (isCode(code) && (await openedInTotals(code, at)));
    }
    await db
      .transaction()
      .execute((transaction) => openedByPerson(transaction, { serviceId }, { at, reportedBy }));
  }

  return {
    router,
    reported,
    /** Runs after a person clicked a link. */
    whenClicked: (tell: Told) => void listeners.push(tell),
  };
}

/** Every address in an email once, as clicks on it are stored. */
export const linkNames = (made: Finished) => [...new Set(linksIn(made).map(linkName))];

/** A clock that is wrong cannot put something in the future. */
const past = (at?: Date) => sql<Date>`least(${at ?? null}::timestamptz, now())`;

const countOpen = (
  db: Kysely<Database>,
  { emailId, broadcastId }: { emailId: string; broadcastId: string | null },
  at?: Date,
) =>
  db
    .insertInto('emailOpens')
    .values({ emailId, broadcastId, hour: sql`date_trunc('hour', ${past(at)})`, opens: 1 })
    .onConflict((row) =>
      row
        .columns(['emailId', 'broadcastId', 'hour'])
        .doUpdateSet({ opens: sql`email_opens.opens + 1` }),
    )
    .execute();

async function tellTimeline(
  db: Kysely<Database>,
  sentId: string,
  more: Pick<ContactChanges, 'click' | 'automatic' | 'device' | 'reportedBy'>,
  { kind = 'email.clicked', at }: { kind?: 'email.clicked' | 'email.opened'; at?: Date } = {},
) {
  const { contactId, emailId, name, version, broadcastId } = await db
    .selectFrom('sentEmails')
    .select(['contactId', 'emailId', 'name', 'version', 'broadcastId'])
    .where('id', '=', sentId)
    .executeTakeFirstOrThrow();
  const details: ContactChanges = {
    email: {
      ...{ name, sent: sentId },
      ...(emailId && { id: emailId }),
      ...(version !== null && { version }),
    },
    ...(broadcastId && { broadcast: { id: broadcastId } }),
    ...more,
  };
  return addEvent(db, { contactId, kind, at, details });
}

/** What a rule of a score can choose about an email. Those from before there were kinds were all marketing. */
const whichEmail = ({ emailId, kind }: { emailId: string | null; kind: string | null }) => ({
  email: [...(emailId ? [emailId] : []), kind ?? 'marketing'],
});

const eventsOf = (db: Kysely<Database>, sentId: string) =>
  db
    .deleteFrom('contactEvents')
    .where('kind', '=', 'email.clicked')
    .where('contactId', '=', (row) =>
      row.selectFrom('sentEmails').select('contactId').where('id', '=', sentId),
    )
    .where(sql<boolean>`details #>> '{email,sent}' = ${sentId}`);

/** One line for all of them, because a scanner clicks every link. */
async function tellAutomatic(db: Kysely<Database>, sentId: string) {
  await eventsOf(db, sentId)
    .where(sql<boolean>`details ? 'automatic'`)
    .execute();
  const { automatic } = await db
    .selectFrom('emailClicks')
    .select(sql<number>`count(*)::int`.as('automatic'))
    .where('sentId', '=', sentId)
    .where('automatic', '=', true)
    .executeTakeFirstOrThrow();
  await tellTimeline(db, sentId, { automatic });
}

/** The answer is already gone, so an error can only go in the log. */
async function quietly(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    console.error('Vocator could not count a click or an open.', error);
  }
}

/** One transparent dot. */
const emptyPicture = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

/** How the opens of one email count, for the row of what someone got. */
export const storedOpens = (way: OpensWay) => (way === 'off' ? null : way);
