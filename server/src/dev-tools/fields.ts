import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { findOrAddGroup } from '../contact-field-groups.ts';
import { atTheEnd, readFields } from '../contact-fields.ts';
import { suggestName, type FieldType, type FieldValue } from '../field-types.ts';
import { readValue } from '../field-values.ts';
import { sure } from '../sure.ts';
import { maybe, pick, random } from './tool.ts';

interface Field {
  name: string;
  title: string;
  type: FieldType;
  description?: string;
  searchable?: boolean;
  sensitive?: boolean;
  least?: number;
  most?: number;
  options?: string[];
}

/** Each with the interest that belongs to it. */
const courses: Record<string, string> = {
  ...{ 'Ceramics for beginners': 'Ceramics', 'Wheel throwing': 'Ceramics' },
  ...{ 'Life drawing': 'Drawing', Watercolour: 'Painting', 'Screen printing': 'Printing' },
  'Jewellery making': 'Jewellery',
};
const evenings = ['Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const interests = [...new Set(Object.values(courses)), 'Workshops for children', 'Open days'];

/** What a studio with evening courses could want to know, in three groups. */
const groups: Record<string, Field[]> = {
  Courses: [
    { name: 'course', title: 'Course', type: 'choice', options: Object.keys(courses) },
    {
      ...{ name: 'course_level', title: 'Level', type: 'choice' },
      options: ['Beginner', 'Some experience', 'Advanced'],
    },
    { name: 'course_evening', title: 'Evening', type: 'choice', options: evenings },
    { name: 'trial_lesson', title: 'Trial lesson', type: 'date-time' },
    { name: 'course_start', title: 'First lesson', type: 'date' },
    { name: 'course_end', title: 'Last lesson', type: 'date' },
    { name: 'courses_finished', title: 'Courses finished', type: 'number', least: 0 },
    {
      ...{ name: 'course_rating', title: 'Rating', type: 'number', least: 1, most: 10 },
      description: 'From 1 to 10, after the last lesson.',
    },
  ],
  Preferences: [
    { name: 'interests', title: 'Interests', type: 'choices', options: interests },
    {
      ...{ name: 'reach_by', title: 'Prefers contact by', type: 'choice' },
      options: ['Email', 'Phone', 'Text message'],
    },
    {
      ...{ name: 'found_us', title: 'How they found us', type: 'choice' },
      options: ['A friend', 'Instagram', 'Search engine', 'Open day', 'Local newspaper'],
    },
    {
      ...{ name: 'photos_allowed', title: 'May be in photos', type: 'yes-no' },
      description: 'For the website and social media.',
    },
    { name: 'portfolio', title: 'Portfolio', type: 'url' },
    {
      ...{ name: 'allergies', title: 'Allergies', type: 'long-text', sensitive: true },
      description: 'What a teacher has to know about materials.',
    },
  ],
  Billing: [
    { name: 'company', title: 'Company', type: 'text', searchable: true },
    { name: 'billing_email', title: 'Email for invoices', type: 'email' },
    { name: 'billing_address', title: 'Billing address', type: 'long-text' },
    { name: 'vat_number', title: 'VAT number', type: 'text' },
    {
      ...{ name: 'payment_method', title: 'Pays with', type: 'choice' },
      options: ['iDEAL', 'Direct debit', 'Invoice', 'Gift card'],
    },
    {
      ...{ name: 'open_amount', title: 'Still to pay', type: 'number', least: 0 },
      description: 'In euros.',
    },
  ],
};
const all = Object.values(groups).flat();
const names = all.map(({ name }) => name);

/** Adds the groups and fields that were never there. One that someone changed or deleted stays so. */
export async function addExampleFields(db: Kysely<Database>) {
  const there = await db
    .selectFrom('contactFields')
    .select('name')
    .where('name', 'in', names)
    .execute();
  for (const [title, fields] of Object.entries(groups)) {
    const missing = fields.filter(({ name }) => !there.some((field) => field.name === name));
    if (!missing.length) {
      continue;
    }
    const groupId = await findOrAddGroup(db, title);
    for (const { options = [], ...field } of missing) {
      await db
        .insertInto('contactFields')
        .values({
          ...{ ...field, groupId, position: atTheEnd },
          options: JSON.stringify(options.map((label) => ({ label, value: suggestName(label) }))),
        })
        .execute();
    }
  }
}

/** The example fields that are here now, also when someone made one with the same name. */
export const findExampleFields = async (db: Kysely<Database>) =>
  (await readFields(db)).filter(({ name }) => names.includes(name));

interface Person {
  createdAt: Date;
  phone: string | null;
  /** These decide whether there is a Dutch address, and where. */
  city?: unknown;
  country?: unknown;
}

/** Values that belong together, only for these fields. Nobody has all of them. */
export function makeValues(
  fields: Awaited<ReturnType<typeof findExampleFields>>,
  person: Person,
): Record<string, FieldValue> {
  const course = makeCourse(person.createdAt);
  const made: Record<string, unknown> = {
    ...course,
    ...makePreferences(person, course.course),
    ...makeBilling(person),
  };
  const fitting = fields.flatMap((field) => {
    try {
      const value = readValue(field, made[field.name] ?? null);
      return value === null ? [] : [[field.name, value] as const];
    } catch {
      // Someone has another type or other options.
      return [];
    }
  });
  return Object.fromEntries(fitting);
}

const day = 86_400_000;
const dateOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** A course starts after someone was added, at the latest in ten weeks. */
function makeCourse(createdAt: Date) {
  if (Math.random() < 0.25) {
    return { course: null };
  }
  const earliest = createdAt.getTime() + 5 * day;
  let start = earliest + Math.random() * (Date.now() + 70 * day - earliest);
  while (![1, 2, 3, 4].includes(new Date(start).getUTCDay())) {
    start += day;
  }
  const end = start + 7 * day * pick([7, 9, 11]);
  const finished = end < Date.now();
  const trial = createdAt.getTime() + day + Math.random() * (start - createdAt.getTime() - 2 * day);
  const course = pick(Object.keys(courses));
  const before = course.endsWith('beginners') ? 0 : random(5);
  const level = before === 0 ? 'Beginner' : before < 3 ? 'Some experience' : 'Advanced';
  return {
    course,
    course_level: maybe(0.8, () => level),
    course_evening: evenings[new Date(start).getUTCDay() - 1],
    trial_lesson: maybe(0.5, () => `${dateOf(trial)}T18:30:00Z`),
    ...{ course_start: dateOf(start), course_end: dateOf(end) },
    courses_finished: before + (finished ? 1 : 0),
    course_rating: finished ? maybe(0.6, () => pick([6, 7, 7.5, 8, 8, 8.5, 9, 9, 10])) : null,
  };
}

function makePreferences({ phone }: Person, course: string | null) {
  const main = course ? sure(courses[course]) : pick(interests);
  return {
    interests: interests.filter((interest) => interest === main || Math.random() < 0.25),
    reach_by: maybe(0.8, () => pick(phone ? ['Email', 'Phone', 'Text message'] : ['Email'])),
    found_us: maybe(0.8, () => pick(['A friend', 'Instagram', 'Search engine', 'Open day'])),
    photos_allowed: maybe(0.85, () => Math.random() < 0.7),
    portfolio: maybe(0.08, () => `https://portfolio.example.com/${random(9000) + 1000}`),
    allergies: maybe(0.1, () =>
      pick(['Latex gloves', 'Turpentine and strong solvents', 'Nickel, so no jewellery wire']),
    ),
  };
}

const companies = [
  ...['Studio Kleur', 'De Vries Interieur', 'Basisschool De Linde', 'Café Zon', 'Van Dam Bouw'],
  ...['Bloemen aan de Gracht', 'Praktijk Noorderlicht', 'Drukkerij Van Loon'],
];
const streets = [
  'Molenstraat',
  'Kerkweg',
  'Lindelaan',
  'Havenkade',
  'Stationsplein',
  'Dorpsstraat',
];
const postcodes: Record<string, number> = {
  ...{ Utrecht: 35, Amsterdam: 10, Rotterdam: 30, "'s-Hertogenbosch": 52 },
};

function makeBilling({ city, country }: Person) {
  const company = maybe(0.15, () => pick(companies));
  const town = String(city ?? 'Utrecht');
  const start = (country ?? 'NL') === 'NL' ? postcodes[town] : undefined;
  const address = () => {
    const postcode = `${start}${10 + random(90)} ${pick(['AB', 'CK', 'GT', 'XR'])}`;
    return `${pick(streets)} ${1 + random(180)}\n${postcode} ${town}`;
  };
  return {
    company,
    billing_email: company && `invoices@${suggestName(company).replaceAll('_', '-')}.example`,
    billing_address: start ? maybe(company ? 1 : 0.45, address) : null,
    vat_number: company && maybe(0.8, () => `NL00${random(9_000_000) + 1_000_000}B01`),
    payment_method: company
      ? 'Invoice'
      : maybe(0.65, () => pick(['iDEAL', 'iDEAL', 'Direct debit', 'Gift card'])),
    open_amount: maybe(0.2, () => pick([45, 62.5, 89, 120, 185, 240])),
  };
}
