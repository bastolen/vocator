import { ArrowsMergeIcon, CopyIcon } from '@phosphor-icons/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { api } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Card,
  Content,
  Empty,
  Page,
  Pages,
  Row,
  Stack,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { Tags } from '../contacts/columns.tsx';
import { useAboutContacts, useNameOf, type AboutContacts } from '../contacts/use-contacts.ts';
import { contactWords } from '../contacts/words.ts';
import { ShownValue } from '../fields/field-value.tsx';
import { useNewest } from '../use-newest.ts';
import { useQuickTask } from '../use-task.ts';
import { words } from '../words.ts';
import {
  usePossibleDuplicates,
  useReasons,
  type PossibleContact,
  type PossiblePair,
} from './use-duplicates.ts';
import { duplicateWords } from './words.ts';

/** The pairs of contacts that may be the same person. */
export function DuplicatesPage() {
  const text = useWords(duplicateWords);
  const { number } = useLanguage();
  const [values, setValues] = useSearchParams();
  const contactId = values.get('contact') ?? undefined;
  const page = Math.max(1, Math.trunc(Number(values.get('page'))) || 1);
  const about = useAboutContacts().data;
  const { data, state, offline, current, reload } = usePossibleDuplicates(page, contactId);
  const top = useRef<HTMLDivElement>(null);
  const goTo = (page: number, replace = false) => {
    const next = new URLSearchParams(values);
    if (page > 1) {
      next.set('page', String(page));
    } else {
      next.delete('page');
    }
    setValues(next, { replace });
  };
  // The last pair of the last page is gone.
  const last = data && Math.max(1, Math.ceil(data.total / data.pageSize));
  const goNow = useNewest(goTo);
  useEffect(() => {
    if (current && last && page > last) {
      goNow.current(last, true);
    }
  }, [current, last, page, goNow]);
  return (
    <Page
      title={text.possible}
      count={data?.total ? text.pairs(data.total, number(data.total)) : undefined}
      intro={contactId ? text.ofOne : text.possibleIntro}
      back={contactId ? `/contacts/${contactId}` : undefined}
      actions={
        contactId && (
          <Button kind="second" to="/contacts/duplicates">
            {text.all}
          </Button>
        )
      }
    >
      <div ref={top} tabIndex={-1} className="outline-none">
        <Content state={state} offline={offline} data={data} onRetry={reload}>
          {({ pairs, total, pageSize }) =>
            total ? (
              <Stack>
                {pairs.map((pair) => (
                  <Pair
                    key={pair.contacts.map(({ id }) => id).join()}
                    pair={pair}
                    about={about}
                    reload={reload}
                    onGone={() => top.current?.focus()}
                  />
                ))}
                {total > pageSize && (
                  <Pages
                    page={page}
                    pageSize={pageSize}
                    total={total}
                    onPage={(page) => goTo(page)}
                  />
                )}
              </Stack>
            ) : (
              <Empty icon={CopyIcon} title={text.noPairs}>
                {text.noPairsText}
              </Empty>
            )
          }
        </Content>
      </div>
    </Page>
  );
}

function Pair({
  pair: { contacts, reasons },
  about,
  reload,
  onGone,
}: {
  pair: PossiblePair;
  about?: AboutContacts;
  reload: () => void;
  onGone: () => void;
}) {
  const text = useWords(duplicateWords);
  const nameOf = useNameOf();
  const explain = useReasons(about?.fields);
  const quickly = useQuickTask();
  const names = contacts.map((contact) => `\u2068${nameOf(contact)}\u2069`) as [string, string];
  const decide = (different: boolean) =>
    quickly(async () => {
      const json = { ids: contacts.map(({ id }) => id), different };
      await api('/duplicates/different', { method: 'PUT', json });
      reload();
      if (!different) {
        return;
      }
      // The button goes away with the pair, so go on from the top of the list.
      onGone();
      toast({
        ...{ title: text.differentFor(...names), detail: text.leftList },
        action: { label: text.undo, onClick: () => void decide(false) },
      });
    });
  const compared = reasons.flatMap(({ fields }) => fields.map(({ name }) => name));
  return (
    <Card role="group" aria-label={names.join(', ')}>
      <Row className="mb-4 justify-between gap-3">
        <p className="min-w-0 font-medium">{explain(reasons).join('. ')}</p>
        {contacts.every(({ mayEdit }) => mayEdit) && (
          <Row className="gap-2">
            <Button
              kind="second"
              aria-label={text.differentFor(...names)}
              onClick={() => void decide(true)}
            >
              {text.different}
            </Button>
            {contacts.every(({ mayDelete }) => mayDelete) && (
              <Button
                kind="second"
                icon={ArrowsMergeIcon}
                aria-label={text.mergeFor(...names)}
                to={`/contacts/merge/${contacts.map(({ id }) => id).join('/')}`}
              >
                {text.merge}
              </Button>
            )}
          </Row>
        )}
      </Row>
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {contacts.map((contact) => (
          <Side
            key={contact.id}
            contact={contact}
            about={about}
            // What is empty for both says nothing.
            hasAny={(value) => contacts.some((contact) => value(contact))}
            compared={compared}
          />
        ))}
      </div>
    </Card>
  );
}

/** One of the two, with what helps to see whether they are the same. */
function Side({
  contact,
  about,
  hasAny,
  compared,
}: {
  contact: PossibleContact;
  about?: AboutContacts;
  hasAny: (value: (contact: PossibleContact) => unknown) => boolean;
  compared: string[];
}) {
  const text = useWords(contactWords);
  const own = useWords(words);
  const { date } = useLanguage();
  const nameOf = useNameOf();
  const empty = <span className="text-text-muted">{text.empty}</span>;
  const plain = (value: string | null) => (value ? <bdi dir="ltr">{value}</bdi> : empty);
  const lines: [string, ReactNode, boolean?][] = [
    [own.email, plain(contact.email), hasAny(({ email }) => email)],
    [text.phone, plain(contact.phone), hasAny(({ phone }) => phone)],
    [text.externalId, plain(contact.externalId), hasAny(({ externalId }) => externalId)],
    ...(about?.fields ?? [])
      .filter(({ name }) => compared.includes(name))
      .map((field): [string, ReactNode] => {
        const value = contact.fields[field.name];
        return [field.title, value === undefined ? empty : <ShownValue {...{ field, value }} />];
      }),
    [
      text.tags,
      contact.tags.length ? (
        <Tags contact={contact} />
      ) : (
        <span className="text-text-muted">{text.noTags}</span>
      ),
      hasAny(({ tags }) => tags.length),
    ],
    [text.contactSince, date(contact.createdAt, { dateStyle: 'long' })],
  ];
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-3">
        <Avatar name={nameOf(contact)} size={40} />
        <TextLink
          alone
          to={`/contacts/${contact.id}`}
          className="min-w-0 text-[15px] wrap-anywhere text-text"
        >
          <bdi>{nameOf(contact)}</bdi>
        </TextLink>
      </div>
      <dl className="grid grid-cols-[minmax(90px,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        {lines.map(
          ([name, value, isShown = true]) =>
            isShown && (
              <div key={name} className="contents">
                <dt className="text-text-muted">{name}</dt>
                <dd className="min-w-0 wrap-anywhere">{value}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
