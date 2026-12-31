/** Fills the empty database of `pnpm dev` with a few people, roles and contacts: `pnpm dev:examples`. */
import './development-database.ts';
import { sql } from 'kysely';

import type { Permissions } from '@vocator/plugin-kit/server';

import { giveKey } from './app-keys.ts';
import { addEvent } from './contact-events.ts';
import { hashPassword } from './passwords.ts';
import { openDatabase } from './start.ts';
import { sure } from './sure.ts';

/** Everyone below has it. They only exist while you work on Vocator. */
const examplePassword = 'ceramics on monday';

const roles: { name: string; description: string; permissions: Permissions }[] = [
  {
    name: 'Marketer',
    description: 'Builds campaigns and sends them',
    permissions: {
      ...{ 'contacts.view': 'all', 'contacts.edit': 'all', 'contacts.delete': 'all' },
      ...{ 'fields.view': 'all', 'fields.edit': 'all', 'fields.delete': 'all' },
      ...{ 'contacts.sensitive': 'all', 'contacts.export': 'all' },
      ...{ 'duplicates.view': 'all', 'duplicates.edit': 'all', 'duplicates.delete': 'all' },
      ...{ 'segments.view': 'all', 'segments.edit': 'all', 'segments.delete': 'all' },
      ...{ 'scores.view': 'all', 'scores.edit': 'all' },
      ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all', 'campaigns.delete': 'all' },
      ...{ 'emails.view': 'all', 'emails.edit': 'all', 'emails.delete': 'all' },
      ...{ 'emails.send': 'all', 'emails.broadcast': 'all' },
      ...{ 'patterns.view': 'all', 'patterns.edit': 'all', 'patterns.delete': 'all' },
      ...{ 'forms.view': 'all', 'forms.edit': 'all', 'forms.delete': 'all' },
      ...{ 'entries.view': 'all', 'entries.edit': 'all', 'entries.delete': 'all' },
      ...{ 'pages.view': 'all', 'pages.edit': 'all', 'pages.delete': 'all' },
      ...{ 'categories.view': 'all', 'categories.edit': 'all', 'categories.delete': 'all' },
      'hello.greet': 'all',
    },
  },
  {
    name: 'Editor',
    description: 'Writes, but does not send',
    permissions: {
      ...{ 'contacts.view': 'own', 'contacts.edit': 'own' },
      ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all' },
      ...{ 'emails.view': 'all', 'emails.edit': 'all' },
      ...{ 'patterns.view': 'all', 'patterns.edit': 'all' },
      ...{ 'forms.view': 'all', 'forms.edit': 'all' },
      ...{ 'pages.view': 'all', 'pages.edit': 'all', 'categories.view': 'all' },
    },
  },
  {
    name: 'Reader',
    description: 'Looks at results',
    permissions: {
      ...{ 'contacts.view': 'all', 'segments.view': 'all', 'campaigns.view': 'all' },
      ...{ 'emails.view': 'all', 'patterns.view': 'all', 'forms.view': 'all' },
      ...{ 'pages.view': 'all', 'categories.view': 'all', 'scores.view': 'all' },
    },
  },
];

const people = [
  { name: 'Noor Bakker', role: 'Administrator', hoursAgo: 0 },
  { name: 'Lotte Smit', role: 'Marketer', hoursAgo: 0.2 },
  { name: 'Daan Visser', role: 'Marketer', hoursAgo: 20 },
  { name: 'Imani Boateng', role: 'Editor', hoursAgo: 120 },
  { name: 'Ruben de Boer', role: 'Reader', invited: true },
  { name: 'Fleur Hendriks', role: 'Editor', hoursAgo: 1200, active: false },
];

const firstNames = 'Sanne Joris Maud Youssef Eva Thijs Aylin Bram Chidi Femke Hugo Zainab'.split(
  ' ',
);
const lastNames = [
  ...['de Wit', 'Bakker', 'Jansen', 'El Amrani', 'van den Berg', 'Kaya', 'Okafor', 'Mulder'],
  ...['Peeters', 'Vermeulen', 'Nguyen'],
];
const tagNames = ['Student', 'Evening course', 'Ceramics', 'Life drawing', 'Teacher', 'Newsletter'];

const notes = [
  'Called about parking. Would like to bring their own wood.',
  'Prefers to be called after 17:00.',
  'Asked if a friend can join the evening course.',
];

