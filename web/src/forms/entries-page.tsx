import {
  ClockCountdownIcon,
  ColumnsIcon,
  FileArrowDownIcon,
  FunnelSimpleIcon,
  TrayIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useId, useState } from 'react';
import { useParams } from 'react-router';

import { api, useUser, isOffline } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DateField,
  Empty,
  List,
  ListItem,
  Menu,
  Page,
  Pages,
  Row,
  SearchField,
  SelectField,
  Stack,
  Status,
  Table,
  Tabs,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { FieldType, Option } from '../../../server/src/field-types.ts';
import type { ShownAnswer as Answer } from '../../../server/src/form-entries.ts';
import { contactWords } from '../contacts/words.ts';
import { readNames, readPage, useListAddress, writeNames, type Changes } from '../list-address.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { ExportEntries, KeepEntries } from './entry-dialogs.tsx';
import { entryWords } from './entry-words.ts';
import { ShownAnswer, useTitleOf } from './shown-answer.tsx';

interface Question {
  name: string;
  /** Nothing when it is not in the form any more. */
  title: string | null;
  type: FieldType | null;
  options?: Option[];
}

interface EntryRow {
  id: string;
  createdAt: string;
  address: string | null;
  /** Whether something went wrong after it was sent. */
  failed: boolean;
  answers: Answer[];
  hasContact: boolean;
  contact: { id: string; name: string } | null;
}

interface Found {
  form: { id: string; name: string; keepDays: number | null };
  questions: Question[];
  entries: EntryRow[];
  total: number;
  pageSize: number;
  counts: { entries: number; spam: number };
}

const isDay = (day: string | null) => (day && /^\d{4}-\d\d-\d\d$/.test(day) ? day : undefined);
/** In the address, the answer that someone filters on is `answer.course=pottery`. */
const answerKey = (name: string) => `answer.${name}`;

