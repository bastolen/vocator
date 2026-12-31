import { sql, type Kysely } from 'kysely';

import type { CampaignStepProblem, Database, User, Unchecked } from '@vocator/plugin-kit/server';

import {
  FieldsSettings,
  SegmentSettings,
  type CampaignStep,
  type FieldChange,
  type NoteSettings,
  type OwnerSettings,
  type ScoreSettings,
  type SubscriptionSettings,
  type TagsSettings,
} from './campaign-content.ts';
import { CannotGoOn, RunGone, valuesOf, type Context, type RunTools } from './campaign-runs.ts';
import { addEvent } from './contact-events.ts';
import {
  maySeeSensitive,
  readFields,
  type ContactField,
  type FieldTypes,
} from './contact-fields.ts';
import {
  Change as ContactChange,
  changeContact,
  deleteContact,
  possibleOwners,
} from './contacts.ts';
import type { PluginWays } from './duplicates.ts';
import { fieldsIn, fill } from './email-render.ts';
import { fail } from './errors.ts';
import type { FieldValue } from './field-types.ts';
import { hideSensitive, readPerson } from './merge-values.ts';
import type { Maker } from './plugin-blocks.ts';
import { sensitiveSegments } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { withContext } from './run-values.ts';
import { goneScores, isFinished, toPoints } from './score-changes.ts';
import { changeWithLine } from './score-points.ts';
import { segmentToFill } from './segment-import.ts';
import { chooseByHand } from './segments.ts';
import { dayIn } from './time-zone.ts';
import { setContactable } from './unsubscribing.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    campaignTurns: { campaignId: string; step: string; userId: string };
    campaignDeletedSteps: {
      versionId: string;
      step: string;
      /** Empty for a step without paths. */
      path: string;
      runs: number;
    };
  }
}

/**
 * The steps that change a contact. Each works in the transaction that brings the run to its next step,
 * so a change never happens twice, also not when the server stops halfway.
 */

export const changeTypes = [
  'fields',
  'tags',
  'owner',
  'segment',
  'score',
  'subscription',
  'note',
] as const;
export const changesContact = ({ type }: CampaignStep) =>
  (changeTypes as readonly string[]).includes(type);

export interface ChangeTools {
  rules: PluginRules;
  timeZone: (from?: Kysely<Database>) => Promise<string>;
  fieldTypes: FieldTypes;
  ways: PluginWays;
  maker: Maker;
}

type Change = (
  settings: Unchecked,
  run: Omit<RunTools, 'values'> & { step: string },
) => Promise<unknown>;

/** Whoever put the campaign live had to be allowed to do this, so the step itself may do it all. */
const campaignItself: Pick<User, 'may' | 'reach'> = {
  may: () => true,
  reach: () => sql<boolean>`true`,
};
const nobody = { may: () => false };

