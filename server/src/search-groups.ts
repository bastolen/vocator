import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, SearchResult, SearchTools } from '@vocator/plugin-kit/server';

import type { BroadcastStatus } from './broadcasts.ts';
import { statusOf } from './campaign-live.ts';
import { readFields } from './contact-fields.ts';
import { titleOf, wordsOf } from './contacts.ts';
import type { FieldValue } from './field-types.ts';
import type { ImportStatus } from './imports.ts';
import type { Plugin } from './plugins.ts';
import { byRank, hasWords, type Ranked } from './search-text.ts';
import { hasWord, matchColumns, mostFound, mostShown, type Group } from './search.ts';

/** A text in English, and in Dutch. */
type Both = Pick<SearchResult, 'detail' | 'details'>;
const both = (detail: string, nl: string): Both => ({ detail, details: { nl } });

/** Such as "68 people", with the number as each language writes it. */
const counted = (count: number, one: [string, string], many: [string, string]) => {
  const [english, dutch] = count === 1 ? one : many;
  return both(
    `${new Intl.NumberFormat('en-GB').format(count)} ${english}`,
    `${new Intl.NumberFormat('nl').format(count)} ${dutch}`,
  );
};
const joined = (...parts: (Both | undefined)[]) => {
  const there = parts.filter((part) => part !== undefined);
  return both(
    there.map(({ detail }) => detail).join(', '),
    there.map(({ details }) => details?.nl).join(', '),
  );
};

/**
 * Only the results that people see need their second line, so `describe` only gets those. The rest is
 * there to say that there is more.
 */
async function describeBest<Row extends { id: string }>(
  typed: string,
  rows: Row[],
  toResult: (row: Row) => Ranked & { to: string },
  describe: (best: Row[]) => Promise<(row: Row) => Both> | ((row: Row) => Both),
): Promise<SearchResult[]> {
  const ranked = byRank(
    typed,
    rows.map((row) => ({ ...toResult(row), row })),
  );
  const best = ranked.slice(0, mostShown).map(({ item }) => item.row);
  const describeOne = await describe(best);
  return ranked.map(({ item: { row, title, to, exact } }, index) => ({
    ...{ title, to, ...(index < mostShown && describeOne(row)) },
    exact: exact?.filter((one) => typeof one === 'string'),
  }));
}

const contactColumns = ['id', 'firstName', 'lastName', 'email', 'externalId', 'phone'] as const;

/** The contacts, in what the search above the list of contacts looks in too. */
async function findContacts(
  { db, typed, words, reach }: SearchTools,
  country: string | undefined,
): Promise<SearchResult[]> {
  const mine = db
    .selectFrom('contacts')
    .select(contactColumns)
    .where(reach('contacts.view', 'contacts.ownerId'))
    .where('known', '=', true);
  // On its own, because it could be missing from the first ones that the other query finds.
  const exact = await mine
    .where((row) =>
      row.or([
        row('email', '=', typed.toLowerCase()),
        row('externalId', '=', typed),
        ...(z.uuid().safeParse(typed).success ? [row('id', '=', typed)] : []),
      ]),
    )
    .limit(mostShown)
    .execute();
  const ways = wordsOf(typed, country);
  // More than one way to write it is a phone number.
  const wanted = ways.some((way) => way.length > 1) ? ways : words.map((word) => [word]);
  let query = mine;
  for (const way of wanted) {
    query = query.where((row) =>
      row.or(
        way.flatMap((word) => [
          hasWord(sql.ref('contacts.search'), word, words),
          hasWord(sql.ref('contacts.fieldsSearch'), word, words),
        ]),
      ),
    );
  }
  const found = await query.limit(mostFound).execute();
  const ids = new Set(exact.map(({ id }) => id));
  return describeBest(
    typed,
    [...exact, ...found.filter(({ id }) => !ids.has(id))],
    (contact) => ({
      title: titleOf(contact),
      to: `/contacts/${contact.id}`,
      exact: [contact.email, contact.externalId, contact.id],
    }),
    (best) => describeContacts(db, best, words, wanted),
  );
}

type FoundContact = Pick<Database['contacts'], Exclude<(typeof contactColumns)[number], 'id'>> & {
  id: string;
};

