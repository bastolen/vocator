import { SquaresFourIcon, UploadSimpleIcon, UserPlusIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DailyDots,
  Page,
  peoplePerDot,
  Row,
  Surface,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { DashboardLayout } from '../../../server/src/dashboard-layout.ts';
import type { DashboardSends, NewContacts } from '../../../server/src/dashboard-parts.ts';
import { contactWords } from '../contacts/words.ts';
import { Mark } from '../mark.tsx';
import { useOpenOver } from '../over.ts';
import { PartFrame, usePluginParts, type AddedPart } from '../plugin-parts.tsx';
import { sure } from '../sure.ts';
import { words } from '../words.ts';
import { Arrangement, type PartInfo } from './arrange.tsx';
import { coreParts } from './core-parts.tsx';
import { NotUpdated, Part, Updated } from './part.tsx';
import { AnswersContext, usePart } from './use-part.ts';
import { dashboardWords } from './words.ts';

/** The first page after signing in. The server says which parts this person sees. */
export function DashboardPage({ account }: { account: ReactNode }) {
  const own = useWords(words);
  const text = useWords(dashboardWords);
  const answer = useApi<DashboardLayout & { bar: boolean }>('/dashboard');
  /** Newer than the answer, after someone arranged something. */
  const [saved, setSaved] = useState<DashboardLayout>();
  const [arranging, setArranging] = useState(false);
  const [answers] = useState(() => new Map());
  const added = usePluginParts('dashboard.part');
  const { data } = answer;
  const layout = saved ?? data;
  const infos: PartInfo[] = [
    ...Object.keys(coreParts).map((id) => ({
      ...{ id, description: text.about[id] },
      title:
        text[
          id as
            | 'attention'
            | 'segments'
            | 'campaigns'
            | 'views'
            | 'imports'
            | 'form-entries'
            | 'activity'
        ],
    })),
    ...added.map(({ id, title, description }) => ({ id, title, description })),
  ];
  const show = (id: string) => {
    const Core = coreParts[id];
    if (Core) {
      return <Core key={id} />;
    }
    const part = added.find((part) => part.id === id);
    return part && <PluginPart key={id} part={part} />;
  };
  const canArrange = Boolean(layout && (layout.columns.flat().length || layout.others.length));
  const arrange = canArrange && !arranging && (
    <Button kind="second" icon={SquaresFourIcon} onClick={() => setArranging(true)}>
      {text.arrange}
    </Button>
  );
  const today = useToday();
  return (
    <AnswersContext value={answers}>
      <div data-surface="wine">
        {/* On a phone, the menu at the bottom has no room for these. */}
        <div className="flex items-center justify-between px-4 pt-4 sm:hidden">
          <Link to="/" aria-label={own.home} className="rounded-control">
            <Mark />
          </Link>
          {account}
        </div>
        {data?.bar ? (
          <Bar arrange={arrange} arranging={arranging} />
        ) : (
          <Page
            title={today}
            surface="wine"
            actions={
              arrange && (
                <span data-arrange className="max-sm:hidden">
                  {arrange}
                </span>
              )
            }
          />
        )}
      </div>
      <Surface className="px-14 py-9 max-lg:px-8 max-sm:px-4 max-sm:py-6">
        <Content {...answer}>
          {() => (
            <>
              <Arrangement
                {...{ infos, arranging, show }}
                layout={sure(layout)}
                onLayout={setSaved}
                onDone={() => {
                  setArranging(false);
                  // Back to where someone started.
                  requestAnimationFrame(() => {
                    const all = document.querySelectorAll<HTMLElement>('[data-arrange] button');
                    [...all].find((one) => one.offsetParent)?.focus();
                  });
                }}
              >
                <p className="text-text-muted">{canArrange ? text.emptyDashboard : text.noParts}</p>
              </Arrangement>
              {arrange && (
                <div data-arrange className="mt-8 sm:hidden">
                  {arrange}
                </div>
              )}
            </>
          )}
        </Content>
      </Surface>
    </AnswersContext>
  );
}

function PluginPart({ part }: { part: AddedPart<'dashboard.part'> }) {
  return (
    <Part<unknown> id={part.id} title={part.title}>
      {(data) => (
        <PartFrame part={part} retryOn={data}>
          {part.code && <part.code.Part data={data} />}
        </PartFrame>
      )}
    </Part>
  );
}

function useToday() {
  const { date, locale } = useLanguage();
  const today = date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' });
  return sure(today[0]).toLocaleUpperCase(locale) + today.slice(1);
}

/** The day, and who is new. It is the same for everyone who may see all contacts. */
function Bar({ arrange, arranging }: { arrange: ReactNode; arranging: boolean }) {
  const text = useWords(dashboardWords);
  const own = useWords(contactWords);
  const { number } = useLanguage();
  const { may } = useUser();
  const openOver = useOpenOver();
  const part = usePart<NewContacts>('new-contacts');
  const { data } = part;
  const people = data?.days.map(({ contacts }) => contacts) ?? [];
  const total = people.reduce((sum, one) => sum + one, 0);
  const perDot = peoplePerDot(people);
  const isNew = data && !data.some;

  const add = (
    <Button icon={UserPlusIcon} onClick={() => openOver('/contacts/new')}>
      {own.newContact}
    </Button>
  );
  return (
    <Page
      title={useToday()}
      surface="wine"
      intro={
        data &&
        (isNew
          ? text.noContacts
          : `${text.newContacts(total, number(total))} ${text.perDot(perDot, number(perDot))}`)
      }
      actions={
        isNew ? (
          <span data-arrange className="max-sm:hidden">
            {arrange}
          </span>
        ) : (
          <div className="flex flex-col items-end gap-1.5 max-sm:w-full max-sm:items-stretch max-sm:[&>div]:justify-between">
            {/* While someone arranges, the buttons for that are the ones to use. */}
            {!arranging && (
              <span data-arrange className="flex gap-2 max-sm:hidden">
                {arrange}
                {may('contacts.edit') && add}
              </span>
            )}
            <Updated part={part} title={text.graphTitle} />
          </div>
        )
      }
    >
      <NotUpdated part={part} />
      {isNew ? (
        may('contacts.edit') && (
          <Row>
            {add}
            <Button kind="second" icon={UploadSimpleIcon} to="/contacts/import">
              {text.importContacts}
            </Button>
          </Row>
        )
      ) : (
        <Content
          state={part.state}
          offline={part.offline}
          data={data}
          problem={text.notCounted}
          onRetry={() => void part.refresh()}
        >
          {(data) =>
            may('emails.view') ? (
              <GraphWithSends data={data} perDot={perDot} />
            ) : (
              <Graph data={data} perDot={perDot} />
            )
          }
        </Content>
      )}
    </Page>
  );
}

interface GraphProps {
  data: NewContacts;
  perDot: number;
  sends?: DashboardSends;
}

/** Without the emails when they are not counted, because the graph is about the contacts. */
function GraphWithSends(props: GraphProps) {
  return <Graph {...props} sends={usePart<DashboardSends>('sends').data} />;
}

function Graph({ data: { days, imports, timeZone }, perDot, sends }: GraphProps) {
  const text = useWords(dashboardWords);
  const { number, date } = useLanguage();
  // As 2027-01-14, there and not on this device.
  const today = new Date().toLocaleDateString('sv', { timeZone });
  const marks = days.flatMap(({ day }, place) => {
    const contacts = imports.find((one) => one.day === day)?.contacts;
    const emails = sends?.days.find((one) => one.day === day)?.emails;
    const parts = [
      contacts && { title: text.import, detail: text.contacts(contacts, number(contacts)) },
      emails && { title: text.email, detail: text.emailsSent(number(emails)) },
    ].filter((part) => typeof part === 'object');
    if (!parts.length) {
      return [];
    }
    const both = (key: 'title' | 'detail') => parts.map((part) => part[key]).join(' · ');
    return { day: place, title: both('title'), detail: both('detail') };
  });
  return (
    <DailyDots
      label={text.graph}
      title={text.graphTitle}
      days={days.map(({ day, contacts }) => ({
        people: contacts,
        label: day === today ? text.today : date(day, { day: 'numeric', month: 'short' }),
      }))}
      perDot={perDot}
      ticks={[0, 7, 14, 21]}
      marks={marks}
      called
    />
  );
}