export function createContactSteps(tools: ChangeTools): Record<string, Change> {
  const { rules, timeZone, fieldTypes, ways, maker } = tools;
  const change = (
    { db, contactId, campaign, run }: Parameters<Change>[1],
    given: Parameters<typeof changeContact>[2],
  ) =>
    lasting(() =>
      changeContact(
        db,
        contactId,
        given,
        { user: campaignItself },
        { fieldTypes, ways },
        {
          campaign: { ...campaign, run },
        },
      ),
    );

  return {
    async fields({ changes }: FieldsSettings, run) {
      const all = await changeableFields(run.db);
      const { fields, ...main } = await run.db
        .selectFrom('contacts')
        .select(['fields', 'firstName', 'lastName', 'phone', 'email', 'externalId'])
        .where('id', '=', run.contactId)
        .executeTakeFirstOrThrow();
      const now = {
        ...fields,
        ...{ first_name: main.firstName, last_name: main.lastName, phone: main.phone },
        ...{ email: main.email, external_id: main.externalId },
      };
      const zone = await timeZone();
      const values: Record<string, FieldValue | null> = {};
      for (const change of changes) {
        const field = all.find(({ name }) => name === change.field);
        if (!field) {
          throw new CannotGoOn(`The field "${change.field}" is not there any more.`);
        }
        // A change can go on with what the one before it made of the same field.
        const value =
          change.how === 'text'
            ? await textFor(change.text, field, values, all, run, { maker, timeZone })
            : valueFor(change, field, { ...now, ...values }, all, run.context, zone);
        if (value !== undefined) {
          values[field.name] = value;
        }
      }
      const isMain = (name: string) => mainFields.some((field) => field.name === name);
      const given = ContactChange.safeParse({
        fields: Object.fromEntries(Object.entries(values).filter(([name]) => !isMain(name))),
        ...Object.fromEntries(
          mainFields.flatMap(({ name, key }) => (name in values ? [[key, values[name]]] : [])),
        ),
      });
      if (!given.success) {
        throw new CannotGoOn('A value does not fit in its field.');
      }
      await change(run, given.data);
    },

    tags: ({ add, remove }: TagsSettings, run) => change(run, { addTags: add, removeTags: remove }),

    async owner({ way, users }: OwnerSettings, run) {
      const ownerId = way === 'none' ? null : way === 'one' ? users[0] : await nextTurn(users, run);
      if (ownerId === undefined) {
        throw new CannotGoOn('Nobody can be the owner.');
      }
      await change(run, { ownerId });
    },

    async segment({ segment: id, way }: SegmentSettings, { db, contactId, campaign, run }) {
      // An update that runs now would otherwise not see it, and turn it back.
      const segment =
        id &&
        (await db
          .selectFrom('segments')
          .select(['id', 'name'])
          .where('id', '=', id)
          .where('deletedAt', 'is', null)
          .forUpdate()
          .executeTakeFirst());
      if (!segment) {
        throw new CannotGoOn('The segment is not there any more.');
      }
      // What a colleague or an app chose for this person stays.
      const chosen = await db
        .selectFrom('segmentChoices')
        .select('included')
        .where('segmentId', '=', id)
        .where('contactId', '=', contactId)
        .where((where) =>
          where.or([where('chosenBy', 'is not', null), where('chosenApp', 'is not', null)]),
        )
        .executeTakeFirst();
      if (chosen) {
        return;
      }
      const sensitive = await sensitiveSegments(db, rules);
      const by = { campaign: { ...campaign, run } };
      await chooseByHand(db, { ...segment, sensitive }, contactId, way, by);
    },

    async score({ changes }: ScoreSettings, { db, contactId, run }) {
      if ((await goneScores(db, changes)).length) {
        throw new CannotGoOn('A score is not there any more.');
      }
      const line = { kind: 'campaign.started', about: ['campaign', 'run'], id: run };
      await changeWithLine(db, contactId, toPoints(changes), line, await timeZone(db));
    },

    subscription: ({ way, reason }: SubscriptionSettings, { db, contactId, campaign, run }) =>
      setContactable(db, contactId, way, { reason, details: { campaign: { ...campaign, run } } }),

    async note({ text }: NoteSettings, { db, contactId, campaign, run, context }) {
      const note = await writeNote(db, contactId, text, context, { maker, timeZone });
      if (!note) {
        return;
      }
      const details = { campaign: { ...campaign, run } };
      await addEvent(db, { contactId, kind: 'note', note, details });
    },
  };
}

/**
 * Deletes the contact of a run for good, and with that every run of this person. Of this run, only how
 * many did each step stays.
 */
