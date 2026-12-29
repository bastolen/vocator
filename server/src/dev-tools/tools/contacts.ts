import { sql } from 'kysely';

import { sure } from '../../sure.ts';
import { findExampleFields, makeValues } from '../fields.ts';
import { maybe, past, pick, random, since, unique, type Tool } from '../tool.ts';

const firstNames = [
  ...['Sanne', 'Joris', 'Maud', 'Youssef', 'Eva', 'Thijs', 'Aylin', 'Bram', 'Chidi', 'Femke'],
  ...[
    'José',
    'Zoë',
    'Ömer',
    'Łukasz',
    'Søren',
    'Anne-Marie',
    "D'Arcy",
    'ليلى',
    'محمد',
    'Анна',
    '李',
  ],
];
const lastNames = [
  ...['de Wit', 'Bakker', 'Jansen', 'El Amrani', 'van den Berg', 'Kaya', 'Okafor', 'Mulder'],
  ...[
    "O'Brien",
    'Müller',
    'Nguyễn',
    'حداد',
    'Иванова',
    'van Oldenbarnevelt-Schimmelpenninck',
    'Ng',
  ],
];
const tagNames = ['Student', 'Evening course', 'Ceramics', 'Life drawing', 'Teacher', 'Newsletter'];
const cities = [
  'Utrecht',
  'Amsterdam',
  'Rotterdam',
  "'s-Hertogenbosch",
  'São Paulo',
  'Łódź',
  'القاهرة',
];

const digits = (length: number) => Array.from({ length }, () => random(10)).join('');
const birthdate = () =>
  new Date(Date.UTC(1940 + random(70), random(12), 1 + random(28))).toISOString().slice(0, 10);

/** Only fields that a new Vocator has, and that nobody deleted here. */
const fields: Record<string, () => string | null> = {
  city: () => maybe(0.8, () => pick(cities)),
  country: () => maybe(0.85, () => pick(['NL', 'NL', 'NL', 'BE', 'DE', 'BR', 'EG'])),
  language: () => maybe(0.7, () => pick(['nl', 'nl', 'en', 'de', 'ar'])),
  birthdate: () => maybe(0.6, birthdate),
};

export default {
  title: 'Contacts',
  description: 'With tags and fields.',
  order: 1,
  count: 1000,
  async add(db, count) {
    const owners = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    const known = await db
      .selectFrom('contactFields')
      .select('name')
      .where('name', 'in', Object.keys(fields))
      .where('deletedAt', 'is', null)
      .execute();
    const examples = await findExampleFields(db);

    const contacts = Array.from({ length: count }, (_, n) => {
      const id = unique();
      const firstName = maybe(0.95, () => pick(firstNames));
      const lastName = maybe(0.9, () => pick(lastNames));
      // One in fifty has no email address, and one in thirty shares it with the next one.
      const reachable = n % 50 !== 7;
      const shares = n % 30 === 1;
      const createdAt = past();
      const phone = maybe(0.6, () => `+31 6 ${digits(8)}`);
      const general = Object.fromEntries(
        known.map(({ name }) => [name, sure(fields[name])()]).filter(([, value]) => value !== null),
      );
      const more = makeValues(examples, { createdAt, phone, ...general });
      return {
        // In the order of when they were added, like the ids that PostgreSQL makes.
        id: sql<string>`uuidv7(${createdAt}::timestamptz - now())`,
        ...{ firstName, lastName, createdAt, phone },
        email: reachable || shares ? `${shares ? 'family' : 'contact'}.${id}@example.com` : null,
        externalId: !reachable || shares || Math.random() < 0.3 ? `EX-${id}` : null,
        ownerId: owners.length ? maybe(0.6, () => pick(owners).id) : null,
        activeAt: maybe(0.85, () => since(createdAt)),
        fields: JSON.stringify({ ...general, ...more }),
      };
    });
    // Someone else in the family of the one before.
    for (const [n, contact] of contacts.entries()) {
      const before = contacts[n - 1];
      if (!before || n % 30 !== 2) {
        continue;
      }
      Object.assign(contact, { email: before.email, lastName: before.lastName });
      contact.externalId ??= `EX-${unique()}`;
    }

    await db.transaction().execute(async (transaction) => {
      await transaction
        .insertInto('tags')
        .values(tagNames.map((name) => ({ name })))
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      const tags = await transaction
        .selectFrom('tags')
        .select('id')
        .where('name', 'in', tagNames)
        .execute();
      const added = await transaction
        .insertInto('contacts')
        .values(contacts)
        .returning('id')
        .execute();
      const links = added.flatMap(({ id: contactId }) =>
        tags.filter(() => Math.random() < 0.2).map(({ id: tagId }) => ({ contactId, tagId })),
      );
      if (links.length) {
        await transaction.insertInto('contactTags').values(links).execute();
      }
    });
  },
} satisfies Tool;
