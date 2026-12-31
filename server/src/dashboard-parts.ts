import { sql, type Kysely, type SqlBool } from 'kysely';

import type { AttentionRow, Database } from '@vocator/plugin-kit/server';

import { isKept } from './anonymous-contacts.ts';
import { daysToRestore } from './bin.ts';
import { pauseClosed } from './broadcast-people.ts';
import { readCommands } from './commands-routes.ts';
import type { CommandName } from './commands.ts';
import { readFields } from './contact-fields.ts';
import { titleOf } from './contacts.ts';
import { mostRows, type LoadTools, type Source } from './dashboard.ts';
import type { DomainCheck } from './domain-check.ts';
import { hiddenReasons } from './duplicates-routes.ts';
import { findProblems } from './email-content.ts';
import { findPluginProblems } from './email-render.ts';
import { liveEmailId } from './emails.ts';
import { fewRows } from './import-work.ts';
import { listImports } from './imports.ts';
import { readKnown } from './merge-sources.ts';
import { isOpen, retryDays } from './open-actions.ts';
import type { Maker } from './plugin-blocks.ts';
import type { ActivityKind, Plugin } from './plugins.ts';
import { sure } from './sure.ts';
import { dayIn, startOfDay } from './time-zone.ts';

/** How many days the graph and the change of a segment go back, with today. */
const days = 30;

export interface NewContacts {
  /** From old to new, such as 2027-01-14. */
  days: { day: string; contacts: number }[];
  /** Imports are not in the numbers, because one can be larger than everything else together. */
  imports: { day: string; contacts: number }[];
  timeZone: string;
  /** Whether there is a contact at all, also an older one or one of an import. */
  some: boolean;
}

/** What went out to segments, for every day that something did. */
export interface DashboardSends {
  days: { day: string; emails: number }[];
}

export interface DashboardCampaign {
  id: string;
  name: string;
  isPaused: boolean;
  runsNow: number;
  /** How many started in the last 30 days. */
  started: number;
}

export interface DashboardSegment {
  id: string;
  name: string;
  people: number;
  /** Empty until the command `segment:update` counted it. */
  updatedAt: string | null;
  /** How many people were in it at the end of each day. The first days are empty for a new one. */
  points: { day: string; people: number | null }[];
}

export type DashboardImport = Awaited<ReturnType<typeof listImports>>[number];

export interface DashboardActivity {
  id: string;
  at: string;
  kind: string;
  userName: string | null;
  subjectName: string | null;
  details: Record<string, unknown>;
  /** What a plugin says about its own kind. */
  words: Pick<ActivityKind, 'sentence' | 'sentences'> | null;
}

/** The views of websites and landing pages together, without who looked. */
export interface DashboardViews {
  days: { day: string; views: number }[];
  /** The most viewed ones in these days. */
  pages: {
    id: string;
    /** Empty for a landing page. */
    website: string | null;
    address: string;
    title: string;
    views: number;
  }[];
}

export interface DashboardEntry {
  id: string;
  at: string;
  form: { id: string; name: string };
  /** Empty without a contact, and for who may not see that contact. */
  contact: string | null;
}

/** The days that the dashboard is about. */
function lastDays(timeZone: string) {
  const today = Temporal.PlainDate.from(dayIn(timeZone, new Date()));
  return Array.from({ length: days }, (_, index) =>
    today.subtract({ days: days - 1 - index }).toString(),
  );
}

