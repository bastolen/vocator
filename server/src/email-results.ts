import { Router } from 'express';
import { sql, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { BounceReason, Database, PluginContext } from '@vocator/plugin-kit/server';

import { titleOf } from './contacts.ts';
import { linkName, linksIn } from './email-render.ts';
import { noEmail, liveEmailId } from './emails.ts';
import type { Finished } from './finished-html.ts';
import type { SentStatus } from './sending.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid() });
const Which = z.object({ broadcast: z.uuid().optional() });
const Period = Which.extend({ days: z.enum(['7', '30', 'all']).default('30') });
const Filter = Which.extend({
  only: z
    .enum(['arrived', 'clicked', 'opened', 'unsubscribed', 'bounced', 'spam', 'failed', 'test'])
    .optional(),
  /** A longer list is always the whole list, so nobody is in it twice after a change. */
  limit: z.coerce.number().int().min(1).max(10_000).default(25),
});

/** They did not go out. An address that was refused right away counts as a bounce. */
const notSent = sql<SqlBool>`(
  sent_emails.status in ('failed', 'held') and sent_emails.bounced_at is null
  and sent_emails.problem is distinct from 'test-mode'
)`;
const wasTest = sql<SqlBool>`sent_emails.problem = 'test-mode'`;
/** Emails that went out, as far as Vocator knows. */
const went = sql<SqlBool>`sent_emails.status in ('sent', 'unclear')`;
const wasClicked = sql<SqlBool>`exists (
  select from email_clicks where sent_id = sent_emails.id and not automatic
)`;

/** An inbox can take an email and send it back later, and then it did not arrive after all. */
const hasArrived = sql<SqlBool>`(
  sent_emails.arrived_at is not null and sent_emails.bounced_at is null
)`;

const choices = {
  arrived: hasArrived,
  clicked: wasClicked,
  opened: sql<SqlBool>`opened_at is not null`,
  unsubscribed: sql<SqlBool>`sent_emails.unsubscribed_at is not null`,
  bounced: sql<SqlBool>`sent_emails.bounced_at is not null`,
  spam: sql<SqlBool>`spam_at is not null`,
  failed: notSent,
  test: wasTest,
};

export interface EmailNumbers {
  sent: number;
  /** They did not go out, or something held them back. */
  failed: number;
  /** Test mode held them back. */
  test: number;
  /** Emails that went to one person, so not with a broadcast. */
  single: number;
  clicked: number;
  /** In how many of them clicks count, and opens. */
  followsClicks: number;
  followsOpens: number;
  /** Whether Vocator knows who opened it, for at least one person. */
  opensOfPeople: boolean;
  opened: number;
  unsubscribed: number;
  /** Empty when the mail service does not tell it. */
  arrived: number | null;
  bounced: number;
  spam: number;
  /** Clicks of programs that check links. They are in none of the other numbers. */
  automatic: number;
}

export interface EmailPoint {
  /** The start of the hour, day or week. */
  at: string;
  opened: number;
  /** People who clicked for the first time. */
  clicked: number;
}

export interface EmailLink {
  /** The address that it opens now, with the merge tags still in it. */
  now: string;
  /** Someone who opened more than one address counts once. */
  people: number;
  clicks: number;
  /** Whether clicks count in at least one of the emails with this link. */
  counted: boolean;
  /** Each address that it had, after someone fixed it. The one of now comes first. */
  addresses: { address: string; people: number; clicks: number }[];
}

export interface EmailResults {
  numbers: EmailNumbers;
  unit: 'hour' | 'day' | 'week';
  timeZone: string;
  points: EmailPoint[];
  links: EmailLink[];
}

export interface EmailPerson {
  id: string;
  contactId: string;
  contact: string;
  /** What this person got, for the page of their contact. */
  at: Date;
  status: SentStatus;
  problem: string | null;
  openedAt: Date | null;
  clickedAt: Date | null;
  unsubscribedAt: Date | null;
  bouncedAt: Date | null;
  bounceReason: BounceReason | null;
  spamAt: Date | null;
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  timeZone: () => Promise<string>;
}

/** What people did with an email, at `/auth/api/emails/<id>/results`. */
export function emailResultsRouter({ db, allow, timeZone }: Options) {
  const router = Router();

  router.get('/:id/results', allow('emails.view'), async ({ params, query }, response) => {
    const { id } = Id.parse(params);
    const { broadcast, days } = Period.parse(query);
    const email = await db
      .selectFrom('emails')
      .select('id')
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!email) {
      throw noEmail();
    }
    const zone = await timeZone();
    const which = { email: id, broadcast };
    const [numbers, graph, links] = await Promise.all([
      count(db, which),
      draw(db, which, { days: days === 'all' ? undefined : Number(days), timeZone: zone }),
      listLinks(db, which),
    ]);
    response.json({ numbers, ...graph, timeZone: zone, links } satisfies EmailResults);
  });

  router.get(
    '/:id/results/people',
    allow('emails.view'),
    allow('contacts.view'),
    async ({ user, params, query }, response) => {
      const { id } = Id.parse(params);
      const { broadcast, only, limit } = Filter.parse(query);
      const rows = await db
        .selectFrom('sentEmails')
        .innerJoin('contacts', 'contacts.id', 'contactId')
        .select(['sentEmails.id', 'contactId', 'status', 'problem', 'openedAt'])
        .select(['sentEmails.unsubscribedAt', 'endedAt', 'sentEmails.bouncedAt', 'spamAt'])
        .select(sql<BounceReason | null>`bounce ->> 'reason'`.as('bounceReason'))
        .select(['firstName', 'lastName', 'email', 'externalId'])
        .select((row) =>
          row
            .selectFrom('emailClicks')
            .select((click) => click.fn.min('at').as('at'))
            .whereRef('sentId', '=', 'sentEmails.id')
            .where('automatic', '=', false)
            .as('clickedAt'),
        )
        .where(isOf({ email: id, broadcast }))
        .where(liveEmailId('sentEmails.emailId'), 'is not', null)
        .where('endedAt', 'is not', null)
        .where(user.reach('contacts.view', 'contacts.ownerId'))
        .$if(only !== undefined, (all) => all.where(choices[sure(only)]))
        .orderBy('endedAt', 'desc')
        .orderBy('sentEmails.id', 'desc')
        // One more than fits, to know whether there are others.
        .limit(limit + 1)
        .execute();
      const people = rows.slice(0, limit).map((row): EmailPerson => {
        const { firstName, lastName, email, externalId, endedAt, ...rest } = row;
        const contact = titleOf({ firstName, lastName, email, externalId });
        return { ...rest, contact, at: sure(endedAt) };
      });
      response.json({ people, more: rows.length > limit });
    },
  );

  return router;
}

