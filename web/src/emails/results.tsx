import { ArrowRightIcon, ChartLineIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  type Column,
  Content,
  Empty,
  Glyph,
  Line,
  LineSample,
  Section,
  Segmented,
  SelectField,
  Stack,
  Table,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type {
  EmailLink,
  EmailNumbers,
  EmailPerson,
  EmailResults,
} from '../../../server/src/email-results.ts';
import { isolate } from '../activity-sentence.ts';
import { sentWords } from '../contacts/sent-words.ts';
import { sure } from '../sure.ts';
import { useSteady } from '../use-steady.ts';
import type { Email } from './draft.ts';
import { fixLinkWords } from './fix-link-words.ts';
import { FixLink } from './fix-link.tsx';
import { resultWords } from './results-words.ts';
import { useTitle } from './send.tsx';
import type { Broadcast } from './use-broadcasts.ts';

const periods = ['7', '30', 'all'] as const;
type Days = (typeof periods)[number];
type Only =
  '' | 'arrived' | 'opened' | 'clicked' | 'unsubscribed' | 'bounced' | 'spam' | 'failed' | 'test';
type Person = Omit<EmailPerson, 'at' | `${string}At`> &
  Record<'at', string> &
  Record<'openedAt' | 'clickedAt' | 'unsubscribedAt' | 'bouncedAt' | 'spamAt', string | null>;

const pageSize = 25;

/** What someone chose is in the address, so Back and a reload keep it. */
function useChoices() {
  const [search, setSearch] = useSearchParams();
  const set = (change: Record<string, string>) =>
    setSearch(
      (before) => {
        const after = new URLSearchParams(before);
        for (const [key, value] of Object.entries(change)) {
          if (value) {
            after.set(key, value);
          } else {
            after.delete(key);
          }
        }
        return after;
      },
      { replace: true },
    );
  const days = search.get('days');
  return {
    set,
    broadcast: search.get('broadcast') ?? '',
    days: periods.find((one) => one === days) ?? '30',
    only: (search.get('only') ?? '') as Only,
    limit: Number(search.get('limit')) || pageSize,
  };
}

/** The start of the details, once something was sent. */
export function ResultsSummary({ email }: { email: Email }) {
  return <Numbers email={email} brief />;
}

interface ResultsProps {
  email: Email;
  /** Saves what someone just wrote in the draft. Says whether that worked. */
  save?: () => Promise<boolean>;
  /** After a new version, and maybe another draft. */
  onEmailChange?: () => void;
}

/** Everything that people did with an email. */
export function Results({ email, ...draft }: ResultsProps) {
  const text = useWords(resultWords);
  const { may } = useUser();
  if (!email.wasSent) {
    return (
      <Empty icon={ChartLineIcon} title={text.nothing}>
        {text.nothingText}
      </Empty>
    );
  }
  return (
    <Numbers email={email}>
      {({ links, numbers }, reload) => (
        <>
          <Section title={text.links}>
            <Links {...draft} email={email} links={links} onFixed={reload} />
          </Section>
          {may('contacts.view') && <People email={email} numbers={numbers} />}
        </>
      )}
    </Numbers>
  );
}

function Numbers({
  email,
  brief,
  children,
}: {
  email: Email;
  /** Leads to the other results, which are not here. */
  brief?: boolean;
  children?: (results: EmailResults, reload: () => void) => ReactNode;
}) {
  const text = useWords(resultWords);
  const titleOf = useTitle();
  const { date } = useLanguage();
  const { broadcast, days, set } = useChoices();
  const answer = useSteady<EmailResults>(
    `/emails/${email.id}/results?days=${days}${broadcast && `&broadcast=${broadcast}`}`,
  );
  const all = useApi<Broadcast[]>(`/broadcasts?email=${email.id}`).data ?? [];
  const started = all.filter(({ startedAt }) => startedAt);
  return (
    <Stack gap="large">
      <Section
        title={text.results}
        actions={
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {(started.length > 1 || broadcast) && (
              <div className="w-56 max-w-full">
                <SelectField
                  hideLabel
                  label={text.which}
                  options={[
                    { value: '', label: text.allSends },
                    ...started.map((one) => ({
                      value: one.id,
                      label: titleOf(one),
                      detail: date(sure(one.startedAt), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }),
                    })),
                  ]}
                  value={broadcast}
                  onChange={(broadcast) => set({ broadcast, limit: '' })}
                />
              </div>
            )}
            <Segmented<Days>
              label={text.period}
              options={periods.map((value) => ({ value, label: text.periods[value] }))}
              value={days}
              onChange={(days) => set({ days })}
            />
            {brief && (
              <TextLink
                alone
                to={`?${new URLSearchParams({ tab: 'results', days, ...(broadcast && { broadcast }) })}`}
                className="inline-flex items-center gap-1.5"
              >
                {text.seeAll}
                <Glyph mirror icon={ArrowRightIcon} size={16} />
              </TextLink>
            )}
          </div>
        }
      >
        <Content {...answer} kind="form">
          {(results) => (
            <Stack className="gap-7! pt-2">
              <Totals numbers={results.numbers} broadcasts={broadcast ? 1 : started.length} />
              <Graph
                results={results}
                broadcasts={started.filter(({ id }) => !broadcast || id === broadcast)}
              />
              <Others numbers={results.numbers} brief={brief} />
            </Stack>
          )}
        </Content>
      </Section>
      {answer.data && children?.(answer.data, answer.reload)}
    </Stack>
  );
}