async function newContacts({ db, reach, timeZone }: LoadTools): Promise<NewContacts> {
  const all = lastDays(timeZone);
  const from = startOfDay(timeZone, sure(all[0]));
  const day = (column: string) =>
    sql<string>`to_char(${sql.ref(column)} at time zone ${timeZone}, 'YYYY-MM-DD')`;
  const counts = await db
    .selectFrom('contacts')
    .select(day('createdAt').as('day'))
    .select(sql<number>`count(*)::int`.as('contacts'))
    // The index `contacts_new` has these three, so older contacts and imports cost nothing.
    .where('known', '=', true)
    .where('importId', 'is', null)
    .where('createdAt', '>=', from)
    .where(reach('contacts.view', 'contacts.ownerId'))
    .groupBy(sql`1`)
    .execute();
  // Someone who only sees their own contacts, also owns the ones that they import.
  const imports = await db
    .selectFrom('contactImports')
    .select(day('startedAt').as('day'))
    .select(sql<number>`sum((result ->> 'added')::int)::int`.as('contacts'))
    .where('startedAt', '>=', from)
    .where(sql<SqlBool>`(result ->> 'added')::int > 0`)
    .where(reach('contacts.view', 'contactImports.userId'))
    .groupBy(sql`1`)
    .orderBy(sql`1`)
    .execute();
  const some = await db
    .selectFrom('contacts')
    .select('id')
    .where('known', '=', true)
    .where(reach('contacts.view', 'contacts.ownerId'))
    .limit(1)
    .executeTakeFirst();
  const byDay = new Map(counts.map(({ day, contacts }) => [day, contacts]));
  return {
    days: all.map((day) => ({ day, contacts: byDay.get(day) ?? 0 })),
    imports: imports.filter(({ day }) => all.includes(day)),
    ...{ timeZone, some: Boolean(some) },
  };
}

/** For next to the new contacts, because an email can explain why people come. */
async function sends({ db, timeZone }: LoadTools): Promise<DashboardSends> {
  const all = lastDays(timeZone);
  const days = await db
    .selectFrom('sentEmails')
    .innerJoin('broadcasts', 'broadcasts.id', 'broadcastId')
    .select(
      sql<string>`to_char(broadcasts.started_at at time zone ${timeZone}, 'YYYY-MM-DD')`.as('day'),
    )
    .select(sql<number>`count(*)::int`.as('emails'))
    .where('broadcasts.startedAt', '>=', startOfDay(timeZone, sure(all[0])))
    .where('sentEmails.status', 'in', ['sent', 'unclear'])
    .groupBy(sql`1`)
    .orderBy(sql`1`)
    .execute();
  return { days: days.filter(({ day }) => all.includes(day)) };
}

async function views({ db, timeZone }: LoadTools): Promise<DashboardViews> {
  const all = lastDays(timeZone);
  const from = sure(all[0]);
  const { rows } = await sql<DashboardViews['days'][number]>`
    select to_char(day, 'YYYY-MM-DD') as day, sum(views)::int as views
    from (
      select day, views from website_page_views where day >= ${from}::date
      union all
      select day, views from page_views join pages on pages.id = page_id
      where day >= ${from}::date and deleted_at is null
    ) counted
    group by day`.execute(db);
  const { rows: pages } = await sql<DashboardViews['pages'][number]>`
    select id, website, address, title, views from (
      select id, website, address, title, sum(views)::int as views
      from website_pages join website_page_views on page_id = id
      where day >= ${from}::date group by id
      union all
      select id, null, '/' || case when is_home then '' else address end, name, sum(views)::int
      from pages join page_views on page_id = id
      where day >= ${from}::date and deleted_at is null group by id
    ) every_page
    order by views desc, website nulls first, address limit ${mostRows}`.execute(db);
  const byDay = new Map(rows.map(({ day, views }) => [day, views]));
  return { days: all.map((day) => ({ day, views: byDay.get(day) ?? 0 })), pages };
}

/** Only from what `segment:update` counted, so it never looks for the people themselves. */
async function segments({ db, timeZone }: LoadTools) {
  // One day more, for how many there were when the 30 days began.
  const { rows } = await sql<DashboardSegment>`
    select id, name, people, updated_at, points
    from (
      select id, name, people, updated_at from segments where deleted_at is null
      order by people desc, lower(name) limit ${mostRows}
    ) largest
    cross join lateral (
      select jsonb_agg(
        jsonb_build_object(
          'day', to_char(day at time zone ${timeZone}, 'YYYY-MM-DD'),
          'people', (
            select segment_counts.people from segment_counts
            where segment_id = largest.id and at < date_add(day, '1 day', ${timeZone})
            order by at desc limit 1
          )
        ) order by day
      ) as points
      from generate_series(
        date_trunc('day', date_add(now(), ${`-${days} days`}::interval, ${timeZone}), ${timeZone}),
        now(), '1 day', ${timeZone}
      ) day
    ) history
    order by people desc, lower(name)`.execute(db);
  return rows;
}