/** Says why each contact was found, when the name does not show it. */
async function describeContacts(
  db: Kysely<Database>,
  best: FoundContact[],
  words: string[],
  ways: string[][],
) {
  const digits = ways.flatMap((way) => (way.length > 1 ? way : []));
  const isPhone = (phone: string | null) =>
    phone !== null && digits.some((one) => phone.replace(/\D/g, '').includes(one));
  /** The words that are not in the name yet. */
  const leftOf = (contact: FoundContact) =>
    words.filter((word) => !hasWords([word], titleOf(contact)));
  const shows = (contact: FoundContact, text: string | null) =>
    text !== null && leftOf(contact).some((word) => hasWords([word], text));
  const usual = (contact: FoundContact) =>
    isPhone(contact.phone) || shows(contact, contact.phone)
      ? contact.phone
      : [contact.email, contact.externalId].find((text) => shows(contact, text));

  const unclear = best.filter((contact) => leftOf(contact).length && !usual(contact));
  const reasons = new Map<string, string>();
  if (unclear.length) {
    // Never a sensitive one, because the search does not look in those either.
    const fields = (await readFields(db)).filter((field) => field.searchable && !field.sensitive);
    const rows = await db
      .selectFrom('contacts')
      .select(['id', 'fields'])
      .where(
        'id',
        'in',
        unclear.map(({ id }) => id),
      )
      .execute();
    for (const contact of unclear) {
      const values = rows.find(({ id }) => id === contact.id)?.fields ?? {};
      for (const { name, title, options } of fields) {
        const value = (values as Record<string, FieldValue | undefined>)[name];
        const shown = [value ?? []]
          .flat()
          .map((one) => options.find((option) => option.value === one)?.label ?? String(one))
          .join(', ');
        if (shows(contact, shown) || digits.some((one) => shown.includes(one))) {
          reasons.set(contact.id, `${title}: ${shown}`);
          break;
        }
      }
    }
  }
  return (contact: FoundContact): Both => {
    const name = titleOf(contact);
    const first = [contact.email, contact.phone, contact.externalId].find(
      (text) => text && text !== name,
    );
    return { detail: usual(contact) ?? reasons.get(contact.id) ?? first ?? undefined };
  };
}

const campaignStatus = {
  live: both('Live', 'Live'),
  paused: both('Paused', 'Gepauzeerd'),
  planned: both('Planned', 'Gepland'),
  stopped: both('Stopped', 'Gestopt'),
  draft: both('Draft', 'Concept'),
};

async function findCampaigns({ db, typed, matches }: SearchTools) {
  const rows = await db
    .selectFrom('campaigns')
    .select(['id', 'name', 'liveVersion', 'stoppedAt', 'pausedAt', 'plannedVersion'])
    .where('deletedAt', 'is', null)
    .where(matches('campaigns.name'))
    .limit(mostFound)
    .execute();
  return describeBest(
    typed,
    rows,
    ({ id, name }) => ({ title: name, to: `/campaigns/${id}` }),
    async (best) => {
      const counts = await db
        .selectFrom('campaignRuns')
        .select(['campaignId', sql<number>`count(distinct contact_id)::int`.as('people')])
        .where('campaignId', 'in', idsOf(best))
        .where('endedAt', 'is', null)
        .groupBy('campaignId')
        .execute();
      return (campaign) => {
        const people = counts.find(({ campaignId }) => campaignId === campaign.id)?.people;
        return joined(
          campaignStatus[statusOf(campaign)],
          people
            ? counted(
                people,
                ['person in it now', 'persoon zit er nu in'],
                ['people in it now', 'mensen zitten er nu in'],
              )
            : undefined,
        );
      };
    },
  );
}

/** An empty list is not allowed in SQL, and an id that nobody has finds nothing. */
const idsOf = (rows: { id: string }[]) =>
  rows.length ? rows.map(({ id }) => id) : ['00000000-0000-0000-0000-000000000000'];

const broadcastStatus: Record<BroadcastStatus, Both> = {
  planned: both('broadcast planned', 'broadcast gepland'),
  sending: both('broadcast is being sent', 'broadcast wordt verstuurd'),
  paused: both('broadcast paused', 'broadcast gepauzeerd'),
  sent: both('broadcast sent', 'broadcast verstuurd'),
  stopped: both('broadcast stopped', 'broadcast gestopt'),
};