/** Everyone is made up. There are enough of them for a second and a third page. */
const contacts = Array.from({ length: 128 }, (_, n) => {
  const first = sure(firstNames[n % firstNames.length]);
  const last = sure(lastNames[n % lastNames.length]);
  return {
    firstName: first as string | null,
    lastName: last as string | null,
    email: `${first}.${last}@example.com`.toLowerCase().replaceAll(' ', '') as string | null,
    externalId: n % 3 ? null : `AN-${1000 + n}`,
    phone: n % 4 ? `+31 6 5550 ${String(1000 + n * 7).slice(-4)}` : null,
    daysAgo: 130 - n,
    // Some did something an hour ago and others months ago, but never before they were added. One in
    // seven did nothing yet.
    activeDaysAgo: n % 7 === 3 ? null : Math.min(130 - n, ((n * 37) % 90) ** 2 / 90 + 0.05),
    owner: n % 5 < 3 ? n % 5 : undefined,
    tags: tagNames.filter((_, at) => (n + at * 2) % 5 === 0),
    fields: {} as Record<string, string>,
  };
});
contacts.push(
  // A family with one email address, which works because each has an external ID.
  ...['Karin', 'Tom', 'Lisa'].map((firstName, n) => ({
    ...{ firstName, lastName: 'van Dijk', email: 'family.vandijk@example.com', phone: null },
    ...{ externalId: `AN-${2000 + n}`, daysAgo: 1, activeDaysAgo: n ? n / 4 : null },
    ...{ owner: 1, tags: n ? ['Student'] : [], fields: {} },
  })),
  // Only an email address, only an external ID, a long name and a name from right to left.
  ...[
    { firstName: null, lastName: null, email: 'info@potterystudio.example', externalId: null },
    { firstName: null, lastName: null, email: null, externalId: 'AN-2100' },
    {
      ...{
        firstName: 'Maria-Magdalena Wilhelmina',
        lastName: 'van Oldenbarnevelt-Schimmelpenninck',
      },
      ...{ email: 'maria-magdalena.vanoldenbarnevelt@example.com', externalId: null },
    },
    { firstName: 'ليلى', lastName: 'حداد', email: 'layla.haddad@example.com', externalId: null },
  ].map((contact, n) => ({
    ...{ ...contact, phone: null, daysAgo: 0.1, owner: undefined, tags: [], fields: {} },
    activeDaysAgo: n === 3 ? 0.005 : null,
  })),
  // Two who are probably there twice: one by the phone number, one by the name and the birthdate.
  {
    ...{ firstName: 'J.', lastName: 'Bakker', email: 'joris@bakkerij.example', externalId: null },
    ...{ phone: '0031 655501007', daysAgo: 2, activeDaysAgo: 1.5, owner: 1, tags: ['Newsletter'] },
    fields: {},
  },
  ...['eva.berg@example.com', 'eva@vandenberg.example'].map((email, n) => ({
    ...{ firstName: 'Eva', lastName: 'van den Berg', email, externalId: null, phone: null },
    ...{ daysAgo: 3 - n, activeDaysAgo: null, owner: 1, tags: [] },
    fields: { birthdate: '1991-04-12' },
  })),
  // Anonymous contacts.
  ...Array.from({ length: 3 }, () => ({
    ...{ firstName: null, lastName: null, email: null, externalId: null, phone: null },
    ...{ daysAgo: 0, activeDaysAgo: 0, owner: undefined, tags: [], fields: {} },
  })),
);

/** Apps for the API. Their keys are nowhere, so make a new one to use an app. */
const apps: {
  name: string;
  may: string[];
  /** The roles that it can give to users. */
  roles?: string[];
  /** With OAuth, for a user or as a system without one. */
  access?: 'user' | 'system';
  /** Who connected it, by their place in `owners`. */
  users?: number[];
  by: number;
  usedHoursAgo: number;
  endsInDays?: number;
  requests?: number;
}[] = [
  {
    name: 'Webshop',
    may: ['contacts.view', 'contacts.edit'],
    by: 0,
    usedHoursAgo: 0.05,
    requests: 120,
  },
  {
    name: 'Course planning',
    may: ['contacts.view', 'segments.view'],
    by: 2,
    usedHoursAgo: 5,
    endsInDays: 9,
  },
  {
    name: 'Year report',
    may: ['contacts.view', 'emails.view'],
    by: 0,
    endsInDays: -3,
    usedHoursAgo: 100,
  },
  { name: 'Old website', may: ['contacts.edit'], by: 1, usedHoursAgo: 24 * 120 },
  {
    ...{ name: 'Staff list', may: ['users.view', 'users.edit'], roles: ['Editor', 'Reader'] },
    ...{ by: 0, usedHoursAgo: 11 },
  },
  {
    ...{ name: 'Agenda', may: ['contacts.view', 'contacts.edit', 'segments.view'], access: 'user' },
    ...{ users: [0, 1, 2], by: 0, usedHoursAgo: 0.4 },
  },
  { name: 'Data warehouse', may: ['contacts.view'], access: 'system', by: 0, usedHoursAgo: 8 },
];