/** The newest entries of all forms, without suspected spam. What people answered is not in it. */
async function formEntries({ db, reach }: LoadTools): Promise<DashboardEntry[]> {
  const entries = await db
    .selectFrom('formEntries')
    .innerJoin('forms', 'forms.id', 'formEntries.formId')
    .leftJoin('contacts', (join) =>
      join
        .onRef('contacts.id', '=', 'formEntries.contactId')
        .on(reach('contacts.view', 'contacts.ownerId')),
    )
    .select(['formEntries.id', 'formEntries.createdAt', 'forms.id as formId', 'forms.name'])
    .select(['contacts.id as contactId', 'firstName', 'lastName', 'email', 'externalId'])
    .where('formEntries.spam', 'is', null)
    .where('forms.deletedAt', 'is', null)
    .orderBy('formEntries.createdAt', 'desc')
    .orderBy('formEntries.id', 'desc')
    .limit(mostRows)
    .execute();
  return entries.map(({ id, createdAt, formId, name, contactId, ...contact }) => ({
    ...{ id, at: createdAt.toISOString(), form: { id: formId, name } },
    contact: contactId && titleOf(contact),
  }));
}

const activity =
  (keptDays: number, plugins: Plugin[]) =>
  async ({ db }: LoadTools) => {
    const entries = await db
      .selectFrom('activity')
      .select(['id', 'at', 'kind', 'userName', 'subjectName', 'details'])
      .where('at', '>=', sql<Date>`now() - ${keptDays} * interval '1 day'`)
      .orderBy('at', 'desc')
      .orderBy('id', 'desc')
      .limit(mostRows)
      .execute();
    const words = plugins.flatMap(({ activity }) => activity);
    return entries.map((entry) => ({
      ...entry,
      // IP addresses are only on the page Activity. A plugin can have written anything here.
      // The page only knows the words of Vocator itself.
      words: words.find(({ kind }) => kind === entry.kind) ?? null,
      details: /^access\.|:/.test(entry.kind) ? {} : entry.details,
    }));
  };

/** What stays undone while a command does not run. */
const consequences: Partial<Record<CommandName, { text: string; nl: string }>> = {
  'email:send': {
    text: 'Emails and broadcasts are waiting.',
    nl: 'E-mails en broadcasts wachten.',
  },
  'campaign:run': {
    text: 'People in campaigns wait for their next step.',
    nl: 'Mensen in campagnes wachten op hun volgende stap.',
  },
  'segment:update': {
    text: 'Segments may be out of date.',
    nl: 'Segmenten kunnen verouderd zijn.',
  },
  'bulk-change:run': {
    text: 'Changes of many contacts are waiting.',
    nl: 'Wijzigingen van veel contacten wachten.',
  },
  'import:run': { text: 'Large imports are waiting.', nl: 'Grote imports wachten.' },
  'duplicate:find': {
    text: 'Some possible duplicates are not found yet.',
    nl: 'Sommige mogelijke dubbele contacten zijn nog niet gevonden.',
  },
  'api:app:notify': {
    text: 'People do not hear that their app stops soon.',
    nl: 'Mensen horen niet dat hun app binnenkort stopt.',
  },
  'form:entry:retry': {
    text: 'What failed after people sent a form is not tried again.',
    nl: 'Wat mislukte nadat mensen een formulier verstuurden, wordt niet opnieuw geprobeerd.',
  },
  'form:entry:clean-up': {
    text: 'Old entries and suspected spam of forms are not deleted.',
    nl: 'Oude inzendingen en vermoedelijke spam van formulieren worden niet verwijderd.',
  },
  'visit:clean-up': {
    text: 'Old visits and anonymous contacts are not deleted.',
    nl: 'Oude bezoeken en anonieme contacten worden niet verwijderd.',
  },
  'bin:clean-up': {
    text: 'What has been in the bin for 30 days is not deleted for good.',
    nl: 'Wat 30 dagen in de prullenbak zit, wordt niet definitief verwijderd.',
  },
  'bounce:read': {
    text: 'Vocator does not hear which emails came back.',
    nl: 'Vocator hoort niet welke e-mails terugkwamen.',
  },
  'domain:check': {
    text: 'Nobody hears when something changes in the domain of a sender.',
    nl: 'Niemand hoort het als er iets verandert in het domein van een afzender.',
  },
  'cleanup:run': {
    text: 'Old data stays longer than it should.',
    nl: 'Oude gegevens blijven langer staan dan zou moeten.',
  },
};