interface Which {
  email: string;
  broadcast?: string;
}

const isOf = ({ email, broadcast }: Which) =>
  broadcast
    ? sql<SqlBool>`(sent_emails.email_id = ${email} and sent_emails.broadcast_id = ${broadcast})`
    : sql<SqlBool>`sent_emails.email_id = ${email}`;
const isOpenOf = ({ email, broadcast }: Which) =>
  broadcast
    ? sql<SqlBool>`(email_id = ${email} and broadcast_id = ${broadcast})`
    : sql<SqlBool>`email_id = ${email}`;

async function count(db: Kysely<Database>, which: Which): Promise<EmailNumbers> {
  const { rows } = await sql<Omit<EmailNumbers, 'opened'>>`
    select
      (count(*) filter (where ${went}))::int as sent,
      (count(*) filter (where ${notSent}))::int as failed,
      (count(*) filter (where ${wasTest}))::int as test,
      (count(*) filter (where ${went} and broadcast_id is null))::int as single,
      (count(*) filter (where ${went} and follows_clicks))::int as follows_clicks,
      (count(*) filter (where ${went} and opens is not null))::int as follows_opens,
      coalesce(bool_or(opens = 'person'), false) as opens_of_people,
      (count(*) filter (where unsubscribed_at is not null))::int as unsubscribed,
      case when count(arrived_at) > 0
        then (count(*) filter (where ${hasArrived}))::int end as arrived,
      count(bounced_at)::int as bounced,
      count(spam_at)::int as spam,
      (count(*) filter (where clicks.people > 0))::int as clicked,
      coalesce(sum(clicks.automatic), 0)::int as automatic
    from sent_emails
    left join (
      select sent_id, count(*) filter (where not automatic) as people,
        count(*) filter (where automatic) as automatic
      from email_clicks join sent_emails on sent_emails.id = sent_id
      where ${isOf(which)} group by sent_id
    ) clicks on clicks.sent_id = sent_emails.id
    where ${isOf(which)}`.execute(db);
  const { opened } = await db
    .selectFrom('emailOpens')
    .select(sql<number>`coalesce(sum(opens), 0)::int`.as('opened'))
    .where(isOpenOf(which))
    .executeTakeFirstOrThrow();
  return { ...sure(rows[0]), opened };
}

/** The numbers of the results for another system. What Vocator does not count is empty, and not 0. */
export async function countTotals(db: Kysely<Database>, which: Which) {
  const { followsOpens, followsClicks, ...numbers } = await count(db, which);
  const { sent, arrived, opened, clicked, bounced, spam, unsubscribed } = numbers;
  return {
    ...{ sent, arrived, bounced, spam, unsubscribed },
    opened: followsOpens ? opened : null,
    clicked: followsClicks ? clicked : null,
  };
}