/** What visitors sent with a form. Everything that someone chooses here is in the address. */
export function EntriesPage() {
  const text = useWords(entryWords);
  const { id } = useParams();
  const { number } = useLanguage();
  const phone = usePhone();
  const { may } = useUser();
  const [dialog, setDialog] = useState<'export' | 'keep'>();
  const titleOf = useTitleOf();
  const { values, words, typed, type, change } = useListAddress();
  const filterId = useId();
  const spam = values.get('tab') === 'spam';
  const [from, to] = [isDay(values.get('from')), isDay(values.get('to'))];
  const chosen = Object.fromEntries(
    [...values].flatMap(([key, value]) =>
      key.startsWith('answer.') ? [[key.slice(7), value]] : [],
    ),
  );
  // Nothing happens after spam, so nothing can go wrong there.
  const failed = !spam && values.get('failed') === 'yes';
  const count = Object.keys(chosen).length + [from, to, failed].filter(Boolean).length;
  const [showsFilter, setShowsFilter] = useState(count > 0);
  const down = values.get('sort') !== 'oldest';
  const page = readPage(values);
  const search = {
    ...{ query: words, spam, failed, down, answers: chosen },
    ...{ ...(from && { from }), ...(to && { to }) },
  };
  const found = useEntries(sure(id), { ...search, page });
  const { data } = found;
  const isFiltered = Boolean(words.trim()) || count > 0;

  const columns = [
    { id: 'contact', title: text.contact },
    ...(data?.questions ?? []).map((question) => ({
      ...{ id: `answer.${question.name}`, title: titleOf(question), question },
    })),
    { id: 'address', title: text.address },
  ];
  const atFirst = [
    'contact',
    ...(data?.questions ?? [])
      .filter(({ title }) => title !== null)
      .slice(0, 3)
      .map(({ name }) => `answer.${name}`),
  ];
  const shown = readNames(values, 'columns') ?? atFirst;
  const toggle = (id: string) => {
    const next = columns
      .map((column) => column.id)
      .filter((other) => (other === id ? !shown.includes(id) : shown.includes(other)));
    change({ columns: writeNames(next, atFirst) }, { replace: true });
  };

  // A page that is not there any more, such as in an old link.
  const lastPage = data && Math.max(1, Math.ceil(data.total / data.pageSize));
  const goTo = useNewest(change);
  const { current: isCurrent } = found;
  useEffect(() => {
    if (isCurrent && lastPage && page > lastPage) {
      goTo.current({ page: lastPage > 1 ? String(lastPage) : undefined }, { replace: true });
    }
  }, [isCurrent, lastPage, page, goTo]);

  const filter = (changes: Changes) => change({ ...changes, page: undefined });
  function clear() {
    filter({
      ...{ from: undefined, to: undefined, failed: undefined },
      ...Object.fromEntries(Object.keys(chosen).map((name) => [answerKey(name), undefined])),
    });
    type('');
    document.getElementById(`${filterId}-button`)?.focus();
  }

  return (
    <Page
      title={data ? text.title(`\u2068${data.form.name}\u2069`) : text.entries}
      back={`/forms/${id}`}
      actions={
        data && (
          <>
            {may('entries.delete') && (
              <Button kind="second" icon={ClockCountdownIcon} onClick={() => setDialog('keep')}>
                {text.keep}
              </Button>
            )}
            {may('entries.export') && (
              <Button
                kind="second"
                icon={FileArrowDownIcon}
                disabled={!found.current || !data.total}
                onClick={() => setDialog('export')}
              >
                {text.export}
              </Button>
            )}
          </>
        )
      }
    >
      <Tabs
        label={text.entries}
        value={spam ? 'spam' : 'entries'}
        onChange={(tab) => filter({ tab: tab === 'spam' ? tab : undefined })}
        tabs={(['entries', 'spam'] as const).map((tab) => ({
          ...{ id: tab, title: text[tab], count: data?.counts[tab] },
        }))}
      >
        <Stack>
          <Row className="gap-x-5 gap-y-2.5">
            <SearchField
              label={text.search}
              autoComplete="off"
              className="max-sm:w-full"
              maxLength={200}
              value={typed}
              onChange={({ target }) => type(target.value)}
            />
            <span role="status" className="me-auto text-small text-text-muted">
              {data && found.current && text.found(data.total, number(data.total))}
            </span>
            <Button
              type="button"
              kind="second"
              icon={FunnelSimpleIcon}
              id={`${filterId}-button`}
              aria-expanded={showsFilter}
              aria-controls={filterId}
              onClick={() => setShowsFilter(!showsFilter)}
            >
              {text.filter}
              {count > 0 && (
                <span className="rounded-tag bg-selected px-1.5 text-small">
                  <span aria-hidden>{number(count)}</span>
                  <span className="sr-only">{text.filtersOn(count)}</span>
                </span>
              )}
            </Button>
            {!phone && (
              <Menu
                align="end"
                items={columns.map(({ id, title }) => ({
                  ...{ label: title, checked: shown.includes(id), several: true },
                  onSelect: () => toggle(id),
                }))}
                trigger={(open) => (
                  <Button {...open} kind="second" icon={ColumnsIcon}>
                    {text.columns}
                  </Button>
                )}
              />
            )}
          </Row>
          {showsFilter && (
            <section
              id={filterId}
              aria-label={text.filter}
              className="rounded-card p-5 shadow-[inset_0_0_0_1px_var(--color-line)] max-sm:p-3"
            >
              <Stack>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <DateField
                    canClear
                    label={text.from}
                    value={from ?? ''}
                    onChange={(day) => filter({ from: day || undefined })}
                  />
                  <DateField
                    canClear
                    label={text.to}
                    min={from}
                    value={to ?? ''}
                    onChange={(day) => filter({ to: day || undefined })}
                  />
                  {!spam && (
                    <SelectField
                      label={text.result}
                      options={[
                        { value: '', label: text.everyResult },
                        { value: 'yes', label: text.failed },
                      ]}
                      value={failed ? 'yes' : ''}
                      onChange={(value) => filter({ failed: value || undefined })}
                    />
                  )}
                  {data?.questions.map((question) => (
                    <AnswerFilter
                      key={question.name}
                      question={question}
                      value={chosen[question.name] ?? ''}
                      onChange={(value) =>
                        filter({ [answerKey(question.name)]: value || undefined })
                      }
                    />
                  ))}
                </div>
                {count > 0 && (
                  <Button type="button" kind="quiet" className="self-start" onClick={clear}>
                    {text.clear}
                  </Button>
                )}
              </Stack>
            </section>
          )}
          <Content state={found.state} offline={found.offline} data={data} onRetry={found.onRetry}>
            {({ entries, total, pageSize }) =>
              !total ? (
                isFiltered ? (
                  <Empty
                    icon={TrayIcon}
                    title={text.notFound}
                    action={
                      <Button kind="second" onClick={clear}>
                        {text.clear}
                      </Button>
                    }
                  >
                    {text.notFoundText}
                  </Empty>
                ) : (
                  <Empty icon={TrayIcon} title={spam ? text.noSpam : text.none}>
                    {spam ? text.noSpamText : text.noneText}
                  </Empty>
                )
              ) : (
                <>
                  <Entries
                    {...{ entries, down }}
                    path={`/forms/${id}/entries`}
                    columns={columns.filter(({ id }) => shown.includes(id))}
                    onSort={(down) => filter({ sort: down ? undefined : 'oldest' })}
                  />
                  {total > pageSize && (
                    <Pages
                      {...{ page, pageSize, total }}
                      onPage={(page) => change({ page: page > 1 ? String(page) : undefined })}
                    />
                  )}
                </>
              )
            }
          </Content>
        </Stack>
      </Tabs>
      {data && dialog === 'export' && (
        <ExportEntries
          form={sure(id)}
          name={data.form.name}
          total={data.total}
          columns={[
            { id: 'sent', title: text.sentAt },
            ...columns.slice(0, -1).map(({ id, title }) => ({ id: exportId(id), title })),
            { id: 'page', title: text.page },
            ...utmNames.map((name) => ({ id: `utm:${name}`, title: name })),
            { id: 'address', title: text.address },
          ]}
          shown={shown.map(exportId)}
          search={search}
          onClose={() => setDialog(undefined)}
        />
      )}
      {data && dialog === 'keep' && (
        <KeepEntries
          form={sure(id)}
          days={data.form.keepDays}
          onClose={() => setDialog(undefined)}
          onDone={() => {
            setDialog(undefined);
            found.reload();
          }}
        />
      )}
    </Page>
  );
}