/** Commands that failed, and the ones that never ran while there is work for them. */
async function brokenCommands(
  { db }: LoadTools,
  keep: { visitDays: number; visitorDays: number },
): Promise<AttentionRow[]> {
  const { rows } = await sql<{ command: CommandName }>`
    select command from (values
      ('email:send', exists (
        select from sent_emails left join broadcasts on broadcasts.id = broadcast_id
        where sent_emails.status = 'waiting' and try_at < now() - interval '10 minutes'
          and (broadcast_id is null or (broadcasts.status = 'sending' and way = 'background'))
      ) or exists (
        select from broadcasts where status = 'planned' and way = 'background'
          and start_at < now() - interval '10 minutes'
      )),
      ('campaign:run', exists (
        select from campaign_runs join campaigns on campaigns.id = campaign_id
        where due_at < now() - interval '10 minutes' and ended_at is null and not failed
          and step is not null and paused_at is null
      )),
      ('segment:update', exists (
        select from segments where deleted_at is null
          and (updated_at is null or rules_changed_at > updated_at)
      )),
      ('bulk-change:run', exists (
        select from bulk_changes where ended_at is null and total > 500
      )),
      ('import:run', exists (
        select from contact_imports where status in ('checking', 'running') and total > ${fewRows}
      )),
      -- Small changes are looked at right away, so only what waits for a while counts.
      ('duplicate:find', exists (
        select from contacts_to_check where since < now() - interval '10 minutes'
      ) or (exists (select from duplicate_rules where not checked) and exists (select from contacts))),
      ('api:app:notify', exists (
        select from apps
        where expires_at between now() and now() + interval '14 days' and warned_days is null
      ))
      ,
      ('form:entry:retry', exists (
        select from form_entry_actions
          join form_entries on form_entries.id = entry_id join forms on forms.id = form_id
        where ${isOpen} and added_at < now() - interval '10 minutes'
          and added_at > now() - ${retryDays} * interval '1 day' and forms.deleted_at is null
      )),
      ('bounce:read', exists (
        select from bounce_mailboxes where checked_at is null and since < now() - interval '1 day'
      )),
      ('form:entry:clean-up', exists (
        select from form_entries join forms on forms.id = form_id
        where spam is null and form_entries.created_at < now() - interval '1 day' * keep_days
      ) or exists (
        select from form_entries where spam is not null and created_at < now() - interval '30 days'
      )),
      ('visit:clean-up', exists (
        select from website_browsers
        where last_view_at < now() - interval '1 day' * ${keep.visitDays}::int
      ) or exists (
        select from website_browsers join contacts on contacts.id = contact_id
        where not known and not ${isKept} and last_view_at < now() - interval '1 day' * ${keep.visitorDays}::int
          and not exists (select from form_entries where contact_id = contacts.id)
      )),
      ('bin:clean-up', exists (
        -- Contact fields wait for another command, and what is of a plugin for that plugin.
        select from bin_items where kind <> 'field' and kind not like '%:%'
          and deleted_at < now() - interval '1 day' * ${daysToRestore + 1}::int
      ))
    ) work(command, waits) where waits`.execute(db);
  const waiting = rows.map(({ command }) => command);
  const page: Pick<AttentionRow, 'icon' | 'to' | 'action' | 'actions'> = {
    ...{ icon: 'command', to: '/settings/server/commands' },
    ...{ action: 'Open commands', actions: { nl: "Commando's openen" } },
  };
  const commands = await readCommands(db);
  return commands.flatMap(({ name, scheduled, last }): AttentionRow[] => {
    if (!scheduled) {
      return [];
    }
    const { text, nl } = consequences[name] ?? { text: '', nl: '' };
    const values = { command: { code: name } };
    if (last?.failed) {
      return [
        {
          ...{ ...page, level: 'bad' },
          ...{ text: '{command} failed', texts: { nl: '{command} is mislukt' } },
          ...{ detail: `{when}. ${text}`, details: { nl: `{when}. ${nl}` } },
          values: { ...values, when: { at: last.startedAt } },
        },
      ];
    }
    if (last || !waiting.includes(name)) {
      return [];
    }
    return [
      {
        ...{ ...page, level: 'warning', values },
        ...{ text: '{command} has never run', texts: { nl: '{command} is nog nooit uitgevoerd' } },
        ...{ detail: text, details: { nl } },
      },
    ];
  });
}