export async function deleteInRun(
  db: Kysely<Database>,
  contactId: string,
  { run, step, campaign }: Pick<RunTools, 'run' | 'step' | 'campaign'>,
) {
  // First the contact and then the run, as everywhere.
  await db.selectFrom('contacts').select('id').where('id', '=', contactId).forUpdate().execute();
  const now = await db
    .selectFrom('campaignRuns')
    .select(['versionId', 'contactId'])
    .where('id', '=', run)
    .where('step', '=', step)
    .where('endedAt', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  // Someone ended it meanwhile, or this contact became one with another. Then nobody is deleted.
  if (now?.contactId !== contactId) {
    throw new RunGone();
  }
  await sql`
    insert into campaign_deleted_steps (version_id, step, path, runs)
    select ${now.versionId}::uuid, step, coalesce(path, ''), 1
    from campaign_run_steps where run_id = ${run}
    union all select ${now.versionId}::uuid, ${step}, '', 1
    order by step
    on conflict (version_id, step, path)
      do update set runs = campaign_deleted_steps.runs + 1`.execute(db);
  await deleteContact(db, contactId, { user: campaignItself, campaign: { ...campaign, run } });
}

const notYours = () =>
  fail(
    403,
    'Your role does not allow everything that the steps of this campaign do. Ask a colleague who may do that to put it live.',
    'campaign-steps',
  );

/**
 * Whether someone may put these steps live. What was live already stays as it is, also when a colleague
 * who may do more made it.
 */
export async function checkSteps(
  db: Kysely<Database>,
  user: User,
  /** All of them, also those on paths. */
  next: CampaignStep[],
  last: CampaignStep[],
  rules: PluginRules,
) {
  const known = ({ id, type, settings }: CampaignStep) => JSON.stringify([id, type, settings]);
  const before = new Set(last.map(known));
  const steps = next.filter((step) => !before.has(known(step)));
  // They change every contact who comes along, and not only the own contacts of someone.
  const mayChangeAll = user.admin || user.permissions['contacts.edit'] === 'all';
  if (steps.some(changesContact) && !mayChangeAll) {
    throw notYours();
  }
  const sensitive = maySeeSensitive(user)
    ? []
    : (await readFields(db)).filter((field) => field.sensitive).map(({ name }) => name);
  for (const { type, settings } of steps) {
    if (type === 'segment') {
      await segmentToFill(db, user, rules, SegmentSettings.parse(settings).segment);
    }
    if (type === 'fields') {
      const { changes } = FieldsSettings.parse(settings);
      if (changes.some(({ field }) => sensitive.includes(field))) {
        throw notYours();
      }
    }
    if (type === 'score' && !user.may('scores.view')) {
      throw notYours();
    }
    // What is in it can leave Vocator, as with an email to contacts.
    if (type === 'colleague' && settings.to === 'address' && !user.may('emails.send')) {
      throw notYours();
    }
  }
}

/** What someone has to change before it can work, so there is no use in trying it again by itself. */
async function lasting(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    const { status, message, code } = error as { status?: number; message: string; code?: string };
    // Someone deleted or merged the contact just now. The next time, that is clear.
    if (!status || status >= 500 || code === 'no-contact') {
      throw error;
    }
    throw new CannotGoOn(message);
  }
}

type Text = NoteSettings['text'];
const piecesOf = (text: Text) => text.map((part) => (part.type === 'text' ? part.text : part));
export const tagsIn = (text: Text) => fieldsIn(piecesOf(text));

/** A text with merge tags for a field. Nothing when the field stays as it is, as with a copy. */
async function textFor(
  text: Text,
  field: Changeable,
  changed: Record<string, FieldValue | null>,
  all: Changeable[],
  { db, contactId, context }: Pick<Parameters<Change>[1], 'db' | 'contactId' | 'context'>,
  { maker, timeZone }: Pick<ChangeTools, 'maker' | 'timeZone'>,
) {
  const used = tagsIn(text);
  if (!field.sensitive && used.some((id) => isClosed(id, all, context))) {
    return;
  }
  const values = withContext(maker.plugins.values, async () => context, timeZone);
  const person = await readPerson(db, contactId, used, { values, timeZone }, changed);
  const filled = fill(piecesOf(text), person).trim();
  return (field.type === 'text' ? filled.replace(/\s+/g, ' ') : filled) || undefined;
}

/** Many people can read a note or an email, so it never has what is in a sensitive field. */
export async function writeNote(
  db: Kysely<Database>,
  contactId: string,
  text: NoteSettings['text'],
  context: Context,
  { maker, timeZone }: Pick<ChangeTools, 'maker' | 'timeZone'>,
) {
  const pieces = piecesOf(text);
  const used = fieldsIn(pieces);
  const values = withContext(maker.plugins.values, async () => context, timeZone);
  const person = await readPerson(db, contactId, used, { values, timeZone });
  const shown = await hideSensitive(db, person, used, nobody, context.entry?.fields);
  return fill(pieces, shown).trim().slice(0, 10_000);
}

/** What every contact has. The email address and the external ID say who it is, so they stay. */
const mainFields = [
  { name: 'first_name', key: 'firstName', title: 'First name', type: 'text' },
  { name: 'last_name', key: 'lastName', title: 'Last name', type: 'text' },
  { name: 'phone', key: 'phone', title: 'Phone number', type: 'phone' },
] as const;
type Changeable = Pick<ContactField, 'name' | 'title' | 'type' | 'required' | 'sensitive'>;
const changeableFields = async (db: Kysely<Database>): Promise<Changeable[]> => [
  ...mainFields.map((field) => ({ ...field, required: false, sensitive: false })),
  ...(await readFields(db)),
];