/** Every hour of the first two days, then every day, and every week for a long time. */
async function draw(
  db: Kysely<Database>,
  which: Which,
  { days, timeZone }: { days?: number; timeZone: string },
): Promise<Pick<EmailResults, 'unit' | 'points'>> {
  const { rows: starts } = await sql<{ from: Date | null; hours: number }>`
    select "from", extract(epoch from now() - "from")::float8 / 3600 as hours from (
      -- Without anything sent there is no start, but greatest() would skip that.
      select case when count(*) > 0 then greatest(
        min(started_at), ${days ?? null}::int * interval '-1 day' + now()
      ) end as "from"
      from sent_emails where ${isOf(which)} and ${went}
    ) start`.execute(db);
  const { from, hours } = sure(starts[0]);
  if (!from) {
    return { unit: 'day', points: [] };
  }
  const unit = hours <= 48 ? 'hour' : hours <= 120 * 24 ? 'day' : 'week';
  const start = sql`date_trunc(${unit}, ${from}::timestamptz, ${timeZone})`;
  const { rows: points } = await sql<EmailPoint>`
    with first_clicks as (
      select min(email_clicks.at) as at
      from email_clicks join sent_emails on sent_emails.id = sent_id
      where ${isOf(which)} and not automatic group by sent_id
    )
    select moment as at, coalesce(opened, 0)::int as opened, coalesce(clicked, 0)::int as clicked
    from generate_series(${start}, now(), ${`1 ${unit}`}::interval, ${timeZone}) moment
    left join (
      select date_trunc(${unit}, hour, ${timeZone}) as moment, sum(opens) as opened
      from email_opens where ${isOpenOf(which)} group by 1
    ) opens using (moment)
    left join (
      select date_trunc(${unit}, at, ${timeZone}) as moment, count(*) as clicked
      from first_clicks group by 1
    ) clicks using (moment)
    order by moment`.execute(db);
  return { unit, points };
}

/** Every link in what went out, with the most clicked one first. The same address is there once. */
async function listLinks(db: Kysely<Database>, which: Which): Promise<EmailLink[]> {
  const { rows: made } = await sql<Finished & { id: string; followed: boolean }>`
    select email_html.id, html, plain, bool_or(follows_clicks) as followed
    from sent_emails join email_html on email_html.id = html_id
    where ${isOf(which)} and ${went} group by email_html.id order by email_html.id desc`.execute(
    db,
  );
  const fixes = await db
    .selectFrom('emailLinkFixes')
    .select(['htmlId', 'number', 'address'])
    .where('emailId', '=', which.email)
    .execute();
  const { rows: clicked } = await sql<Clicked>`
    select now, opened, count(distinct sent_id)::int as people, count(*)::int as clicks
    from (
      select sent_id, coalesce(fix.address, email_clicks.link) as now,
        coalesce(opened, email_clicks.link) as opened
      from email_clicks join sent_emails on sent_emails.id = sent_id
      left join email_link_fixes fix on fix.email_id = sent_emails.email_id
        and fix.html_id = sent_emails.html_id and fix.number = email_clicks.number
      where ${isOf(which)} and not automatic
    ) clicks
    group by grouping sets ((now), (now, opened))
    order by people desc, clicks desc`.execute(db);

  const links = new Map<string, EmailLink & { written: Set<string> }>();
  const add = (now: string, counted: boolean) => {
    const known = links.get(now) ?? {
      ...{ now, people: 0, clicks: 0, counted: false, addresses: [], written: new Set() },
    };
    const next = { ...known, counted: known.counted || counted };
    links.set(now, next);
    return next;
  };
  for (const { id, followed, ...html } of made) {
    const fixed = new Map(
      fixes.filter(({ htmlId }) => htmlId === id).map(({ number, address }) => [number, address]),
    );
    for (const found of linksIn(html)) {
      const link = linkName(found);
      add(fixed.get(found.number) ?? link, followed).written.add(link);
    }
  }
  for (const { now, opened, people, clicks } of clicked) {
    const row = add(now, true);
    if (opened === null) {
      Object.assign(row, { people, clicks });
    } else {
      row.addresses.push({ address: opened, people, clicks });
    }
  }
  return [...links.values()]
    .map(({ written, ...link }) => ({ ...link, addresses: withOld(link, written) }))
    .toSorted((one, other) => other.people - one.people || other.clicks - one.clicks);
}
interface Clicked {
  now: string;
  /** Empty in the row with the total. */
  opened: string | null;
  people: number;
  clicks: number;
}

/**
 * The address of now first, and then the old ones. After a fix, the old one is there too when nobody
 * opened it, but not any more after the way back. The last one of `written` was the first in the email.
 */
function withOld({ now, addresses }: Pick<EmailLink, 'now' | 'addresses'>, written: Set<string>) {
  const zero = { people: 0, clicks: 0 };
  const find = (address: string) =>
    addresses.find((one) => one.address === address) ?? { address, ...zero };
  const others = addresses.filter(({ address }) => address !== now);
  const unopened =
    [...written].at(-1) === now
      ? []
      : [...written].filter(
          (link) => link !== now && !others.some(({ address }) => address === link),
        );
  const all = [find(now), ...others, ...unopened.map(find)];
  return all.length > 1 ? all : [];
}