/** Imports that stopped by themselves. After a week, nobody goes on with one any more. */
async function failedImports({ db }: LoadTools): Promise<AttentionRow[]> {
  const imports = await db
    .selectFrom('contactImports')
    .select(['id', 'name', 'workedAt'])
    .where('problem', 'is not', null)
    .where('status', 'in', ['stopped', 'uploading'])
    .where('workedAt', '>', sql<Date>`now() - interval '7 days'`)
    .orderBy('id', 'desc')
    .limit(100)
    .execute();
  return imports.map(({ id, name, workedAt }) => ({
    ...{ level: 'warning', icon: 'import', to: `/contacts/import/${id}` },
    ...{
      text: '{name} could not be imported',
      texts: { nl: '{name} kon niet worden geïmporteerd' },
    },
    detail: '{when}. It stopped before the end.',
    details: { nl: '{when}. De import stopte voor het einde.' },
    values: { name, when: { at: workedAt } },
    ...{ action: 'Open import', actions: { nl: 'Import openen' } },
  }));
}

/** Forms with entries where something went wrong in the last week. */
async function failedEntries({ db }: LoadTools): Promise<AttentionRow[]> {
  const { rows } = await sql<{ id: string; name: string; count: number; newest: Date }>`
    select forms.id, forms.name, count(*)::int as count, max(form_entries.created_at) as newest
    from form_entries join forms on forms.id = form_id
    where forms.deleted_at is null
    and spam is null and form_entries.created_at > now() - interval '7 days' and (
      problem is not null or exists (
        select from form_entry_actions where entry_id = form_entries.id and status = 'failed'
      )
    )
    group by forms.id order by newest desc limit 100`.execute(db);
  return rows.map(({ id, name, count, newest }) => ({
    ...{ level: 'warning', icon: 'form', to: `/forms/${id}/entries?failed=yes` },
    ...(count === 1
      ? {
          text: 'Something went wrong with {count} entry of {name}',
          texts: { nl: 'Er ging iets mis bij {count} inzending van {name}' },
        }
      : {
          text: 'Something went wrong with {count} entries of {name}',
          texts: { nl: 'Er ging iets mis bij {count} inzendingen van {name}' },
        }),
    detail: 'The last one was sent {when}. The answers are saved.',
    details: { nl: 'De laatste is verstuurd: {when}. De antwoorden zijn bewaard.' },
    values: { name, count, when: { at: newest } },
    ...{ action: 'Open entries', actions: { nl: 'Inzendingen openen' } },
  }));
}

const whyPaused: Record<string, [en: string, nl: string]> = {
  bounces: [
    'Many emails did not arrive. The rest waits.',
    'Veel e-mails kwamen niet aan. De rest wacht.',
  ],
  spam: [
    'Too many people marked it as spam. The rest waits.',
    'Te veel mensen markeerden hem als spam. De rest wacht.',
  ],
  'test-mode': [
    'Test mode was turned off. It waits until you continue it.',
    'De testmodus is uitgezet. Hij wacht tot je doorgaat.',
  ],
};

/** Broadcasts that stopped before the end, also the ones whose page was closed. */
async function pausedBroadcasts({ db }: LoadTools): Promise<AttentionRow[]> {
  await pauseClosed(db);
  const paused = await db
    .selectFrom('broadcasts')
    .select(['name', 'problem'])
    .select(liveEmailId('broadcasts.emailId').as('emailId'))
    .where('status', '=', 'paused')
    .where(liveEmailId('broadcasts.emailId'), 'is not', null)
    .orderBy('createdAt', 'desc')
    .limit(100)
    .execute();
  return paused.map(({ emailId, name, problem }) => {
    const isBad = problem !== null && !['closed', 'test-mode'].includes(problem);
    const [detail, nl] = whyPaused[problem ?? ''] ?? [
      isBad ? 'Something went wrong. The rest still waits.' : 'The rest still waits.',
      isBad ? 'Er ging iets mis. De rest wacht nog.' : 'De rest wacht nog.',
    ];
    return {
      ...{ level: isBad ? 'bad' : 'warning', icon: 'email', to: `/emails/${emailId}?tab=send` },
      text: 'The broadcast of {name} is paused',
      texts: { nl: 'De broadcast van {name} is gepauzeerd' },
      ...{ detail, details: { nl } },
      values: { name },
      ...{ action: 'Open broadcast', actions: { nl: 'Broadcast openen' } },
    };
  });
}