function Totals({ numbers, broadcasts }: { numbers: EmailNumbers; broadcasts: number }) {
  const text = useWords(resultWords);
  const { number } = useLanguage();
  const { sent, single, opened, clicked, followsOpens, followsClicks } = numbers;
  /** Emails that do not count it, are not in the part either. */
  function partOf(count: number, counted: number) {
    if (!counted) {
      return;
    }
    const part = number(count / counted, { style: 'percent', maximumFractionDigits: 1 });
    return counted === sent ? text.ofSent(part) : text.ofFollowed(part, number(counted));
  }
  const from = [
    broadcasts > 0 && text.broadcasts(broadcasts, number(broadcasts)),
    single > 0 && text.single(number(single)),
  ];
  const large: { title: string; line?: number; count?: number; detail?: string }[] = [
    { title: text.sent, count: sent, detail: from.filter(Boolean).join(', ') },
    {
      ...{ title: text.opened, line: 0, count: followsOpens ? opened : undefined },
      detail: partOf(opened, followsOpens),
    },
    {
      ...{ title: text.clicked, line: 1, count: followsClicks ? clicked : undefined },
      detail: partOf(clicked, followsClicks),
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-y-6 sm:grid-cols-3">
      {large.map(({ title, line, count, detail }) => (
        <div
          key={title}
          className="border-line px-7 first:ps-0 max-sm:px-4 max-sm:nth-[even]:border-s max-sm:nth-[odd]:ps-0 sm:not-first:border-s"
        >
          <dt className="flex items-center gap-2.5 font-semibold">
            {line !== undefined && count !== undefined && <LineSample line={line} />}
            {title}
          </dt>
          <dd>
            {count === undefined ? (
              <span className="text-text-muted">{text.notCounted}</span>
            ) : (
              <span className="block text-[40px] leading-[48px] font-semibold tabular-nums">
                {number(count)}
              </span>
            )}
            <span className="block text-small text-text-muted">{detail}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What matters less, but is still good to know. */
function Others({ numbers, brief }: { numbers: EmailNumbers; brief?: boolean }) {
  const text = useWords(resultWords);
  const { number } = useLanguage();
  const share = (part: number) => number(part, { style: 'percent', maximumFractionDigits: 1 });
  const small = [
    ...(numbers.arrived === null
      ? []
      : [
          {
            ...{ title: text.arrived, count: numbers.arrived },
            ...(numbers.sent > 0 && { hint: text.ofSent(share(numbers.arrived / numbers.sent)) }),
          },
        ]),
    { title: text.unsubscribed, count: numbers.unsubscribed },
    ...(numbers.bounced || !brief ? [{ title: text.bounced, count: numbers.bounced }] : []),
    ...(numbers.spam || !brief ? [{ title: text.spam, count: numbers.spam }] : []),
    ...(numbers.failed || !brief ? [{ title: text.notSent, count: numbers.failed }] : []),
    ...(numbers.test ? [{ title: text.test, count: numbers.test }] : []),
    ...(numbers.automatic && !brief
      ? [{ title: text.automatic, count: numbers.automatic, hint: text.automaticHint }]
      : []),
  ];
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-2">
      {small.map(({ title, count, ...more }) => (
        <div key={title} className="max-w-md">
          <div className="flex gap-2.5">
            <dt className="text-text-muted">{title}</dt>
            <dd className="font-semibold tabular-nums">{number(count)}</dd>
          </div>
          {'hint' in more && <dd className="text-small text-text-muted">{more.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Graph({ results, broadcasts }: { results: EmailResults; broadcasts: Broadcast[] }) {
  const text = useWords(resultWords);
  const titleOf = useTitle();
  const { number, date } = useLanguage();
  const { points, unit, timeZone, numbers } = results;
  const { followsOpens, followsClicks } = numbers;
  if (!points.length || !(followsOpens || followsClicks)) {
    return null;
  }
  const starts = points.map(({ at }) => Date.parse(at));
  // The newest first, so of two at the same moment the newest one has the words.
  const marks = broadcasts.flatMap((one) => {
    const at = starts.findLastIndex((start) => start <= Date.parse(one.startedAt ?? ''));
    if (at < 0) {
      return [];
    }
    const { sent = 0, unclear = 0 } = one.count;
    return { at, title: titleOf(one), detail: text.sentMark(number(sent + unclear)) };
  });
  return (
    <Line
      area
      hideNames
      ticks
      label={text.graph}
      periods={points.map(({ at }) =>
        date(at, {
          ...{ timeZone, day: 'numeric', month: 'short' },
          ...(unit === 'hour' && { hour: '2-digit', minute: '2-digit' }),
          ...(unit === 'week' && { year: 'numeric' }),
        }),
      )}
      lines={[
        { title: text.opened, values: points.map(({ opened }) => opened) },
        { title: text.clicked, values: points.map(({ clicked }) => clicked) },
      ]}
      marks={marks.filter(({ at }, index) => marks.findIndex((one) => one.at === at) === index)}
    />
  );
}

function Links({
  email,
  links,
  onFixed,
  save,
  onEmailChange,
}: Omit<ResultsProps, 'email'> & {
  email: Email;
  links: EmailLink[];
  onFixed: () => void;
}) {
  const text = useWords(resultWords);
  const fixing = useWords(fixLinkWords);
  const { number } = useLanguage();
  const { may } = useUser();
  const [chosen, setChosen] = useState<EmailLink>();
  /** What someone just wrote in the draft counts too, and could not be saved any more after the fix. */
  async function fix(link: EmailLink) {
    if (save && !(await save())) {
      return void toast({ kind: 'failed', title: fixing.notSaved });
    }
    setChosen(link);
  }
  if (!links.length) {
    return <p className="text-text-muted">{text.noLinks}</p>;
  }
  const count = ({ counted }: EmailLink, value: number) =>
    counted ? number(value) : <span className="text-text-muted">{text.notCounted}</span>;
  const columns: Column<EmailLink>[] = [
    {
      ...{ id: 'link', title: text.link, width: '58%' },
      cell: (link) => <LinkCell link={link} />,
    },
    {
      ...{ id: 'people', title: text.people, align: 'right' },
      cell: (link) => count(link, link.people),
    },
    {
      ...{ id: 'clicks', title: text.clicks, align: 'right', hideOnPhone: true },
      cell: (link) => count(link, link.clicks),
    },
    ...(may('emails.edit')
      ? [
          {
            ...{ id: 'fix', title: fixing.fix, hideTitle: true, align: 'right' as const },
            cell: (link: EmailLink) => (
              <Button
                kind="second"
                size="small"
                aria-label={fixing.fixThis(isolate(link.now))}
                onClick={() => void fix(link)}
              >
                {fixing.fix}
              </Button>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <Table label={text.links} rows={links} rowId={({ now }) => now} columns={columns} />
      {chosen && (
        <FixLink
          emailId={email.id}
          link={chosen}
          onClose={() => setChosen(undefined)}
          onFixed={() => {
            onFixed();
            onEmailChange?.();
          }}
        />
      )}
    </>
  );
}

/** The address of a link. After a fix, also the old one, with the numbers of each. */
function LinkCell({ link: { now, addresses } }: { link: EmailLink }) {
  const text = useWords(fixLinkWords);
  const { number } = useLanguage();
  const address = (link: string) => (
    <bdi dir="ltr" className="wrap-anywhere">
      {link}
    </bdi>
  );
  return (
    <>
      {address(now)}
      {addresses.map(({ address: one, people, clicks }) => (
        <div key={one} className="text-small text-text-muted">
          {one !== now && <p>{address(one)}</p>}
          <p>
            {one === now ? text.newLink : text.oldLink}:{' '}
            {text.numbers(people, number(people), clicks, number(clicks))}
          </p>
        </div>
      ))}
    </>
  );
}

function People({ email, numbers }: { email: Email; numbers: EmailNumbers }) {
  const text = useWords(resultWords);
  const sent = useWords(sentWords);
  const { date } = useLanguage();
  const { broadcast, only, limit, set } = useChoices();
  const query = new URLSearchParams({
    ...(broadcast && { broadcast }),
    ...(only && { only }),
    limit: String(limit),
  });
  const answer = useSteady<{ people: Person[]; more: boolean }>(
    `/emails/${email.id}/results/people?${query}`,
  );
  const moment = (at: string | null) =>
    at && date(at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const column = (id: 'openedAt' | 'clickedAt' | 'unsubscribedAt', title: string) => ({
    ...{ id, title, hideOnPhone: id === 'unsubscribedAt' },
    cell: (person: Person) => moment(person[id]) ?? <span aria-hidden>–</span>,
  });
  const columns: Column<Person>[] = [
    {
      ...{ id: 'contact', title: text.contact, width: '34%' },
      cell: ({ contactId, contact, problem, bounceReason, spamAt }) => (
        <>
          <TextLink alone to={`/contacts/${contactId}`}>
            <bdi>{contact}</bdi>
          </TextLink>
          {(problem || bounceReason) && (
            <span className="block text-small text-text-muted">
              {bounceReason
                ? `${text.bounced}: ${sent.bounceReasons[bounceReason]}`
                : sent.problems[problem as keyof typeof sent.problems]}
            </span>
          )}
          {spamAt && <span className="block text-small text-text-muted">{text.spam}</span>}
        </>
      ),
    },
    {
      ...{ id: 'at', title: text.sent, hideOnPhone: true },
      cell: ({ at, status }) => (['sent', 'unclear'].includes(status) ? moment(at) : text.notSent),
    },
    ...(numbers.opensOfPeople ? [column('openedAt', text.opened)] : []),
    column('clickedAt', text.clicked),
    column('unsubscribedAt', text.unsubscribed),
  ];
  const choices: [Only, string][] = [
    ['', text.everyone],
    ...(numbers.arrived === null ? [] : [['arrived', text.arrived] as [Only, string]]),
    ...(numbers.opensOfPeople ? [['opened', text.opened] as [Only, string]] : []),
    ['clicked', text.clicked],
    ['unsubscribed', text.unsubscribed],
    ['bounced', text.bounced],
    ['spam', text.spam],
    ['failed', text.notSent],
    ...(numbers.test ? [['test', text.test] as [Only, string]] : []),
  ];
  return (
    <Section
      title={text.whoTitle}
      actions={
        <div className="w-56 max-w-full">
          <SelectField
            hideLabel
            label={text.show}
            options={choices.map(([value, label]) => ({ value, label }))}
            value={only}
            onChange={(only) => set({ only, limit: '' })}
          />
        </div>
      }
    >
      <Content {...answer} kind="list">
        {({ people, more }) => (
          <Stack>
            {people.length ? (
              <Table
                label={text.whoTitle}
                rows={people}
                rowId={({ id }) => id}
                rowLabel={({ contact }) => contact}
                columns={columns}
              />
            ) : (
              <p className="text-text-muted">{text.noPeople}</p>
            )}
            {more && (
              <Button
                kind="second"
                className="w-max"
                onClick={() => set({ limit: String(limit + pageSize) })}
              >
                {text.more}
              </Button>
            )}
          </Stack>
        )}
      </Content>
    </Section>
  );
}