const db = await openDatabase();
if (await db.selectFrom('users').select('id').limit(1).executeTakeFirst()) {
  console.log(
    'There are users already, so nothing is added. `pnpm dev:reset` empties the database.',
  );
} else {
  await db.insertInto('roles').values(roles).execute();
  await db.updateTable('setup').set({ finishedAt: new Date() }).execute();
  const password = await hashPassword(examplePassword);

  for (const { name, role, hoursAgo, invited, active = true } of people) {
    const { id: roleId } = await db
      .selectFrom('roles')
      .select('id')
      .where((row) => (role === 'Administrator' ? row('admin', '=', true) : row('name', '=', role)))
      .executeTakeFirstOrThrow();
    const email = `${sure(name.split(' ')[0]).toLowerCase()}@ateliernoord.example`;
    const lastSeenAt = hoursAgo === undefined ? null : new Date(Date.now() - hoursAgo * 3_600_000);
    const user = await db
      .insertInto('users')
      .values({ name, email, roleId, active, lastSeenAt, invitedAt: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (invited) {
      continue;
    }
    await sql`
      insert into user_logins (user_id, provider_id, account_id, password)
      values (${user.id}, 'credential', ${user.id}, ${password})`.execute(db);
  }

  const owners = await db
    .selectFrom('users')
    .select(['id', 'name'])
    .where('active', '=', true)
    .execute();
  const tags = await db
    .insertInto('tags')
    .values(tagNames.map((name) => ({ name })))
    .returning(['id', 'name'])
    .execute();
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  for (const { daysAgo, activeDaysAgo, owner, tags: chosen, fields, ...contact } of contacts) {
    const { id: contactId } = await db
      .insertInto('contacts')
      .values({
        ...{ ...contact, fields: JSON.stringify(fields) },
        createdAt: ago(daysAgo),
        activeAt: activeDaysAgo === null ? null : ago(activeDaysAgo),
        ownerId: owner === undefined ? null : sure(owners[owner]).id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const its = tags.filter(({ name }) => chosen.includes(name));
    if (its.length) {
      await db
        .insertInto('contactTags')
        .values(its.map(({ id: tagId }) => ({ contactId, tagId })))
        .execute();
    }
    if (!contact.email && !contact.externalId) {
      continue;
    }
    // Everyone has a small timeline.
    const by = sure(owners[owner ?? 0]);
    const event = { contactId, userId: by.id };
    await addEvent(db, { ...event, kind: 'contact.added', at: ago(daysAgo) });
    if (its.length) {
      const details = { addedTags: its.map(({ name }) => name) };
      await addEvent(db, { ...event, kind: 'contact.changed', at: ago(daysAgo * 0.9), details });
    }
    if (owner !== undefined) {
      const details = { owner: [null, by.name] };
      await addEvent(db, { ...event, kind: 'contact.changed', at: ago(daysAgo * 0.8), details });
    }
    if (contact.phone) {
      const details = { main: { phone: [null, contact.phone] } };
      await addEvent(db, { ...event, kind: 'contact.changed', at: ago(daysAgo * 0.5), details });
      const note = sure(notes[daysAgo % notes.length]);
      await addEvent(db, { ...event, kind: 'note', at: ago(daysAgo * 0.3), note });
    }
  }
  for (const { name, may, by, usedHoursAgo, endsInDays, ...app } of apps) {
    const { roles = [], access = 'key', users = [], requests = 0 } = app;
    const maker = sure(owners[by]);
    const { id: appId } = await db
      .insertInto('apps')
      .values({
        ...{ name, madeBy: maker.id, makerName: maker.name, createdAt: ago(150) },
        permissions: Object.fromEntries(may.map((permission) => [permission, 'all' as const])),
        lastUsedAt: ago(usedHoursAgo / 24),
        ...(endsInDays && { expiresAt: ago(-endsInDays) }),
        ...{
          access,
          returnAddresses: access === 'user' ? ['https://agenda.example.com/back'] : [],
        },
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await giveKey(db, appId);
    for (const user of users) {
      await sql`
        insert into oauth_consents (client_id, user_id, scopes, created_at, last_used_at)
        values (${appId}, ${sure(owners[user]).id}, '["api", "offline_access"]',
          ${ago(40 + user * 9)}, ${ago((usedHoursAgo * (user + 1)) / 24)})`.execute(db);
    }
    if (roles.length) {
      await db
        .insertInto('appRoles')
        .columns(['appId', 'roleId'])
        .expression((from) =>
          from
            .selectFrom('roles')
            .select((row) => [row.val(appId).as('appId'), 'id as roleId'])
            .where('name', 'in', roles),
        )
        .execute();
    }
    for (let n = requests; n > 0; n--) {
      const [request, status, code] =
        n % 17 === 5
          ? (['openapi.read', 429, 'too-many-requests'] as const)
          : n % 29 === 3
            ? ([null, 404, 'not-found'] as const)
            : n % 13 === 2
              ? (['contacts.change', 400, 'field-value'] as const)
              : ([n % 3 ? 'contacts.save' : 'contacts.list', 200, null] as const);
      const line = { appId, request, status, code, milliseconds: 4 + ((n * 7) % 23) };
      await db
        .insertInto('appRequests')
        .values({ ...line, at: ago((usedHoursAgo + n / 9) / 24), address: '192.0.2.44' })
        .execute();
    }
  }
  console.log(`Sign in as noor@ateliernoord.example with the password: ${examplePassword}`);
}
await db.destroy();
