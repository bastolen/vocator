import { useEffect, useMemo, useState, type ComponentType } from 'react';

import type { Contact, Unchecked } from '@vocator/plugin-kit/screen';
import { Tag, useLanguage, useWords } from '@vocator/ui-kit';

import { ShownValue } from '../fields/field-value.tsx';
import type { ContactField } from '../fields/use-fields.ts';
import { usePluginParts, type AddedPart } from '../plugin-parts.tsx';
import { levelOf, useShownTitle, type Score } from '../scores/use-scores.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import type { ListedContact } from './use-contacts.ts';
import { contactWords } from './words.ts';

/** A column that someone can choose. Those of Vocator are made in the same way as those of plugins. */
export interface ContactColumn {
  id: string;
  title: string;
  /** Whether people see it before they choose. */
  atFirst?: boolean;
  load?: (ids: string[]) => Promise<Record<string, unknown>>;
  /** Whether the list can be in the order of it. */
  sortable?: boolean;
  Cell?: ComponentType<{ contact: ListedContact; value: Unchecked }>;
  /** The plugin that adds it. */
  part?: AddedPart<'contacts.column'>;
}

function Quiet({ children }: { children: string | null }) {
  return <bdi className="wrap-anywhere text-text-muted">{children}</bdi>;
}

/** The page of the contact has the whole date too, for who cannot point at it. */
function Moment({ at }: { at: string }) {
  const when = useWhen();
  const { date } = useLanguage();
  return (
    <time
      dateTime={at}
      title={date(at, { dateStyle: 'full', timeStyle: 'short' })}
      className="text-text-muted"
    >
      {when.moment(at)}
    </time>
  );
}

function Added({ contact }: { contact: Contact }) {
  return <Moment at={contact.createdAt} />;
}

function LastActivity({ contact: { activeAt } }: { contact: Contact }) {
  const { noActivity } = useWords(contactWords);
  return activeAt ? <Moment at={activeAt} /> : <Quiet>{noActivity}</Quiet>;
}

export function Tags({ contact: { tags } }: { contact: Contact }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <Tag key={tag}>{tag}</Tag>
      ))}
    </span>
  );
}

/** Numbers and addresses read from left to right in every language. */
function LeftToRight({ children }: { children: string | null }) {
  return (
    <span dir="ltr" className="wrap-anywhere text-text-muted">
      {children}
    </span>
  );
}

function Email({ contact }: { contact: Contact }) {
  return <LeftToRight>{contact.email}</LeftToRight>;
}
function Phone({ contact }: { contact: Contact }) {
  return <LeftToRight>{contact.phone}</LeftToRight>;
}
function ExternalId({ contact }: { contact: Contact }) {
  return <LeftToRight>{contact.externalId}</LeftToRight>;
}
function Owner({ contact }: { contact: Contact }) {
  return <Quiet>{contact.owner}</Quiet>;
}

const columnOf = (field: ContactField): ContactColumn => ({
  ...{ id: `field:${field.name}`, title: field.title },
  Cell: ({ contact }) => (
    <span className="text-text-muted">
      <ShownValue field={field} value={contact.fields[field.name]} />
    </span>
  ),
});

/** The points, with the level that those give. */
export function Points({ contact, score }: { contact: ListedContact; score: Score }) {
  const { number } = useLanguage();
  const { noScore } = useWords(contactWords);
  const shown = useShownTitle();
  if (!contact.scores) {
    return <Quiet>{noScore}</Quiet>;
  }
  const points = contact.scores[score.name] ?? 0;
  const level = levelOf(score.levels, points);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {/* The space is for a screen reader, which otherwise reads both as one word. */}
      <bdi className="tabular-nums">{number(points)}</bdi>{' '}
      {level && <Tag>{shown(level.title)}</Tag>}
    </span>
  );
}

/** What the column of a score is called in the address and for the server. */
export const columnOfScore = ({ name }: Pick<Score, 'name'>) => `score:${name}` as const;

/** Every column besides the name, which is always there. */
export function useColumns(fields?: ContactField[], scores?: Score[]): ContactColumn[] {
  const text = useWords(contactWords);
  const { email } = useWords(words);
  const added = usePluginParts('contacts.column');
  // The same component every time, or React would make every cell again.
  const about = JSON.stringify(fields ?? []);
  const custom = useMemo(() => (JSON.parse(about) as ContactField[]).map(columnOf), [about]);
  const shown = useShownTitle();
  const aboutScores = JSON.stringify(scores ?? []);
  const points = useMemo(
    () =>
      (JSON.parse(aboutScores) as Score[]).map((score): ContactColumn => ({
        ...{ id: columnOfScore(score), title: shown(score.title), sortable: true },
        Cell: ({ contact }) => <Points contact={contact} score={score} />,
      })),
    [aboutScores, shown],
  );
  return [
    { id: 'email', title: email, Cell: Email },
    { id: 'phone', title: text.phone, atFirst: true, Cell: Phone },
    { id: 'externalId', title: text.externalId, Cell: ExternalId },
    { id: 'tags', title: text.tags, atFirst: true, Cell: Tags },
    { id: 'owner', title: text.owner, atFirst: true, Cell: Owner },
    { id: 'activity', title: text.lastActivity, atFirst: true, sortable: true, Cell: LastActivity },
    { id: 'added', title: text.added, atFirst: true, sortable: true, Cell: Added },
    ...points,
    ...custom,
    ...added.map((part) => ({
      ...{ id: part.id, title: part.title, part },
      ...(part.code && { load: part.code.load, Cell: part.code.Cell }),
    })),
  ];
}

/** What the columns of plugins show for these contacts. Each column gets it for all of them at once. */
export function useColumnValues(columns: ContactColumn[], contacts: Contact[]) {
  const [values, setValues] = useState<Record<string, Record<string, unknown> | 'failed'>>({});
  const loading = columns.filter(({ load }) => load);
  const wanted = loading.map(({ id }) => id).join();
  const now = useNewest(loading);
  useEffect(() => {
    let current = true;
    const ids = contacts.map(({ id }) => id);
    for (const { id, load } of now.current) {
      // Also when it throws before it gives a promise.
      void Promise.resolve()
        .then(() => (ids.length ? sure(load)(ids) : {}))
        .catch(() => 'failed' as const)
        .then((found) => current && setValues((all) => ({ ...all, [id]: found })));
    }
    return () => {
      current = false;
    };
  }, [wanted, contacts, now]);
  return values;
}