/** The new value of a field. Nothing when it stays as it is. */
export function valueFor(
  change: Exclude<FieldChange, { how: 'text' }>,
  field: Changeable,
  now: Record<string, unknown>,
  all: Changeable[],
  context: Context,
  timeZone: string,
): FieldValue | null | undefined {
  switch (change.how) {
    case 'set':
      return change.value;
    case 'empty':
      return null;
    case 'add':
      // Without this, a sum such as 0.1 + 0.2 has many digits.
      return Number(((Number(now[field.name]) || 0) + change.amount).toPrecision(12));
    case 'now': {
      const moment = Temporal.Now.zonedDateTimeISO(timeZone).add({ days: change.days });
      if (field.type === 'date-time') {
        return new Date(moment.epochMilliseconds).toISOString();
      }
      return moment.toPlainDate().toString();
    }
    case 'copy': {
      if (isClosed(change.from, all, context) && !field.sensitive) {
        return;
      }
      const [source, name = ''] = change.from.split(':');
      const value =
        source === 'contact'
          ? now[name]
          : (valuesOf(context) as Record<string, unknown>)[change.from];
      if (value === undefined || value === null || value === '') {
        return;
      }
      return fitting(value as FieldValue, field, timeZone);
    }
  }
}

/** Whether it holds what not everyone may see. An answer is as sensitive as the field it went to. */
function isClosed(from: string, all: Changeable[], { entry }: Context) {
  // The value of a choice has an ending, such as `contact:level.value`.
  const [source, name = ''] = from.replace(/\.value$/, '').split(':');
  const wanted = source === 'entry' ? entry?.fields[name] : source === 'contact' ? name : undefined;
  return all.some((field) => field.name === wanted && field.sensitive);
}

/** The same value in the form of another type. What does not fit, the check of the field refuses. */
function fitting(value: FieldValue, { type }: Changeable, timeZone: string): FieldValue {
  if (type === 'date' && typeof value === 'string' && value.includes('T')) {
    return dayIn(timeZone, new Date(value));
  }
  if (type === 'choices' && !Array.isArray(value)) {
    return [String(value)];
  }
  if (type === 'number' && typeof value === 'string' && value.trim()) {
    return Number(value);
  }
  if (type === 'text' || type === 'long-text') {
    return Array.isArray(value) ? value.join(', ') : String(value);
  }
  return value;
}

/** The next colleague of the group. Whoever cannot be an owner now misses a turn. */
async function nextTurn(
  users: string[],
  { db, campaign, step }: { db: Kysely<Database>; campaign: { id: string }; step: string },
) {
  if (!users.length) {
    return;
  }
  // Two runs at the same moment would otherwise give the same person two turns.
  await sql`select pg_advisory_xact_lock(hashtext(${campaign.id}), hashtext(${step}))`.execute(db);
  const able = new Set(
    (await possibleOwners(db).where('users.id', 'in', users).execute()).map(({ id }) => id),
  );
  const last = await db
    .selectFrom('campaignTurns')
    .select('userId')
    .where('campaignId', '=', campaign.id)
    .where('step', '=', step)
    .executeTakeFirst();
  const after = users.indexOf(last?.userId ?? '') + 1;
  const userId = [...users.slice(after), ...users.slice(0, after)].find((id) => able.has(id));
  if (!userId) {
    return;
  }
  await db
    .insertInto('campaignTurns')
    .values({ campaignId: campaign.id, step, userId })
    .onConflict((conflict) => conflict.columns(['campaignId', 'step']).doUpdateSet({ userId }))
    .execute();
  return userId;
}

export const say = (text: string, nl: string): CampaignStepProblem => ({ text, texts: { nl } });

export const hasText = (text: NoteSettings['text']) =>
  text.some((part) => part.type === 'field' || part.text.trim());

const sensitiveOnly = (title: string) =>
  say(
    `A sensitive field can only go to another sensitive field, and ${title} is not.`,
    `Een gevoelig veld kan alleen naar een ander gevoelig veld, en ${title} is dat niet.`,
  );