/**
 * The emails, each once. A broadcast has no page of its own, so its name finds the email that it sends,
 * also when that is called something else by now.
 */
async function findEmails({ db, typed, words, matches }: SearchTools) {
  const subject = sql<string>`(
    select coalesce(string_agg(part ->> 'text', '' order by place), '')
    from jsonb_array_elements(emails.draft -> 'subject') with ordinality as parts(part, place)
  )`;
  const rows = await db
    .selectFrom('emails')
    .select(['id', 'name', subject.as('subject')])
    .select(sql<boolean>`published_revision is not null`.as('isPublished'))
    .where('emails.deletedAt', 'is', null)
    .where((row) =>
      row.or([
        matchColumns(words, [sql.ref('emails.name'), subject]),
        row.exists(
          row
            .selectFrom('broadcasts')
            .select('broadcasts.id')
            .whereRef('emailId', '=', 'emails.id')
            .where(matches('broadcasts.name')),
        ),
      ]),
    )
    .limit(mostFound)
    .execute();
  return describeBest(
    typed,
    rows,
    ({ id, name }) => ({ title: name, to: `/emails/${id}` }),
    async (best) => {
      const versions = await db
        .selectFrom('emailVersions')
        .select((version) => ['emailId', version.fn.max('number').as('number')])
        .where('emailId', 'in', idsOf(best))
        .groupBy('emailId')
        .execute();
      const broadcasts = await db
        .selectFrom('broadcasts')
        .distinctOn('emailId')
        .select(['emailId', 'status'])
        .where('emailId', 'in', idsOf(best))
        .orderBy('emailId')
        .orderBy('createdAt', 'desc')
        .execute();
      return ({ id, name, subject, isPublished }) => {
        if (!hasWords(words, name) && words.some((word) => hasWords([word], subject))) {
          return both(`Subject: ${subject}`, `Onderwerp: ${subject}`);
        }
        const version = versions.find(({ emailId }) => emailId === id)?.number;
        const broadcast = broadcasts.find(({ emailId }) => emailId === id);
        return joined(
          isPublished ? both('Published', 'Gepubliceerd') : both('Draft', 'Concept'),
          isPublished && version ? both(`version ${version}`, `versie ${version}`) : undefined,
          broadcast && broadcastStatus[broadcast.status],
        );
      };
    },
  );
}

const liveOrDraft = (isLive: boolean) => (isLive ? both('Live', 'Live') : both('Draft', 'Concept'));

async function findForms({ db, typed, matches, may }: SearchTools) {
  const rows = await db
    .selectFrom('forms')
    .select(['id', 'name', sql<boolean>`published is not null`.as('isLive')])
    .where('deletedAt', 'is', null)
    .where(matches('forms.name'))
    .limit(mostFound)
    .execute();
  return describeBest(
    typed,
    rows,
    ({ id, name }) => ({ title: name, to: `/forms/${id}` }),
    async (best) => {
      const counts = may('entries.view')
        ? await db
            .selectFrom('formEntries')
            .select(['formId', sql<number>`count(*)::int`.as('entries')])
            .where('formId', 'in', idsOf(best))
            .where('spam', 'is', null)
            .groupBy('formId')
            .execute()
        : [];
      return ({ id, isLive }) => {
        const entries = counts.find(({ formId }) => formId === id)?.entries;
        return joined(
          liveOrDraft(isLive),
          entries
            ? counted(entries, ['entry', 'inzending'], ['entries', 'inzendingen'])
            : undefined,
        );
      };
    },
  );
}

const importStatus: Record<ImportStatus, Both> = {
  uploading: both('Not started yet', 'Nog niet gestart'),
  ready: both('Not started yet', 'Nog niet gestart'),
  checking: both('Not started yet', 'Nog niet gestart'),
  checked: both('Not started yet', 'Nog niet gestart'),
  running: both('Busy', 'Bezig'),
  stopped: both('Stopped', 'Gestopt'),
  done: both('Done', 'Klaar'),
};

/** What the lists keep of a search in their address, after the #. */
const withSearch = '#search={typed}';

