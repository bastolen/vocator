import { sql, type Generated, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import type { CampaignStart, EventType } from './campaign-content.ts';
import { eventFieldsOf, type EventField } from './campaign-event-fields.ts';
import type { Given } from './campaign-plugin-starts.ts';
import type { FieldValue } from './field-types.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** The data of the last request, for the examples in the editor. It goes away with the contact. */
    campaignEvents: {
      campaignId: string;
      contactId: string | null;
      values: Record<string, FieldValue>;
      at: Generated<Date>;
    };
    /** Which values the requests for a campaign had until now. */
    campaignEventFields: { campaignId: string; name: string; type: EventType };
  }
}

/**
 * What another system sends with the start of a campaign. Everything in it is free, so Vocator learns
 * from the requests which values there are. A dot goes one level deeper, as in `order.number`, and a
 * number takes one item of a list, as in `products.1.name`.
 */

const most = { values: 300, depth: 8, items: 20, name: 150, text: 10_000 };

/** A merge tag has no spaces, and a dot already means something. */
const nameOf = (key: string) =>
  key
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(/[^\w-]+/g, '_');

/** All values with their names. What is empty is not in it. */
export function valuesIn(data: Record<string, unknown>): Record<string, FieldValue> {
  const values = new Map<string, FieldValue>();
  /**
   * Adds one value under its name. What is in an object or a list gets a longer name, such as
   * `order.id`.
   */
  const add = (name: string, value: unknown, depth: number) => {
    if (values.size >= most.values || depth > most.depth || name.length > most.name) {
      return;
    }
    if (typeof value === 'string') {
      // The database cannot store this character.
      const text = value.replaceAll('\0', '').trim().slice(0, most.text);
      if (text) {
        values.set(name, text);
      }
    } else if (
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    ) {
      values.set(name, value);
    } else if (Array.isArray(value)) {
      values.set(`${name}.count`, value.length);
      value
        .slice(0, most.items)
        .forEach((item, index) => add(`${name}.${index + 1}`, item, depth + 1));
    } else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        add(`${name}.${nameOf(key)}`, inner, depth + 1);
      }
    }
  };
  for (const [key, value] of Object.entries(data)) {
    add(nameOf(key), value, 1);
  }
  return Object.fromEntries(values);
}

const isTime = (value: string) => !Number.isNaN(Date.parse(value));
const looksLikeDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isTime(value);
const looksLikeMoment = (value: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(value) &&
  isTime(value);

export function typeOfValue(value: FieldValue): EventType {
  if (typeof value === 'number') {
    return 'number';
  }
  if (typeof value === 'boolean') {
    return 'yes-no';
  }
  const text = String(value);
  return looksLikeDay(text) ? 'date' : looksLikeMoment(text) ? 'date-time' : 'text';
}

/** The value as this type, or nothing when it is something else. */
export function asType(value: FieldValue, type: EventType): FieldValue | undefined {
  const text = String(value);
  switch (type) {
    case 'text':
      return text;
    case 'number':
      return typeof value !== 'boolean' && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
    case 'yes-no':
      if (typeof value === 'boolean') {
        return value;
      }
      return text === 'true' ? true : text === 'false' ? false : undefined;
    case 'date':
      return looksLikeDay(text) || looksLikeMoment(text) ? text.slice(0, 10) : undefined;
    case 'date-time':
      return looksLikeDay(text) || looksLikeMoment(text) ? new Date(text).toISOString() : undefined;
  }
}

/** Remembers which values there are, and shows these as the examples from now on. */
export async function learn(
  db: Kysely<Database>,
  campaignId: string,
  values: Record<string, FieldValue>,
  contactId: string | null,
) {
  const event = {
    contactId,
    values: sql<never>`${JSON.stringify(values)}::jsonb`,
    at: sql<Date>`now()`,
  };
  await db
    .insertInto('campaignEvents')
    .values({ campaignId, ...event })
    .onConflict((conflict) => conflict.column('campaignId').doUpdateSet(event))
    .execute();
  const fields = Object.entries(values).map(([name, value]) => ({
    ...{ campaignId, name, type: typeOfValue(value) },
  }));
  if (!fields.length) {
    return;
  }
  // Every request can have other names, so at some point this stops.
  await sql`
    insert into campaign_event_fields (campaign_id, name, type)
    select ${campaignId}, name, type
    from jsonb_to_recordset(${JSON.stringify(fields)}::jsonb) as field(name text, type text)
    where (select count(*) from campaign_event_fields where campaign_id = ${campaignId}) < ${most.values}
    order by name
    on conflict do nothing`.execute(db);
}

/** Which values the requests had until now. */
export const learnedNames = (db: Kysely<Database>, campaignId: string) =>
  db
    .selectFrom('campaignEventFields')
    .select(['name', 'type'])
    .where('campaignId', '=', campaignId)
    .execute();

export const eventFields = async (
  db: Kysely<Database>,
  campaignId: string,
  start: CampaignStart,
) => (start.type === 'event' ? eventFieldsOf(await learnedNames(db, campaignId), start) : []);

/**
 * The data of the last request, as an example. It is about a person, so only for who may see them. One
 * that someone pasted is about nobody.
 */
export async function lastEvent(
  db: Kysely<Database>,
  campaignId: string,
  user: Pick<User, 'reach'>,
) {
  const event = await db
    .selectFrom('campaignEvents')
    .leftJoin('contacts', 'contacts.id', 'contactId')
    .select(['values', 'at'])
    .where('campaignId', '=', campaignId)
    .where((row) =>
      row.or([row('contactId', 'is', null), user.reach('contacts.view', 'contacts.ownerId')]),
    )
    .executeTakeFirst();
  return event && { values: event.values, at: event.at };
}

/** The start of a run with this data. A value of another type than expected is left out. */
export function givenWith(fields: EventField[], values: Record<string, FieldValue>): Given {
  const types = Object.fromEntries(fields.map(({ title, type }) => [title, type]));
  const fitting = Object.entries(values).flatMap(([name, value]) => {
    const type = Object.hasOwn(types, name) ? sure(types[name]) : typeOfValue(value);
    const fits = asType(value, type);
    return fits === undefined ? [] : [[name, fits, type] as const];
  });
  return {
    ...{ start: 'event', title: '', titles: {} },
    values: Object.fromEntries(fitting.map(([name, value]) => [name, value])),
    // Of all of them, because a rule can also say that a value is not there.
    types: { ...types, ...Object.fromEntries(fitting.map(([name, , type]) => [name, type])) },
  };
}