const utmNames = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
/** In a file, the column of a question has a colon, as the fields of contacts do. */
const exportId = (id: string) => id.replace(/^answer\./, 'answer:');

/** Only for a question with fixed answers. For the others there is the search field. */
function AnswerFilter({
  question,
  value,
  onChange,
}: {
  question: Question;
  value: string;
  onChange: (value: string) => void;
}) {
  const text = useWords(entryWords);
  const options =
    question.type === 'yes-no'
      ? [
          { value: 'yes', label: text.yes },
          { value: 'no', label: text.no },
        ]
      : question.options;
  if (!options) {
    return null;
  }
  return (
    <SelectField
      label={question.title ?? question.name}
      options={[{ value: '', label: text.anyAnswer }, ...options]}
      value={value}
      onChange={onChange}
    />
  );
}

function Entries({
  entries,
  columns,
  path,
  down,
  onSort,
}: {
  entries: EntryRow[];
  columns: { id: string; title: string; question?: Question }[];
  path: string;
  down: boolean;
  onSort: (down: boolean) => void;
}) {
  const text = useWords(entryWords);
  const { anonymous } = useWords(contactWords);
  const phone = usePhone();
  const when = useWhen();
  const { date } = useLanguage();
  const quiet = (words: string) => <span className="text-text-muted">{words}</span>;

  if (phone) {
    return (
      <List>
        {entries.map(({ id, createdAt, contact, answers, failed }) => (
          <ListItem
            key={id}
            to={`${path}/${id}`}
            title={when.moment(createdAt)}
            after={failed && <Failed />}
            detail={
              <span className="line-clamp-2">
                {contact ? (
                  <bdi>{contact.name || anonymous}</bdi>
                ) : (
                  answers[0] && <ShownAnswer answer={answers[0]} />
                )}
              </span>
            }
          />
        ))}
      </List>
    );
  }
  return (
    <Table
      label={text.entries}
      rows={entries}
      rowId={({ id }) => id}
      rowLabel={({ createdAt }) => date(createdAt, { dateStyle: 'long', timeStyle: 'short' })}
      sort={{ id: 'sent', down }}
      onSort={({ down }) => onSort(down)}
      columns={[
        {
          ...{ id: 'sent', title: text.sentAt, width: '20%', sortable: true },
          cell: ({ id, createdAt, failed }) => (
            <span className="flex flex-col items-start gap-1">
              <TextLink alone to={`${path}/${id}`} className="text-text">
                {when.moment(createdAt)}
              </TextLink>
              {failed && <Failed />}
            </span>
          ),
        },
        ...columns.map(({ id, title, question }) => ({
          ...{ id, title },
          cell: ({ contact, hasContact, address, answers }: EntryRow) => {
            if (question) {
              const answer = answers.find(({ name }) => name === question.name);
              return (
                answer && (
                  <span className="line-clamp-2">
                    <ShownAnswer answer={answer} />
                  </span>
                )
              );
            }
            if (id === 'address') {
              return <bdi dir="ltr">{address}</bdi>;
            }
            if (!contact) {
              return quiet(hasContact ? text.otherContact : text.noContact);
            }
            return (
              <TextLink alone to={`/contacts/${contact.id}`}>
                <bdi>{contact.name || anonymous}</bdi>
              </TextLink>
            );
          },
        })),
      ]}
    />
  );
}

function Failed() {
  const { failed } = useWords(entryWords);
  return (
    <Status tone="bad" icon={WarningIcon}>
      {failed}
    </Status>
  );
}

interface Search {
  query: string;
  spam: boolean;
  failed: boolean;
  down: boolean;
  page: number;
  from?: string;
  to?: string;
  answers: Record<string, string>;
}

/** The list that someone asked for last. What was there stays until it is loaded. */
function useEntries(form: string, search: Search) {
  const wanted = JSON.stringify({ form, search });
  const [answer, setAnswer] = useState<{ data?: Found; failed?: unknown; of?: string }>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    const asked: { form: string; search: Search } = JSON.parse(wanted);
    api<Found>(`/forms/${asked.form}/entries/search`, {
      json: asked.search,
      signal: stop.signal,
    }).then(
      (data) => !stop.signal.aborted && setAnswer({ data, of: wanted }),
      (failed) => !stop.signal.aborted && setAnswer({ failed }),
    );
    return () => stop.abort();
  }, [wanted, round]);
  const onRetry = useCallback(() => {
    setAnswer({});
    setRound((round) => round + 1);
  }, []);
  const reload = useCallback(() => setRound((round) => round + 1), []);
  const { data, failed, of } = answer;
  return {
    ...{ data, onRetry, reload, current: of === wanted },
    offline: isOffline(failed),
    state: failed ? ('failed' as const) : data ? ('ready' as const) : ('loading' as const),
  };
}