/** Published emails with a merge tag, a block, a picture or a PDF that is gone, for example after someone restored them. */
async function brokenEmails({ db }: LoadTools, maker: Maker): Promise<AttentionRow[]> {
  const { plugins } = maker;
  const emails = await db
    .selectFrom('emails')
    .innerJoin('emailVersions', 'emailVersions.emailId', 'emails.id')
    .distinctOn('emails.id')
    .select(['emails.id', 'name', 'content'])
    .where('deletedAt', 'is', null)
    .where('publishedRevision', 'is not', null)
    .orderBy('emails.id', 'desc')
    .orderBy('number', 'desc')
    .execute();
  const known = await readKnown(db, plugins.sources);
  const rows: AttentionRow[] = [];
  const withoutFile = await missingFiles(db);
  for (const { id, name, content } of emails) {
    const wrong = [
      ...findProblems(content, known),
      ...(await findPluginProblems(content, plugins)),
    ].find(({ problem }) => problem === 'tag' || problem === 'plugin');
    const row = {
      ...{ level: 'warning' as const, icon: 'email' as const, to: `/emails/${id}` },
      ...{ text: '{name} misses something', texts: { nl: '{name} mist iets' } },
      ...{ action: 'Open email', actions: { nl: 'E-mail openen' } },
    };
    if (withoutFile.has(id) && rows.length < 100) {
      rows.push({
        ...{ ...row, values: { name } },
        detail: 'A picture or PDF in it is gone.',
        details: { nl: 'Een afbeelding of pdf erin is weg.' },
      });
    } else if (wrong && rows.length < 100) {
      const isTag = wrong.problem === 'tag';
      rows.push({
        ...row,
        detail: isTag ? 'The merge tag {what} is gone.' : 'A block of the plugin {what} is gone.',
        details: {
          nl: isTag ? 'De merge tag {what} is weg.' : 'Een blok van de plugin {what} is weg.',
        },
        values: { name, what: wrong.detail ?? '' },
      });
    }
  }
  return rows;
}

/** The emails whose newest version shows or links to a file that is gone. */
async function missingFiles(db: Kysely<Database>) {
  const { rows } = await sql<{ emailId: string }>`
    select distinct email_id from (
      select distinct on (email_id) email_id, html_id from email_versions
      join email_version_html on version_id = email_versions.id
      order by email_id, number desc, email_version_html.id desc
    ) newest join email_html_files using (html_id)
    where not exists (
      select from media_files where address = email_html_files.address and deleted_at is null
    )`.execute(db);
  return new Set(rows.map(({ emailId }) => emailId));
}

const brokenKinds = ['segments', 'forms', 'pages', 'campaigns'] as const;
type BrokenKind = (typeof brokenKinds)[number];

/** Finds the ones of each kind that miss something they need. */
export type BrokenParts = Record<BrokenKind, () => Promise<{ id: string; name: string }[]>>;

/** What it is shows on its own page. */
const missing = (
  { id, name }: { id: string; name: string },
  row: Pick<AttentionRow, 'icon' | 'to' | 'action' | 'actions'>,
): AttentionRow => ({
  ...{ ...row, to: `${row.to}/${id}`, level: 'warning', values: { name } },
  ...{ text: '{name} misses something', texts: { nl: '{name} mist iets' } },
  detail: 'Something that it needs is gone.',
  details: { nl: 'Iets wat nodig is, is weg.' },
});
const brokenRow: Record<BrokenKind, (item: { id: string; name: string }) => AttentionRow> = {
  segments: (item) => ({
    ...missing(item, {
      ...{ icon: 'people', to: '/segments' },
      ...{ action: 'Open segment', actions: { nl: 'Segment openen' } },
    }),
    detail: 'A rule is about something that is gone.',
    details: { nl: 'Een regel gaat over iets wat weg is.' },
  }),
  forms: (item) =>
    missing(item, {
      ...{ icon: 'form', to: '/forms' },
      ...{ action: 'Open form', actions: { nl: 'Formulier openen' } },
    }),
  pages: (item) =>
    missing(item, {
      ...{ icon: 'file', to: '/pages' },
      ...{ action: 'Open landing page', actions: { nl: 'Landingspagina openen' } },
    }),
  campaigns: (item) =>
    missing(item, {
      ...{ icon: 'campaign', to: '/campaigns' },
      ...{ action: 'Open campaign', actions: { nl: 'Campagne openen' } },
    }),
};

