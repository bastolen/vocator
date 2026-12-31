import { sql, type Expression, type Kysely, type RawBuilder, type SqlBool } from 'kysely';

import type { ContactEventRule, ContactRuleValue, Database } from '@vocator/plugin-kit/server';

import { readFields } from './contact-fields.ts';
import { emailEvents, emailSubjects } from './email-events.ts';
import type { FieldType } from './field-types.ts';
import {
  comparedWith,
  isComplete,
  isGroup,
  type Kind,
  type Rule,
  type RuleGroup,
  type Subject,
} from './rules.ts';
import { ofScore, scoreSubjects } from './score-rules.ts';
import { dayIn, startOfDay } from './time-zone.ts';
import { lastVisit, visitEvents, visitSubjects } from './visit-events.ts';

/** The rules that plugins added, by `hello:greetings`. They come in when a plugin starts. */
export type PluginRules = Map<string, { subject: Subject } & PluginRule>;
/** What the code of a plugin gives for a rule: the value of a contact, or what people did. */
export type PluginRule = { value: ContactRuleValue } | { event: ContactEventRule };

type Sql = RawBuilder<unknown>;

const kinds: Partial<Record<FieldType, Kind>> = {
  ...{ 'long-text': 'text', email: 'text', phone: 'text', url: 'text' },
};
export const kindOf = (type: FieldType) => kinds[type] ?? (type as Kind);

const plain = { title: '', titles: {}, options: [], sensitive: false };
const standard: Subject[] = [
  ...['first_name', 'last_name', 'email', 'phone', 'external_id'].map((name) => ({
    ...{ ...plain, on: `contact:${name}`, kind: 'text' as const },
  })),
  { ...plain, on: 'tags', kind: 'tags' },
  { ...plain, on: 'owner', kind: 'owner' },
  { ...plain, on: 'added', kind: 'date-time', past: true, always: true },
  { ...plain, on: 'activity', kind: 'date-time', past: true },
  { ...plain, on: 'unsubscribed', kind: 'date-time', past: true },
  { ...plain, on: 'unsubscribed-reason', kind: 'text' },
  {
    ...{ ...plain, on: 'unsubscribed-cause', kind: 'choice' },
    // The screens have their own words for these.
    options: [
      { value: 'bounce', label: 'The email address does not work' },
      { value: 'spam', label: 'Marked as spam' },
    ],
  },
  { ...plain, on: 'blocked', kind: 'date-time', past: true },
  { ...plain, on: 'blocked-reason', kind: 'text' },
  { ...plain, on: 'segment', kind: 'segment' },
];