/** What Vocator itself finds. A new kind of thing with a name gets a group here. */
export const coreGroups = (
  plugins: Plugin[],
  country: () => Promise<string | undefined>,
): Group[] => [
  {
    ...{ id: 'contacts', title: 'Contacts', titles: { nl: 'Contacten' }, icon: 'people' },
    permission: 'contacts.view',
    list: {
      ...{ text: 'All contacts with “{typed}”', texts: { nl: 'Alle contacten met “{typed}”' } },
      to: `/contacts${withSearch}`,
    },
    find: async (tools) => findContacts(tools, await country()),
  },
  {
    ...{ id: 'segments', title: 'Segments', titles: { nl: 'Segmenten' }, icon: 'segment' },
    permission: 'segments.view',
    list: { text: 'All segments', texts: { nl: 'Alle segmenten' }, to: '/segments' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('segments')
        .select(['id', 'name', 'people'])
        .where('deletedAt', 'is', null)
        .where(matches('segments.name'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name, people }) => ({
        ...{ title: name, to: `/segments/${id}` },
        ...(people !== null && counted(people, ['person', 'persoon'], ['people', 'mensen'])),
      }));
    },
  },
  {
    ...{ id: 'campaigns', title: 'Campaigns', titles: { nl: 'Campagnes' }, icon: 'campaign' },
    permission: 'campaigns.view',
    list: {
      ...{ text: 'All campaigns with “{typed}”', texts: { nl: 'Alle campagnes met “{typed}”' } },
      to: `/campaigns${withSearch}`,
    },
    find: findCampaigns,
  },
  {
    ...{ id: 'emails', title: 'Emails', titles: { nl: 'E-mails' }, icon: 'email' },
    permission: 'emails.view',
    list: { text: 'All emails', texts: { nl: 'Alle e-mails' }, to: '/emails' },
    find: findEmails,
  },
  {
    ...{ id: 'forms', title: 'Forms', titles: { nl: 'Formulieren' }, icon: 'form' },
    permission: 'forms.view',
    list: {
      ...{ text: 'All forms with “{typed}”', texts: { nl: 'Alle formulieren met “{typed}”' } },
      to: `/forms${withSearch}`,
    },
    find: findForms,
  },
  {
    ...{ id: 'pages', title: 'Landing pages', titles: { nl: 'Landingspagina’s' }, icon: 'page' },
    permission: 'pages.view',
    list: {
      text: 'All landing pages with “{typed}”',
      texts: { nl: 'Alle landingspagina’s met “{typed}”' },
      to: `/pages${withSearch}`,
    },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('pages')
        .select(['id', 'name', 'address', 'isHome'])
        .select(sql<boolean>`published is not null`.as('isLive'))
        .where('deletedAt', 'is', null)
        .where(matches('pages.name', 'pages.address'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name, address, isHome, isLive }) => ({
        ...{ title: name, to: `/pages/${id}` },
        ...joined(
          liveOrDraft(isLive),
          both(`/${isHome ? '' : address}`, `/${isHome ? '' : address}`),
        ),
      }));
    },
  },
  {
    ...{ id: 'files', title: 'Library', titles: { nl: 'Bibliotheek' }, icon: 'file' },
    anyOf: ['emails.view', 'forms.view', 'pages.view'],
    list: {
      ...{ text: 'All files with “{typed}”', texts: { nl: 'Alle bestanden met “{typed}”' } },
      to: `/library${withSearch}`,
    },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('mediaFiles')
        .select(['id', 'name', 'type', 'address'])
        .where('deletedAt', 'is', null)
        .where(matches('mediaFiles.name', 'mediaFiles.address'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name, type, address }) => ({
        ...{ title: name, to: `/library?file=${id}` },
        ...joined(
          type === 'pdf' ? both('PDF', 'Pdf') : both('Picture', 'Afbeelding'),
          both(`/media/${address}`, `/media/${address}`),
        ),
      }));
    },
  },
  {
    ...{ id: 'categories', title: 'Categories', titles: { nl: 'Categorieën' }, icon: 'folder' },
    permission: 'categories.view',
    list: { text: 'All categories', texts: { nl: 'Alle categorieën' }, to: '/categories' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('categories')
        .select(['id', 'name', 'description'])
        .where(matches('categories.name'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name, description }) => ({
        ...{ title: name, detail: description || undefined, to: `/categories/${id}` },
      }));
    },
  },
  {
    ...{ id: 'scores', title: 'Scores', titles: { nl: 'Scores' }, icon: 'score' },
    permission: 'scores.view',
    list: { text: 'All scores', texts: { nl: 'Alle scores' }, to: '/contacts/scores' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('scores')
        .select(['id', 'title', 'description'])
        .where(matches('scores.title'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, title, description }) => ({
        ...{ title, detail: description || undefined, to: `/contacts/scores/${id}` },
      }));
    },
  },
  {
    ...{ id: 'themes', title: 'Themes', titles: { nl: 'Thema’s' }, icon: 'theme' },
    permission: 'themes.manage',
    list: { text: 'All themes', texts: { nl: 'Alle thema’s' }, to: '/settings/themes' },
    find: ({ db, matches }) =>
      db
        .selectFrom('themes')
        .select(['name as title', sql<string>`'/settings/themes'`.as('to')])
        .where('deletedAt', 'is', null)
        .where(matches('themes.name'))
        .limit(mostFound)
        .execute(),
  },
  {
    ...{ id: 'fields', title: 'Contact fields', titles: { nl: 'Contactvelden' }, icon: 'field' },
    permission: 'fields.view',
    list: {
      text: 'All contact fields',
      texts: { nl: 'Alle contactvelden' },
      to: '/settings/contacts',
    },
    find: ({ db, matches }) =>
      db
        .selectFrom('contactFields')
        .select(['title', sql<string>`'/settings/contacts'`.as('to')])
        .where('deletedAt', 'is', null)
        .where(matches('contactFields.title'))
        .limit(mostFound)
        .execute(),
  },
  {
    ...{ id: 'imports', title: 'Imports', titles: { nl: 'Imports' }, icon: 'import' },
    // Whoever may import sees all of them, also those of colleagues.
    ...{ permission: 'contacts.edit', reach: false },
    list: { text: 'All imports', texts: { nl: 'Alle imports' }, to: '/contacts/import' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('contactImports')
        .select(['id', 'name', 'status'])
        .where(matches('contactImports.name'))
        .orderBy('createdAt', 'desc')
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name, status }) => ({
        ...{ title: name, to: `/contacts/import/${id}`, ...importStatus[status] },
      }));
    },
  },
  {
    ...{ id: 'users', title: 'Users', titles: { nl: 'Gebruikers' }, icon: 'people' },
    permission: 'users.view',
    list: { text: 'All users', texts: { nl: 'Alle gebruikers' }, to: '/settings/users' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('users')
        .select(['name', 'email'])
        .where(matches('users.name', 'users.email'))
        .limit(mostFound)
        .execute();
      return rows.map(({ name, email }) => ({
        ...{ title: name, detail: email, to: '/settings/users', exact: [email] },
      }));
    },
  },
  {
    ...{ id: 'roles', title: 'Roles', titles: { nl: 'Rollen' }, icon: 'role', admin: true },
    list: { text: 'All roles', texts: { nl: 'Alle rollen' }, to: '/settings/users/roles' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('roles')
        .select(['id', 'name', 'description'])
        .where(matches('roles.name'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name, description }) => ({
        ...{ title: name, detail: description || undefined, to: `/settings/users/roles/${id}` },
      }));
    },
  },
  {
    ...{ id: 'apps', title: 'Apps for the API', titles: { nl: 'Apps voor de API' }, icon: 'key' },
    permission: 'apps.view',
    list: { text: 'All apps', texts: { nl: 'Alle apps' }, to: '/settings/api' },
    async find({ db, matches }) {
      const rows = await db
        .selectFrom('apps')
        .select(['id', 'name'])
        .where(matches('apps.name'))
        .limit(mostFound)
        .execute();
      return rows.map(({ id, name }) => ({ title: name, to: `/settings/api/${id}` }));
    },
  },
  {
    ...{ id: 'plugins', title: 'Plugins', titles: { nl: 'Plugins' }, icon: 'plugin' },
    permission: 'plugins.view',
    list: { text: 'All plugins', texts: { nl: 'Alle plugins' }, to: '/settings/plugins' },
    find: ({ hasWords }) =>
      plugins
        .filter(({ title, titles }) => hasWords(title) || hasWords(...Object.values(titles)))
        .map(({ title, titles }) => ({ title, titles, to: '/settings/plugins' })),
  },
];