/** The campaigns that are live, with the most runs in progress first. */
async function liveCampaigns({ db }: LoadTools) {
  const { rows } = await sql<DashboardCampaign>`
    select id, name, paused_at is not null as is_paused, runs_now, started
    from campaigns cross join lateral (
      select count(*) filter (where ended_at is null)::int as runs_now,
        count(*) filter (where started_at > now() - ${days}::int * interval '1 day')::int as started
      -- Suspected spam is not in the numbers.
      from campaign_runs where campaign_id = campaigns.id and contact_id is not null
    ) runs
    where live_version is not null and deleted_at is null
    order by runs_now desc, started desc, lower(name) limit ${mostRows}`.execute(db);
  return rows;
}

/** Campaigns that are paused, and the ones where people stay at a step that does not work. */
async function stuckCampaigns({ db }: LoadTools): Promise<AttentionRow[]> {
  const { rows } = await sql<{
    id: string;
    name: string;
    pausedAt: Date | null;
    byItself: boolean;
    failed: number;
  }>`
    select id, name, paused_at, pause_reason is not null as by_itself, failed
    from campaigns cross join lateral (
      select count(*)::int as failed from campaign_runs
      where campaign_id = campaigns.id and ended_at is null and failed
    ) runs
    where deleted_at is null and (paused_at is not null or failed > 0)
    order by by_itself desc, paused_at is null, lower(name) limit 100`.execute(db);
  return rows.map(({ id, name, pausedAt, byItself, failed }): AttentionRow => {
    const page: Pick<AttentionRow, 'icon' | 'to' | 'action' | 'actions'> = {
      ...{ icon: 'campaign', to: `/campaigns/${id}` },
      ...{ action: 'Open campaign', actions: { nl: 'Campagne openen' } },
    };
    if (pausedAt) {
      return {
        ...{ ...page, level: byItself ? 'bad' : 'info' },
        ...{ text: '{name} is paused', texts: { nl: '{name} is gepauzeerd' } },
        detail: byItself ? '{when}. A step did not work for many people.' : '{when}.',
        details: { nl: byItself ? '{when}. Een stap werkte bij veel mensen niet.' : '{when}.' },
        values: { name, when: { at: pausedAt } },
      };
    }
    const isOne = failed === 1;
    return {
      ...{ ...page, level: 'warning', values: { name, count: failed } },
      ...{
        text: 'A step of {name} does not work',
        texts: { nl: 'Een stap van {name} werkt niet' },
      },
      detail: isOne ? '{count} run stays there.' : '{count} runs stay there.',
      details: {
        nl: isOne ? '{count} doorloop blijft daar staan.' : '{count} doorlopen blijven daar staan.',
      },
    };
  });
}

/** Counting on would take long, and more than this says enough. */
const mostDuplicates = 10_000;

async function possibleDuplicates({ db, reach, may }: LoadTools): Promise<AttentionRow[]> {
  const custom = await readFields(db);
  const rules = await db.selectFrom('duplicateRules').select(['id', 'fields']).execute();
  const hidden = hiddenReasons(custom, rules, { may });
  // As on the page: only who may see both contacts, knows that they look the same.
  const mine = (id: 'contactId' | 'otherId') =>
    sql<SqlBool>`exists (
      select from contacts where contacts.id = ${sql.ref(`possibleDuplicates.${id}`)}
        and ${reach('contacts.view', 'contacts.ownerId')}
    )`;
  const { count } = await db
    .selectFrom((from) =>
      from
        .selectFrom('possibleDuplicates')
        .select('contactId')
        .where('different', '=', false)
        .where(sql<SqlBool>`not (reasons <@ ${hidden}::text[])`)
        .where(mine('contactId'))
        .where(mine('otherId'))
        .limit(mostDuplicates + 1)
        .as('found'),
    )
    .select(sql<number>`count(*)::int`.as('count'))
    .executeTakeFirstOrThrow();
  if (!count) {
    return [];
  }
  const [text, nl] =
    count > mostDuplicates
      ? ['More than {count} possible duplicates', 'Meer dan {count} mogelijke dubbele contacten']
      : count === 1
        ? ['{count} possible duplicate', '{count} mogelijk dubbel contact']
        : ['{count} possible duplicates', '{count} mogelijke dubbele contacten'];
  return [
    {
      ...{ level: 'info', icon: 'people', to: '/contacts/duplicates' },
      ...{ text, texts: { nl }, values: { count: Math.min(count, mostDuplicates) } },
      detail: 'Found by your duplicate rules.',
      details: { nl: 'Gevonden door je regels voor dubbele contacten.' },
      ...{ action: 'Compare them', actions: { nl: 'Vergelijken' } },
    },
  ];
}

