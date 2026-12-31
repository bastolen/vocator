import { ArrowsMergeIcon, UsersIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, ApiError, useApi } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Content,
  Details,
  Dialog,
  Empty,
  Notice,
  Page,
  Radios,
  Section,
  Stack,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { FieldValue } from '../../../server/src/field-types.ts';
import {
  useAboutContacts,
  useNameOf,
  type AboutContacts,
  type OneContact,
} from '../contacts/use-contacts.ts';
import { contactWords } from '../contacts/words.ts';
import { ShownValue } from '../fields/field-value.tsx';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { duplicateWords } from './words.ts';

type Two<Value> = readonly [Value, Value];

const isAnonymous = ({ email, externalId }: OneContact) => !email && !externalId;

/** Two contacts next to each other, to choose per field what stays. */
export function MergePage() {
  const { one, other } = useParams();
  return <LoadedPair key={`${one} ${other}`} ids={[sure(one), sure(other)]} />;
}

/** Loads both, and shows the one that most likely has the right details first. */
function LoadedPair({ ids }: { ids: Two<string> }) {
  const text = useWords(duplicateWords);
  const one = useApi<OneContact>(`/contacts/${ids[0]}`);
  const other = useApi<OneContact>(`/contacts/${ids[1]}`);
  const about = useAboutContacts();
  const all = [one, other, about];
  // Someone chose the contact on the page of the anonymous one.
  const anonymous = [one.data, other.data].find((contact) => contact && isAnonymous(contact));
  const back = anonymous ? `/contacts/${anonymous.id}` : '/contacts/duplicates';
  const reload = () => all.forEach((part) => part.reload());
  const isGone =
    all.some(({ error }) => error instanceof ApiError && [400, 404].includes(error.status)) ||
    // Someone else merged them already, so both addresses lead to the same contact.
    (one.data && one.data.id === other.data?.id);
  const failed = all.find(({ state }) => state === 'failed');
  if (!isGone && one.data && other.data && about.data) {
    // Whoever changed last is on the left, because those details are the most likely ones. An anonymous
    // contact is always on the right.
    const pair = [one.data, other.data].toSorted(
      (one, other) =>
        Number(isAnonymous(one)) - Number(isAnonymous(other)) ||
        other.changedAt.localeCompare(one.changedAt),
    ) as [OneContact, OneContact];
    return (
      <Merge
        key={pair.map(({ id, changedAt }) => id + changedAt).join()}
        {...{ pair, reload, back }}
        about={about.data}
      />
    );
  }
  return (
    <Page title={text.mergeTitle} back={back}>
      {isGone ? (
        <Empty icon={UsersIcon} title={text.mergeGone}>
          {text.mergeGoneText}
        </Empty>
      ) : (
        <Content
          state={failed ? 'failed' : 'loading'}
          offline={failed?.offline}
          data={undefined}
          onRetry={reload}
        >
          {() => null}
        </Content>
      )}
    </Page>
  );
}

interface Line {
  /** Whether it is one of the main fields for the server, or a custom one. */
  kind: 'main' | 'fields';
  name: string;
  title: string;
  values: Two<unknown>;
  show: (value: never) => ReactNode;
}

const isEmpty = (value: unknown) => value === null || value === undefined;
const isSame = ([one, other]: Two<unknown>) => JSON.stringify(one) === JSON.stringify(other);

/** Everything that at least one of the two has. */
function useLines([one, other]: Two<OneContact>, { fields, owners }: AboutContacts): Line[] {
  const text = useWords(contactWords);
  const own = useWords(words);
  const plain = (value: string) => <bdi>{value}</bdi>;
  const code = (value: string) => <bdi dir="ltr">{value}</bdi>;
  const main = (
    name: 'firstName' | 'lastName' | 'email' | 'phone' | 'externalId' | 'ownerId',
    title: string,
    show: Line['show'] = code,
  ): Line => ({ kind: 'main', name, title, values: [one[name], other[name]], show });
  const nameOfOwner = (id: string) =>
    owners.find((owner) => owner.id === id)?.name ??
    [one, other].find(({ ownerId }) => ownerId === id)?.owner;
  return [
    main('firstName', text.firstName, plain),
    main('lastName', text.lastName, plain),
    main('email', own.email),
    main('phone', text.phone),
    main('externalId', text.externalId),
    ...fields.map((field): Line => ({
      ...{ kind: 'fields', name: field.name, title: field.title },
      values: [one.fields[field.name], other.fields[field.name]],
      show: (value: FieldValue) => <ShownValue field={field} value={value} />,
    })),
    main('ownerId', text.owner, (id: string) => <bdi>{nameOfOwner(id)}</bdi>),
  ].filter(({ values }) => !values.every(isEmpty));
}