/** The other campaigns, for the rules of a campaign. */
export async function campaignSubjects(db: Kysely<Database>): Promise<Subject[]> {
  const campaigns = await db
    .selectFrom('campaigns')
    .select(['id', 'name'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const options = campaigns.map(({ id, name }) => ({ value: id, label: name }));
  return ['campaign', 'campaign-done'].map((on) => ({ ...plain, on, kind: 'campaign', options }));
}

/** Everything that a rule can be about now. */
export async function readSubjects(db: Kysely<Database>, plugins: PluginRules): Promise<Subject[]> {
  const fields = await readFields(db);
  return [
    ...standard,
    ...fields.map(({ name, title, type, options, sensitive }) => ({
      ...{ on: `contact:${name}`, kind: kindOf(type), title, titles: {}, options, sensitive },
    })),
    ...(await scoreSubjects(db)),
    ...(await emailSubjects(db)),
    ...visitSubjects,
    ...(await Promise.all([...plugins.values()].map((rule) => pluginSubject(db, rule)))),
  ];
}

/** With what people can choose now. A mistake of a plugin does not stop the other rules. */
async function pluginSubject(
  db: Kysely<Database>,
  { subject, ...rule }: { subject: Subject } & PluginRule,
): Promise<Subject> {
  if (!('event' in rule) || !rule.event.options || !subject.details?.length) {
    return subject;
  }
  try {
    const options = await rule.event.options(db);
    const details = subject.details.map((detail) => ({
      ...detail,
      options: (options[detail.key] ?? []).map(({ value, label }) => ({ value, label })),
    }));
    return { ...subject, details };
  } catch (error) {
    console.error(`The plugin did not say what a rule "${subject.on}" can choose.`, error);
    return subject;
  }
}

interface Around {
  /**
   * The condition is for everyone, and not for one contact or for who is in a campaign. Then it is
   * faster to first make a list of who did something. Use `makeRoom` before that.
   */
  everyone?: boolean;
  /** In a campaign: what the rules about an entry or another start look at, by the name of the field. */
  answers?: object;
  /** In a campaign: this run, which does not count when a rule asks whether someone is in one. */
  run?: string | Sql;
}

/**
 * Gives a transaction the memory for a list of everyone who did something. PostgreSQL otherwise reads
 * the whole list again for each contact when it expects that it does not fit. Such a list is not shared
 * between processes, because a container with PostgreSQL usually has only 64 MB for that.
 */
export const makeRoom = (transaction: Kysely<Database>) =>
  sql`
    select set_config('work_mem', '64MB', true), set_config('enable_parallel_hash', 'off', true)
  `.execute(transaction);

/** The rules of one segment cannot be used, for example because the plugin of a rule is off. */
export class UnknownRule extends Error {
  readonly on: string;

  constructor(on: string) {
    super(`Nothing knows the rule "${on}".`);
    this.on = on;
  }
}

/**
 * Turns rules into a condition on `contacts`. It is always true or false, never unknown, so "not" also
 * finds who has nothing filled in. A group without rules has nobody.
 */
export function toCondition(
  group: RuleGroup,
  subjects: Subject[],
  plugins: PluginRules,
  timeZone: string,
  now = new Date(),
  { answers = {}, run, everyone = false }: Around = {},
): Expression<SqlBool> {
  const about = new Map(subjects.map((subject) => [subject.on, subject]));
  const today = dayIn(timeZone, now);

  function ofGroup({ match, rules }: RuleGroup): RawBuilder<SqlBool> {
    if (!rules.length) {
      return sql`false`;
    }
    const parts = rules.map((item) => {
      const found = isGroup(item) ? ofGroup(item) : ofRule(item);
      return item.not ? sql`not ${found}` : found;
    });
    return sql`(${sql.join(parts, match === 'all' ? sql` and ` : sql` or `)})`;
  }

  function ofRule(rule: Rule): RawBuilder<SqlBool> {
    const subject = about.get(rule.on);
    if (!subject || !isComplete(rule, subject)) {
      throw new UnknownRule(rule.on);
    }
    if (subject.kind === 'campaign') {
      return ofCampaign(rule, run);
    }
    if (subject.kind === 'event') {
      return ofEvent(rule, { plugins, today, timeZone, everyone });
    }
    if (subject.score) {
      return sql`${ofScore(rule, subject.score)}`;
    }
    const own = valueOf(rule.on, plugins, answers);
    const field = comparedWith(rule);
    if (field !== undefined) {
      if (about.get(field)?.kind !== subject.kind) {
        throw new UnknownRule(field);
      }
      return compared(rule.is, subject.kind, own.value, valueOf(field, plugins, answers).value);
    }
    return sql`coalesce(${conditionOf(rule, subject, own, today, timeZone)}, false)`;
  }
  return ofGroup(group);
}

const columns: Record<string, string> = {
  ...{ 'contact:first_name': 'firstName', 'contact:last_name': 'lastName' },
  ...{ 'contact:email': 'email', 'contact:phone': 'phone' },
  ...{ 'contact:external_id': 'externalId', owner: 'ownerId' },
  ...{ added: 'createdAt', activity: 'activeAt' },
  ...{ unsubscribed: 'unsubscribedAt', 'unsubscribed-reason': 'unsubscribedReason' },
  'unsubscribed-cause': 'unsubscribedCause',
  ...{ blocked: 'blockedAt', 'blocked-reason': 'blockedReason' },
};

/** Where a value is. `json` is for a custom field and for an answer, which can also be a list. */
function valueOf(on: string, plugins: PluginRules, answers: object): { value: Sql; json?: Sql } {
  if (Object.hasOwn(columns, on)) {
    return { value: sql`${sql.ref(`contacts.${columns[on]}`)}` };
  }
  if (on === 'visit:last') {
    return { value: lastVisit };
  }
  const plugin = plugins.get(on);
  if (plugin && 'value' in plugin) {
    return { value: sql`(${plugin.value(sql.ref<string>('contacts.id'))})` };
  }
  const name = on.slice(on.indexOf(':') + 1);
  const all = /^(entry|start|event):/.test(on)
    ? sql`${JSON.stringify(answers)}::jsonb`
    : sql`contacts.fields`;
  return { value: sql`(${all} ->> ${name}::text)`, json: sql`(${all} -> ${name}::text)` };
}

/** One rule as a condition in SQL, for the kind of value that it is about. */
function conditionOf(
  { on, is, value: given }: Rule,
  { kind }: Subject,
  { value, json }: ReturnType<typeof valueOf>,
  today: string,
  timeZone: string,
): Sql {
  if (kind === 'tags') {
    return ofList(is, given as string[], 'contact_tags', 'tag_id');
  }
  if (kind === 'segment') {
    return ofList(is, given as string[], 'segment_members', 'segment_id');
  }
  if (is === 'empty' || is === 'filled') {
    // The code of a plugin can also give an empty text.
    const empty = sql`coalesce(${value}::text, '') = ''`;
    return is === 'empty' ? empty : sql`not ${empty}`;
  }
  switch (kind) {
    case 'text':
      return ofText(is, value, (given as string).trim());
    case 'number':
      return ofNumber(is, sql`${value}::numeric`, given as number | [number, number]);
    case 'yes-no':
      return sql`${value}::boolean = ${given as boolean}`;
    case 'owner':
      return without(is, sql`${value}::text = any(${given as string[]}::text[])`);
    case 'choice':
      return without(is, sql`${value} = any(${given as string[]}::text[])`);
    case 'choices': {
      const wanted = sql`${given as string[]}::text[]`;
      if (is === 'all') {
        return sql`${json} ?& ${wanted}`;
      }
      return without(is, sql`${json} ?| ${wanted}`);
    }
    case 'date':
      if (is.startsWith('yearly')) {
        const count = is === 'yearly-next' ? (given as number) : 0;
        return sql`substring(${value}::text from 6 for 5) = any(${birthdays(today, count)}::text[])`;
      }
      // Days as text have the right order, and no day that PostgreSQL does not know can stop it.
      return within(
        sql`${value}::text collate "C"`,
        rangeOf(is, given, today),
        (day) => sql`${day}`,
      );
    case 'date-time': {
      const range = rangeOf(is, given, today);
      const startOf = (day: string) => startOfDay(timeZone, day);
      return json
        ? within(sql`${value} collate "C"`, range, (day) => sql`${startOf(day).toISOString()}`)
        : within(value, range, (day) => sql`${startOf(day)}::timestamptz`);
    }
  }
  throw new UnknownRule(on);
}

/** Whether both are filled in and the same. */
function compared(is: Rule['is'], kind: Kind, one: Sql, other: Sql): RawBuilder<SqlBool> {
  const read = (value: Sql) => {
    if (kind === 'number') {
      return sql`${value}::numeric`;
    }
    if (kind === 'yes-no') {
      return sql`${value}::boolean`;
    }
    return kind === 'text' ? sql`lower(normalize(trim(${value}::text)))` : sql`${value}::text`;
  };
  const same = sql<SqlBool>`coalesce(${read(one)} = ${read(other)}, false)`;
  return is === 'differs' ? sql`not ${same}` : same;
}

/** Who is in one of these campaigns now, or went through all of its steps before. */
function ofCampaign({ on, is, value }: Rule, run?: string | Sql): RawBuilder<SqlBool> {
  const state =
    on === 'campaign-done'
      ? sql`reason = 'end'`
      : sql`ended_at is null and id is distinct from (${run ?? null})::uuid`;
  const found = sql<SqlBool>`exists (
    select from campaign_runs
    where contact_id = contacts.id and campaign_id = any(${value as string[]}::uuid[]) and ${state}
  )`;
  return is === 'none' ? sql`not ${found}` : found;
}

/** Who did it and when, as Vocator or the plugin of the rule finds it. */
function findEvents(on: string, where: NonNullable<Rule['where']>, plugins: PluginRules) {
  const find = emailEvents[on] ?? visitEvents[on];
  if (find) {
    return find(where);
  }
  const plugin = plugins.get(on);
  if (!plugin || !('event' in plugin)) {
    throw new UnknownRule(on);
  }
  const chosen = Object.entries(where).map(([key, { value }]) => [key, value as string[]]);
  return plugin.event.find(Object.fromEntries(chosen));
}

/** Who did something so many times in a period. */
function ofEvent(
  { on, is, value, where = {}, when }: Rule,
  {
    plugins,
    today,
    timeZone,
    everyone,
  }: { plugins: PluginRules; today: string; timeZone: string; everyone: boolean },
): RawBuilder<SqlBool> {
  const found = findEvents(on, where, plugins);
  const during = when
    ? within(
        sql`at`,
        rangeOf(when.is, when.value, today),
        (day) => sql`${startOfDay(timeZone, day)}::timestamptz`,
      )
    : sql`true`;
  const events = sql`from (${found}) event where ${during}`;
  // Someone who never did it is in no list, so "at most" and "never" are about who did it more often.
  const isOpposite = is === 'at-most' || is === 'never';
  const times = is === 'never' ? 0 : (value as number);
  const enough = sql`count(*) ${sql.raw(isOpposite ? '>' : is === 'exactly' ? '=' : '>=')} ${times}::int`;
  const who = everyone
    ? sql<SqlBool>`contacts.id in (select contact_id ${events} group by contact_id having ${enough})`
    : sql<SqlBool>`(select ${enough} ${events} and contact_id = contacts.id)`;
  return isOpposite ? sql`not ${who}` : who;
}

/** `none` is the opposite of `any`, also for someone without a value. */
const without = (is: Rule['is'], any: Sql) =>
  is === 'none' ? sql`not coalesce(${any}, false)` : any;

function ofList(is: Rule['is'], ids: string[] = [], table: string, column: string): Sql {
  // A segment in the bin has nobody in it, until someone restores it.
  const isThere = sql`and segment_id <> all(
    array(select id from segments where deleted_at is not null)
  )`;
  const own = sql`select from ${sql.table(table)} where contact_id = contacts.id
    ${table === 'segment_members' ? isThere : sql``}`;
  if (is === 'empty') {
    return sql`not exists (${own})`;
  }
  if (is === 'filled') {
    return sql`exists (${own})`;
  }
  // An id that is gone, such as a deleted tag, is text that no other one is the same as.
  const one = (id: Sql) => sql`exists (${own} and ${sql.ref(column)} = ${id})`;
  if (is === 'all') {
    return sql`(${sql.join(
      ids.map((id) => one(sql`${id}::uuid`)),
      sql` and `,
    )})`;
  }
  return without(is, one(sql`any(${ids}::uuid[])`));
}

function ofText(is: Rule['is'], value: Sql, given: string): Sql {
  const escaped = given.replace(/[\\%_]/g, '\\$&');
  // An "é" can be one character, or an "e" with an accent after it. Nobody sees the difference.
  const seen = (text: Sql) => sql`lower(normalize(${text}))`;
  const like = (pattern: string) => sql`${seen(value)} like ${seen(sql`${pattern}::text`)}`;
  const same = sql`${seen(value)} = ${seen(sql`${given}::text`)}`;
  switch (is) {
    case 'is-not':
      return sql`not coalesce(${same}, false)`;
    case 'contains':
      return like(`%${escaped}%`);
    case 'contains-not':
      return sql`not coalesce(${like(`%${escaped}%`)}, false)`;
    case 'starts':
      return like(`${escaped}%`);
    case 'ends':
      return like(`%${escaped}`);
    default:
      return same;
  }
}

function ofNumber(is: Rule['is'], value: Sql, given: number | [number, number]): Sql {
  if (Array.isArray(given)) {
    return sql`${value} between ${given[0]}::numeric and ${given[1]}::numeric`;
  }
  const wanted = sql`${given}::numeric`;
  if (is === 'more') {
    return sql`${value} > ${wanted}`;
  }
  if (is === 'less') {
    return sql`${value} < ${wanted}`;
  }
  return is === 'is-not' ? sql`${value} is distinct from ${wanted}` : sql`${value} = ${wanted}`;
}

/** From the first day until the day after the last one. Without one of them, it has no end there. */
interface Range {
  from?: string;
  until?: string;
}

function rangeOf(is: Rule['is'], given: Rule['value'], today: string): Range {
  const tomorrow = moved(today, 1);
  switch (is) {
    case 'today':
      return { from: today, until: tomorrow };
    case 'last':
      return { from: moved(today, -(given as number)), until: tomorrow };
    case 'next':
      return { from: today, until: moved(today, (given as number) + 1) };
    case 'longer-ago':
      return { until: moved(today, -(given as number)) };
    case 'before':
      return { until: given as string };
    case 'after':
      return { from: moved(given as string, 1) };
    case 'between': {
      const [from, last] = given as unknown as [string, string];
      return { from, until: moved(last, 1) };
    }
    default:
      return { from: given as string, until: moved(given as string, 1) };
  }
}

function within(value: Sql, { from, until }: Range, toSql: (day: string) => Sql): Sql {
  const parts = [
    ...(from ? [sql`${value} >= ${toSql(from)}`] : []),
    ...(until ? [sql`${value} < ${toSql(until)}`] : []),
  ];
  return sql`(${sql.join(parts, sql` and `)})`;
}

/** Another day. The calendar ends with the year 9999. */
function moved(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  const text = date.toISOString().slice(0, 10);
  return /^\d{4}-/.test(text) ? text : '9999-12-31';
}

/** Today and the days after it, without the year. In a normal year, February 29 is on the 28th. */
function birthdays(today: string, days: number) {
  const found = new Set<string>();
  for (let index = 0; index <= Math.min(days, 366); index++) {
    const day = moved(today, index);
    found.add(day.slice(5));
    if (day.endsWith('02-28') && moved(day, 1).endsWith('03-01')) {
      found.add('02-29');
    }
  }
  return [...found];
}
