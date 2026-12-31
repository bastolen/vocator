import type { Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { maySeeSensitive } from './contact-fields.ts';
import { markUnknown } from './email-events.ts';
import type { EmailFollowing } from './email-following.ts';
import { fail } from './errors.ts';
import { notAllowed } from './permissions.ts';
import { readSubjects, type PluginRules } from './rule-query.ts';
import {
  allRules,
  areSame,
  goneFrom,
  isComplete,
  isGoodWhen,
  isGroup,
  mostRules,
  operatorsOf,
  type Rule,
  type RuleGroup,
  type Subject,
} from './rules.ts';
import { segmentsIn } from './segment-uses.ts';

/** What rules can be about for this person, for the screens that make them. */
export async function aboutRules(
  db: Kysely<Database>,
  user: User,
  { rules: plugins, following }: { rules: PluginRules; following: EmailFollowing['current'] },
) {
  const seesSegments = user.may('segments.view');
  const subjects = await markUnknown(db, await readSubjects(db, plugins), following);
  const tags = await db
    .selectFrom('tags')
    .select(['id', 'name'])
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  // Also who cannot sign in any more, because their contacts can still have them as the owner.
  const owners = await db.selectFrom('users').select(['id', 'name']).orderBy('name').execute();
  const segments = seesSegments
    ? await db
        .selectFrom('segments')
        .select(['id', 'name'])
        .where('deletedAt', 'is', null)
        .orderBy((row) => row.fn('lower', ['name']))
        .execute()
    : [];
  const closed = await findClosed(db, user, plugins);
  return {
    subjects: subjects
      .filter(
        ({ sensitive, kind }) =>
          (!sensitive || maySeeSensitive(user)) && (kind !== 'segment' || seesSegments),
      )
      .map((subject) => (isOpen(subject, user) ? subject : withoutChoices(subject))),
    ...{ tags, owners },
    segments: segments.filter(({ id }) => !closed.has(id)),
  };
}

/**
 * The segments with a rule about a sensitive field, or about another segment like that. Who is in it
 * would give the value away.
 */
export async function sensitiveSegments(db: Kysely<Database>, plugins: PluginRules) {
  const found = new Set<string>();
  const subjects = await readSubjects(db, plugins);
  // A segment that someone restored can have a rule about a field that is gone, which was sensitive.
  const harmless = await db
    .selectFrom('contactFields')
    .select('name')
    .where('deletedAt', 'is not', null)
    .where('sensitive', '=', false)
    .execute();
  const open = new Set(harmless.map(({ name }) => `contact:${name}`));
  const known = new Map(subjects.map(({ on, sensitive }) => [on, sensitive]));
  const isAboutSensitive = (on: string) =>
    known.get(on) ?? (on.startsWith('contact:') && !open.has(on));
  // Also the ones in the bin, because what they say about people still is in the timelines.
  const segments = await db.selectFrom('segments').select(['id', 'rules']).execute();
  for (let before = -1; before < found.size;) {
    before = found.size;
    for (const { id, rules } of segments) {
      const isSensitive =
        allRules(rules).some(({ on }) => isAboutSensitive(on)) ||
        segmentsIn(rules).some((other) => found.has(other));
      if (isSensitive) {
        found.add(id);
      }
    }
  }
  return found;
}

/** The segments that someone may not look into. */
export const findClosed = async (
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
) => (maySeeSensitive(user) ? new Set<string>() : sensitiveSegments(db, plugins));

export const isOpen = ({ permission }: Subject, user: Pick<User, 'may'>) =>
  !permission || user.may(permission);

/** Someone still sees that there is a rule about it, but not what it chose. Nor which score it is. */
export const withoutChoices = ({ details = [], score, ...subject }: Subject): Subject => ({
  ...{ ...subject, closed: true, ...(score && { title: '', options: [] }) },
  details: details.map((detail) => ({ ...detail, options: [] })),
});

/**
 * Refuses rules that Vocator does not understand, or that this person may not use. A rule in `old` was
 * there already, so it can stay when someone changes the others.
 */
export async function checkUse(
  db: Kysely<Database>,
  rules: RuleGroup,
  user: Pick<User, 'may'>,
  plugins: PluginRules,
  old?: RuleGroup,
) {
  const subjects = await readSubjects(db, plugins);
  if (allRules(rules).length > mostRules || !isWellMade(rules)) {
    throw wrongRules();
  }
  for (const { rule, path } of withPaths(rules)) {
    const subject = subjects.find(({ on }) => on === rule.on);
    if (!subject) {
      throw wrongRules(`${path}.on`, 'A rule cannot be about this.');
    }
    if (!isComplete(rule, subject) || !hasOptions(subject, rule.value)) {
      const known = operatorsOf(subject);
      if (known.includes(rule.is) && !isGoodWhen(rule.when)) {
        throw wrongRules(`${path}.when`, 'This period does not fit.');
      }
      throw known.includes(rule.is)
        ? wrongRules(`${path}.value`, `This value does not fit "${rule.is}".`)
        : wrongRules(`${path}.is`, `This can be: ${known.join(', ')}.`);
    }
    if (subject.sensitive && !maySeeSensitive(user)) {
      throw notAllowed();
    }
    const wasThere = old && allRules(old).some((one) => areSame({ ...one, not: rule.not }, rule));
    if (!wasThere && !isOpen(subject, user)) {
      throw notAllowed();
    }
    const gone = goneFrom(rule, subject);
    if (gone) {
      throw wrongRules(`${path}.where.${gone}`, 'Something that you chose here is not there.');
    }
  }
  const wanted = allRules(rules).filter(({ on }) => on === 'segment');
  if (!wanted.length) {
    return subjects;
  }
  if (!user.may('segments.view')) {
    throw notAllowed();
  }
  const closed = await findClosed(db, user, plugins);
  const segments = await db
    .selectFrom('segments')
    .select('id')
    .where('deletedAt', 'is', null)
    .execute();
  for (const id of segmentsIn(rules)) {
    if (closed.has(id)) {
      throw notAllowed();
    }
    if (!segments.some((segment) => segment.id === id)) {
      throw noSegment();
    }
  }
  return subjects;
}

/** Only the list around everything can be empty. The screens have no words for "or not". */
const isWellMade = ({ match, rules }: RuleGroup): boolean =>
  rules.every(
    (item) =>
      !(match === 'any' && item.not) &&
      (!isGroup(item) || (item.rules.length > 0 && isWellMade(item))),
  );

const hasOptions = ({ kind, options }: Subject, value: unknown) =>
  (kind !== 'choice' && kind !== 'choices') ||
  !Array.isArray(value) ||
  value.every((wanted) => options.some((option) => option.value === wanted));

export const noSegment = () => fail(404, 'This segment does not exist.', 'no-segment');
/** With where it is, for other systems. The screens show it at the rule itself. */
const wrongRules = (field = 'rules', message = 'The groups do not fit together.') =>
  Object.assign(fail(400, 'A rule is not finished.', 'segment-rules'), {
    errors: [{ field, message }],
  });

/** Every rule with its place, such as `rules.rules.0`. */
const withPaths = ({ rules }: RuleGroup, start = 'rules'): { rule: Rule; path: string }[] =>
  rules.flatMap((item, index) => {
    const path = `${start}.rules.${index}`;
    return isGroup(item) ? withPaths(item, path) : [{ rule: item, path }];
  });
