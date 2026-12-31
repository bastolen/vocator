import { FileArrowDownIcon, PlusIcon, UsersIcon } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

import { api, useUser, isOffline } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Content,
  Dialog,
  Empty,
  List,
  ListItem,
  Pages,
  Row,
  SearchField,
  Segmented,
  Stack,
  Table,
  TextLink,
  useWords,
} from '@vocator/ui-kit';

import { exportWords } from '../contacts/export-words.ts';
import { ExportDialog } from '../contacts/export.tsx';
import { useNameOf, useSearch } from '../contacts/use-contacts.ts';
import { readPage } from '../list-address.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { ByHandMenu, useByHand } from './by-hand.tsx';
import type { Segment, Someone } from './use-segments.ts';
import { segmentWords } from './words.ts';

interface Member extends Someone {
  joinedAt: string | null;
  /** What someone chose by hand, if anything. */
  included: boolean | null;
}

/** Loads one page of a list. What was there stays until there is something new. */
export function usePage<Answer>(path: string, asked: object) {
  const wanted = JSON.stringify(asked);
  const [answer, setAnswer] = useState<{ data?: Answer; failed?: unknown }>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    api<Answer>(path, { json: JSON.parse(wanted), signal: stop.signal }).then(
      (data) => !stop.signal.aborted && setAnswer({ data }),
      (failed) => !stop.signal.aborted && setAnswer({ failed }),
    );
    return () => stop.abort();
  }, [path, wanted, round]);
  const reload = useCallback(() => setRound((round) => round + 1), []);
  const { data, failed } = answer;
  const state = failed ? 'failed' : data ? 'ready' : 'loading';
  const offline = isOffline(failed);
  return { data, offline, state: state as 'failed' | 'ready' | 'loading', reload };
}

/** The page is in the address, like in every list. */
function useAddress() {
  const [values, setValues] = useSearchParams();
  const change = (name: string, value?: string) =>
    setValues((values) => {
      if (name !== 'page') {
        values.delete('page');
      }
      if (value) {
        values.set(name, value);
      } else {
        values.delete(name);
      }
      return values;
    });
  const page = readPage(values);
  return {
    ...{ values, page, change },
    onPage: (page: number) => change('page', page > 1 ? String(page) : undefined),
  };
}

/** A name with a picture, which goes to the page of the contact. */
function Name({ person }: { person: Someone }) {
  const name = useNameOf()(person);
  const { firstName, lastName, email } = person;
  return (
    <span className="flex min-w-44 items-center gap-3">
      <Avatar name={name} size={40} />
      <span className="min-w-0">
        <TextLink
          alone
          to={`/contacts/${person.id}`}
          className="text-[15px] wrap-anywhere text-text"
        >
          <bdi>{name}</bdi>
        </TextLink>
        {(firstName || lastName) && (
          <bdi className="block text-small wrap-anywhere text-text-muted">{email}</bdi>
        )}
      </span>
    </span>
  );
}

const shows = ['in', 'added', 'removed'] as const;
type Show = (typeof shows)[number];