/** What is still missing in the settings, or gone since someone chose it. */
export const changeProblems = {
  async fields({ changes }: FieldsSettings, { db }: { db: Kysely<Database> }) {
    if (!changes.length) {
      return [say('Choose a field to change.', 'Kies een veld om te wijzigen.')];
    }
    const all = await changeableFields(db);
    return changes.flatMap((change) => {
      const field = all.find(({ name }) => name === change.field);
      if (!change.field) {
        return say('Choose a field to change.', 'Kies een veld om te wijzigen.');
      }
      if (!field) {
        return say(
          `The field ${change.field} is not there any more. Choose another one.`,
          `Het veld ${change.field} is er niet meer. Kies een ander.`,
        );
      }
      const title = `\u2068${field.title}\u2069`;
      if (change.how === 'empty' && field.required) {
        return say(`The field ${title} cannot be empty.`, `Het veld ${title} kan niet leeg zijn.`);
      }
      const isMissing =
        (change.how === 'set' && (change.value === null || change.value === '')) ||
        (change.how === 'text' && !hasText(change.text)) ||
        (change.how === 'copy' && !change.from) ||
        (change.how === 'add' && !change.amount);
      if (isMissing) {
        return say(`Fill in the field ${title}.`, `Vul het veld ${title} in.`);
      }
      const isWrong =
        (change.how === 'add' && field.type !== 'number') ||
        (change.how === 'text' && field.type !== 'text' && field.type !== 'long-text') ||
        (change.how === 'now' && field.type !== 'date' && field.type !== 'date-time');
      if (isWrong) {
        return say(
          `Choose again what happens with ${title}.`,
          `Kies opnieuw wat er met ${title} gebeurt.`,
        );
      }
      const isClosedHere =
        change.how === 'text' && tagsIn(change.text).some((id) => isClosed(id, all, {} as Context));
      if (isClosedHere && !field.sensitive) {
        return sensitiveOnly(title);
      }
      const [source, name] = change.how === 'copy' ? change.from.split(':') : [];
      if (source !== 'contact') {
        return [];
      }
      if (name === 'email' || name === 'external_id') {
        return [];
      }
      const from = all.find((field) => field.name === name);
      if (!from) {
        return say(
          `The field to copy to ${title} is not there any more.`,
          `Het veld om naar ${title} te kopiëren is er niet meer.`,
        );
      }
      if (!from.sensitive || field.sensitive) {
        return [];
      }
      return sensitiveOnly(title);
    });
  },

  tags: ({ add, remove }: TagsSettings) =>
    add.length + remove.length ? [] : [say('Choose at least one tag.', 'Kies minstens één tag.')],

  async owner({ way, users }: OwnerSettings, { db }: { db: Kysely<Database> }) {
    if (way === 'none') {
      return [];
    }
    if (!users.length) {
      return [say('Choose a colleague.', 'Kies een collega.')];
    }
    const able = await possibleOwners(db).where('users.id', 'in', users).execute();
    if (able.length === users.length) {
      return [];
    }
    return [
      say(
        'Someone you chose cannot be an owner any more. Choose someone else.',
        'Iemand die je koos kan geen eigenaar meer zijn. Kies iemand anders.',
      ),
    ];
  },

  async segment({ segment }: SegmentSettings, { db }: { db: Kysely<Database> }) {
    if (!segment) {
      return [say('Choose a segment.', 'Kies een segment.')];
    }
    const found = await db
      .selectFrom('segments')
      .select('id')
      .where('id', '=', segment)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (found) {
      return [];
    }
    return [
      say(
        'This segment was deleted. Choose another one.',
        'Dit segment is verwijderd. Kies een ander.',
      ),
    ];
  },

  async score({ changes }: ScoreSettings, { db }: { db: Kysely<Database> }) {
    if (!isFinished(changes)) {
      return [say('Choose a score and fill in the points.', 'Kies een score en vul de punten in.')];
    }
    if (!(await goneScores(db, changes)).length) {
      return [];
    }
    return [
      say('A score was deleted. Choose another one.', 'Een score is verwijderd. Kies een andere.'),
    ];
  },

  subscription: ({ way, reason }: SubscriptionSettings) =>
    way === 'unsubscribed' || reason?.trim()
      ? []
      : [say('Fill in why they get emails again.', 'Vul in waarom ze weer e-mails krijgen.')],

  note: ({ text }: NoteSettings) =>
    hasText(text) ? [] : [say('Write the note.', 'Schrijf de notitie.')],
};