/**
 * The numbers above the page come first, and then the parts in their order. Plugins add theirs in the same way. The
 * permission is the one of the page that the part links to.
 */
export const coreParts = (activityDays: number, plugins: Plugin[]): Source[] => [
  { id: 'new-contacts', version: '1', permission: 'contacts.view', load: newContacts },
  { id: 'sends', version: '1', permission: 'emails.view', load: sends },
  { id: 'segments', version: '1', permission: 'segments.view', load: segments },
  { id: 'campaigns', version: '1', permission: 'campaigns.view', load: liveCampaigns },
  { id: 'views', version: '1', permission: 'pages.view', load: views },
  {
    // What is in it is the same for everyone who can import, as on the page.
    ...{ id: 'imports', version: '1', permission: 'contacts.edit', reach: false },
    load: ({ db }) => listImports(db, mostRows),
  },
  {
    ...{ id: 'form-entries', version: '1', permission: 'entries.view' },
    ...{ dependsOn: ['contacts.view'], load: formEntries },
  },
  {
    id: 'activity',
    version: '1',
    permission: 'activity.view',
    load: activity(activityDays, plugins),
  },
];

/** The domains of the senders, as the last check found them. */
async function wrongDomain(domains: Pick<DomainCheck, 'wrong'>): Promise<AttentionRow[]> {
  const found = await domains.wrong();
  return found.map(({ domain, sender, wrong }): AttentionRow => {
    const list = (language: string) =>
      new Intl.ListFormat(language).format(wrong.map((part) => part.toUpperCase()));
    return {
      ...{ level: 'warning', icon: 'email', to: `/settings/email/senders/${sender}` },
      text: 'Emails from {domain} can end up in spam',
      texts: { nl: 'E-mails van {domain} kunnen in de spam komen' },
      values: { domain },
      detail: `Not right yet: ${list('en-GB')}.`,
      details: { nl: `Nog niet goed: ${list('nl')}.` },
      ...{ action: 'Open sender', actions: { nl: 'Afzender openen' } },
    };
  });
}

/** What is under "Needs attention". */
export const coreAttention = (
  domains: Pick<DomainCheck, 'wrong'>,
  /** How many days visits stay. */
  keep: () => Promise<{ visitDays: number; visitorDays: number }>,
  maker: Maker,
  broken: BrokenParts,
): Source<AttentionRow[]>[] => [
  {
    ...{ id: 'attention/domain', version: '1', permission: 'mail.view' },
    load: () => wrongDomain(domains),
  },
  {
    id: 'attention/commands',
    version: '1',
    permission: 'general.view',
    load: async (tools) => brokenCommands(tools, await keep()),
  },
  {
    ...{ id: 'attention/imports', version: '1', permission: 'contacts.edit', reach: false },
    load: failedImports,
  },
  { id: 'attention/form-entries', version: '1', permission: 'entries.view', load: failedEntries },
  {
    ...{ id: 'attention/emails', version: '1', permission: 'emails.view' },
    load: (tools) => brokenEmails(tools, maker),
  },
  ...brokenKinds.map((kind) => ({
    ...{ id: `attention/broken-${kind}`, version: '1', permission: `${kind}.view` },
    load: async () => (await broken[kind]()).slice(0, 100).map(brokenRow[kind]),
  })),
  { id: 'attention/broadcasts', version: '1', permission: 'emails.view', load: pausedBroadcasts },
  { id: 'attention/campaigns', version: '1', permission: 'campaigns.view', load: stuckCampaigns },
  {
    ...{ id: 'attention/duplicates', version: '1', permission: 'contacts.view' },
    ...{ dependsOn: ['contacts.sensitive'], load: possibleDuplicates },
  },
];