/** Who is in the segment, and who someone added or removed by hand. */
export function SegmentPeople({ segment, onChanged }: { segment: Segment; onChanged: () => void }) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const nameOf = useNameOf();
  const when = useWhen();
  const phone = usePhone();
  const file = useWords(exportWords);
  const { may } = useUser();
  const mayEdit = may('segments.edit');
  const [exports, setExports] = useState(false);
  const { values, page, change, onPage } = useAddress();
  const show = shows.find((show) => show === values.get('show')) ?? 'in';
  const found = usePage<{ people: Member[]; total: number; pageSize: number }>(
    `/segments/${segment.id}/people`,
    { show, page },
  );
  const [adding, setAdding] = useState(false);
  function reload() {
    found.reload();
    onChanged();
  }
  const how = ({ included }: Member) => (included === null ? text.byRules : text.byHand);
  const more = (person: Member) => {
    const name = nameOf(person);
    return (
      <ByHandMenu
        segment={segment}
        contact={{ id: person.id, name }}
        label={name}
        included={person.included}
        isIn={person.joinedAt !== null}
        onDone={reload}
      />
    );
  };
  const add = mayEdit && (
    <Button kind="second" icon={PlusIcon} onClick={() => setAdding(true)}>
      {text.addSomeone}
    </Button>
  );
  return (
    <Stack>
      <Row className="justify-between">
        <Segmented<Show>
          label={text.show}
          value={show}
          onChange={(show) => change('show', show === 'in' ? undefined : show)}
          options={[
            { value: 'in', label: text.in },
            { value: 'added', label: text.addedByHand },
            { value: 'removed', label: text.removedByHand },
          ]}
        />
        <Row>
          {may('contacts.export') && show === 'in' && found.data && found.data.total > 0 && (
            <Button kind="second" icon={FileArrowDownIcon} onClick={() => setExports(true)}>
              {file.export}
            </Button>
          )}
          {add}
        </Row>
      </Row>
      <Content state={found.state} offline={found.offline} data={found.data} onRetry={found.reload}>
        {({ people, total, pageSize }) =>
          !total ? (
            <Empty
              icon={UsersIcon}
              title={
                { in: text.nobody, added: text.nobodyAdded, removed: text.nobodyRemoved }[show]
              }
            >
              {show === 'in' ? text.nobodyText : text.byHandText}
            </Empty>
          ) : (
            <Stack>
              {phone ? (
                <List>
                  {people.map((person) => (
                    <ListItem
                      key={person.id}
                      title={<Name person={person} />}
                      after={mayEdit ? more(person) : how(person)}
                    />
                  ))}
                </List>
              ) : (
                <Table
                  roomy
                  label={text.people}
                  rows={people}
                  rowId={({ id }) => id}
                  rowLabel={nameOf}
                  columns={[
                    {
                      ...{ id: 'name', title: text.contact, width: '45%' },
                      cell: (person) => <Name person={person} />,
                    },
                    ...(show === 'removed'
                      ? []
                      : [
                          {
                            ...{ id: 'since', title: text.since },
                            cell: ({ joinedAt }: Member) => (
                              <span className="text-text-muted">
                                {joinedAt && when.moment(joinedAt)}
                              </span>
                            ),
                          },
                        ]),
                    {
                      ...{ id: 'how', title: text.how },
                      cell: (person) => <span className="text-text-muted">{how(person)}</span>,
                    },
                    ...(mayEdit
                      ? [
                          {
                            id: 'more',
                            title: own.actions,
                            hideTitle: true,
                            width: '7%',
                            cell: more,
                          },
                        ]
                      : []),
                  ]}
                />
              )}
              {total > pageSize && <Pages {...{ page, pageSize, total, onPage }} />}
            </Stack>
          )
        }
      </Content>
      {exports && (
        <ExportDialog
          target={{
            ...{ query: '', anonymous: false },
            rules: { match: 'all', rules: [{ on: 'segment', is: 'any', value: [segment.id] }] },
          }}
          selected={found.data?.total ?? 0}
          name={segment.name}
          onClose={() => setExports(false)}
        />
      )}
      {adding && <AddSomeone segment={segment} onClose={() => setAdding(false)} onAdded={reload} />}
    </Stack>
  );
}

/** Searches all contacts. It stays open, so someone can add more people. */
function AddSomeone({
  segment,
  onClose,
  onAdded,
}: {
  segment: Segment;
  onClose: () => void;
  onAdded: () => void;
}) {
  const text = useWords(segmentWords);
  const nameOf = useNameOf();
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 200);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useSearch({ query, sort: 'activity', down: true, page: 1, anonymous: false });
  const choose = useByHand(onAdded);
  return (
    <Dialog
      large
      open
      onClose={onClose}
      title={text.addSomeone}
      intro={text.addSomeoneText}
      actions={
        <Button type="button" onClick={onClose}>
          {text.close}
        </Button>
      }
    >
      <SearchField
        label={text.search}
        autoComplete="off"
        autoFocus
        className="w-full"
        value={typed}
        maxLength={200}
        onChange={({ target }) => setTyped(target.value)}
      />
      <Content
        state={found.state}
        offline={found.offline}
        data={found.data}
        onRetry={found.onRetry}
      >
        {({ contacts }) => (
          <>
            <p role="status" className={contacts.length ? 'sr-only' : 'text-text-muted'}>
              {contacts.length ? '' : text.nobodyFound}
            </p>
            <List>
              {contacts.slice(0, 8).map((contact) => {
                const name = nameOf(contact);
                const isAdded = added.includes(contact.id);
                return (
                  <ListItem
                    key={contact.id}
                    before={<Avatar name={name} size={40} />}
                    title={name}
                    detail={contact.firstName || contact.lastName ? contact.email : null}
                    after={
                      <Button
                        type="button"
                        kind="second"
                        aria-disabled={isAdded}
                        aria-label={isAdded ? undefined : text.addPerson(`\u2068${name}\u2069`)}
                        onClick={() => {
                          if (isAdded) {
                            return;
                          }
                          setAdded([...added, contact.id]);
                          void choose({ segment, contact: { id: contact.id, name } }, 'in');
                        }}
                      >
                        {isAdded ? text.isAdded : text.add}
                      </Button>
                    }
                  />
                );
              })}
            </List>
          </>
        )}
      </Content>
    </Dialog>
  );
}