function Merge({
  pair,
  about,
  back,
  reload,
}: {
  pair: Two<OneContact>;
  about: AboutContacts;
  back: string;
  reload: () => void;
}) {
  const text = useWords(duplicateWords);
  const contactText = useWords(contactWords);
  const own = useWords(words);
  const { locale } = useLanguage();
  const nameOf = useNameOf();
  const navigate = useNavigate();
  const lines = useLines(pair, about);
  const needsChoice = ({ values }: Line) => !isSame(values) && !values.some(isEmpty);
  const open = lines.filter(needsChoice);
  const settled = lines.filter((line) => !needsChoice(line));
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [asks, setAsks] = useState(false);
  const { busy, run, problem, error } = useTask();
  const keyOf = ({ kind, name }: Line) => `${kind}:${name}`;
  const choiceOf = (line: Line) => chosen[keyOf(line)] ?? pair[0].id;
  /** With something more when both have the same name, to tell them apart. */
  const labels = pair.map((contact) => {
    const more = contact.email ?? contact.externalId;
    const isClear = nameOf(pair[0]) !== nameOf(pair[1]) || !more || more === nameOf(contact);
    return isClear ? nameOf(contact) : `${nameOf(contact)} (${more})`;
  });
  const names = labels.map((name) => `\u2068${name}\u2069`) as [string, string];
  const tags = [...new Set(pair.flatMap(({ tags }) => tags))].toSorted((one, other) =>
    one.localeCompare(other, locale),
  );
  const mayMerge = pair.every(({ mayEdit, mayDelete }) => mayEdit && mayDelete);

  async function merge() {
    const pick = (kind: Line['kind']) =>
      Object.fromEntries(
        open.filter((line) => line.kind === kind).map((line) => [line.name, choiceOf(line)]),
      );
    const json = {
      contacts: pair.map(({ id, changedAt }) => ({ id, changedAt })),
      ...{ main: pick('main'), fields: pick('fields') },
    };
    let id = '';
    const isDone = await run(async () => {
      id = (await api<{ id: string }>('/contacts/merge', { json })).id;
    });
    setAsks(false);
    if (!isDone) {
      return;
    }
    toast({ title: text.merged });
    void navigate(`/contacts/${id}`, { replace: true });
  }

  return (
    <Page
      title={text.mergeTitle}
      intro={isAnonymous(pair[1]) ? text.mergeIntroAnonymous : text.mergeIntro}
      back={back}
    >
      <Stack gap="large" className="max-w-[920px]">
        {!mayMerge && <Notice title={text.mayNotMerge} />}
        {problem && (
          <Notice
            tone="bad"
            title={problem}
            action={
              error?.code === 'merge-changed' && (
                <Button kind="second" onClick={reload}>
                  {text.lookAgain}
                </Button>
              )
            }
          />
        )}
        <div className="grid gap-y-4 sm:grid-cols-2">
          {pair.map((contact, side) => (
            <div key={contact.id} className="flex min-w-0 items-center gap-3 sm:px-4">
              <Avatar name={nameOf(contact)} size={40} />
              <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-x-3">
                <TextLink
                  alone
                  to={`/contacts/${contact.id}`}
                  className="min-w-0 text-[15px] wrap-anywhere text-text"
                >
                  <bdi>{labels[side]}</bdi>
                </TextLink>
                {open.length > 1 && mayMerge && (
                  <Button
                    kind="quiet"
                    size="small"
                    aria-label={text.chooseAllOf(sure(names[side]))}
                    onClick={() =>
                      setChosen(Object.fromEntries(open.map((line) => [keyOf(line), contact.id])))
                    }
                  >
                    {text.chooseAll}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
        {open.length > 0 && (
          <Section title={text.choose}>
            <Stack>
              {open.map((line) => (
                <Radios
                  key={keyOf(line)}
                  beside
                  label={line.title}
                  value={choiceOf(line)}
                  onChange={(id) => setChosen((before) => ({ ...before, [keyOf(line)]: id }))}
                  options={pair.map((contact, side) => ({
                    value: contact.id,
                    label: line.show(line.values[side] as never),
                    // On a wide screen, the names are above the columns.
                    detail: (
                      <span className="sm:sr-only">
                        <bdi>{labels[side]}</bdi>
                      </span>
                    ),
                  }))}
                />
              ))}
            </Stack>
          </Section>
        )}
        <Section title={text.staysAnyway}>
          <Details
            items={[
              ...settled.map(({ title, values, show }) => ({
                name: title,
                value: show(values.find((value) => !isEmpty(value)) as never),
              })),
              ...(tags.length
                ? [
                    {
                      name: contactText.tags,
                      value: (
                        <bdi>
                          {new Intl.ListFormat(locale, { type: 'unit' }).format(
                            tags.map((tag) => `\u2068${tag}\u2069`),
                          )}
                        </bdi>
                      ),
                    },
                  ]
                : []),
              { name: text.timeline, value: text.timelineStays },
            ]}
          />
        </Section>
        {mayMerge && (
          <div className="flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse">
            <Button kind="second" to={back}>
              {own.cancel}
            </Button>
            <Button onClick={() => setAsks(true)}>{text.mergeButton}</Button>
          </div>
        )}
      </Stack>
      <Dialog
        open={asks}
        onClose={() => setAsks(false)}
        onSubmit={() => void merge()}
        icon={ArrowsMergeIcon}
        tone="bad"
        title={text.mergeQuestion(...names)}
        intro={text.mergeText}
        actions={
          <>
            <Button type="button" kind="second" onClick={() => setAsks(false)}>
              {own.cancel}
            </Button>
            <Button kind="danger" busy={busy}>
              {text.mergeButton}
            </Button>
          </>
        }
      />
    </Page>
  );
}
