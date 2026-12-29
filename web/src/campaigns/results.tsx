import { useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  Empty,
  List,
  ListItem,
  Segmented,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { CampaignStep } from '../../../server/src/campaign-content.ts';
import { allSteps } from '../../../server/src/campaign-paths.ts';
import type {
  CampaignResults,
  PersonRun,
  RunPerson,
} from '../../../server/src/campaign-results.ts';
import { ContactChoice } from '../contacts/contact-choice.tsx';
import type { Run } from '../contacts/use-timeline.ts';
import { words } from '../words.ts';
import { useCampaign } from './context.ts';
import { moment } from './live.tsx';
import { resultWords } from './results-words.ts';
import { RunSteps, runState } from './run-steps.tsx';
import { describe, pathTitles, useStepKinds } from './steps.tsx';
import { campaignWords } from './words.ts';

const periods = ['7', '30', 'all'] as const;
type Days = (typeof periods)[number];
const pageSize = 25;

/** As the browser gets it. */
type Person = Omit<RunPerson, 'startedAt' | 'endedAt' | 'since' | 'dueAt' | 'fullUntil'> &
  Record<'startedAt' | 'since', string> &
  Record<'endedAt' | 'dueAt' | 'fullUntil', string | null>;
type WayOf = Run &
  Pick<PersonRun, 'id' | 'step'> & { startedAt: string } & Record<
    'dueAt' | 'fullUntil',
    string | null
  >;

/** Keeps what is there while other numbers load, so the page does not jump. */
function useSteady<T>(path: string) {
  const answer = useApi<T>(path);
  const before = useRef<T>(undefined);
  if (answer.data) {
    before.current = answer.data;
  }
  const data = answer.data ?? (answer.error ? undefined : before.current);
  return { ...answer, data, ...(data && { state: 'ready' as const }) };
}

/** What someone chose is in the address, so Back and a reload keep it. */
export function usePeriod() {
  const [search, setSearch] = useSearchParams();
  const days = periods.find((one) => one === search.get('days')) ?? 'all';
  const setDays = (days: Days) =>
    setSearch((now) => ({ ...Object.fromEntries(now), days }), { replace: true });
  return { days, setDays };
}

export const useResults = (id: string, version: number, days: Days) =>
  useSteady<CampaignResults>(`/campaigns/${id}/results?version=${version}&days=${days}`);

/** What came of a step, in a few words. */
export function useSayResult(results?: CampaignResults) {
  const text = useWords(resultWords);
  const { number } = useLanguage();
  const part = (count: number, of: number) => number(count / of, { style: 'percent' });
  return ({ id, type }: Pick<CampaignStep, 'id' | 'type'>) => {
    if (!results) {
      return;
    }
    const step = results.steps[id];
    const email = results.emails[id];
    // A wait says how many are there now, because that is what it is for.
    if (type === 'wait' || type === 'until') {
      return text.waiting(number(step?.waiting ?? 0));
    }
    if (type === 'email' && email?.sent) {
      const { sent, followsOpens, opened, followsClicks, clicked } = email;
      if (followsOpens) {
        return text.opened(part(opened, followsOpens));
      }
      if (followsClicks) {
        return text.clicked(part(clicked, followsClicks));
      }
      return text.sent(number(sent));
    }
    return text.done(step?.done ?? 0, number(step?.done ?? 0));
  };
}

export function PeriodChoice() {
  const text = useWords(resultWords);
  const { days, setDays } = usePeriod();
  return (
    <Segmented<Days>
      label={text.period}
      options={periods.map((value) => ({ value, label: text.periods[value] }))}
      value={days}
      onChange={setDays}
    />
  );
}

const nothing: CampaignResults['steps'][string] = {
  ...{ done: 0, waiting: 0, full: 0, failed: 0 },
  paths: {},
};

/** The numbers of a step and who waits there, above its settings. */
export function StepResults({
  id,
  version,
  step,
  results,
}: {
  id: string;
  version: number;
  step: CampaignStep;
  results: CampaignResults;
}) {
  const text = useWords(resultWords);
  const { number } = useLanguage();
  const { may } = useUser();
  const { days } = usePeriod();
  const { done, waiting, full, failed, paths } = results.steps[step.id] ?? nothing;
  const email = results.emails[step.id];
  const { tools } = useCampaign();
  const kinds = useStepKinds();
  const own = useWords(campaignWords);
  const names = text.numbers;
  const shown: { name: string; count: number }[] = [
    ...(email
      ? [
          { name: names.sent, count: email.sent },
          ...(email.followsOpens ? [{ name: names.opened, count: email.opened }] : []),
          ...(email.followsClicks ? [{ name: names.clicked, count: email.clicked }] : []),
          { name: names.unsubscribed, count: email.unsubscribed },
          ...(email.notSent ? [{ name: names.notSent, count: email.notSent }] : []),
        ]
      : step.paths
        ? pathTitles(step, kinds, tools, own.pathAt).map((name, index) => ({
            name,
            count: paths[step.paths![index]!.id] ?? 0,
          }))
        : [{ name: names.done, count: done }]),
    ...(waiting > full ? [{ name: names.waiting, count: waiting - full }] : []),
    ...(full ? [{ name: names.full, count: full }] : []),
    ...(failed ? [{ name: names.failed, count: failed }] : []),
  ];
  return (
    <section aria-label={text.results} className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 rounded-control p-4 shadow-[0_0_0_1px_var(--color-edge)] forced-colors:border">
        {shown.map(({ name, count }) => (
          <div key={name} className="flex flex-col-reverse justify-end">
            <dt className="text-small wrap-anywhere text-text-muted">
              <bdi>{name}</bdi>
            </dt>
            <dd className="font-display text-heading font-bold tabular-nums">{number(count)}</dd>
          </div>
        ))}
      </dl>
      {may('contacts.view') && waiting + failed > 0 && (
        <div>
          <h3 className="font-semibold">{text.whoIsHere}</h3>
          <People
            path={`/campaigns/${id}/people?version=${version}&days=${days}&step=${encodeURIComponent(step.id)}`}
            empty={<p className="text-text-muted">{text.nobodyHere}</p>}
            say={(person) => <Until person={person} />}
          />
        </div>
      )}
    </section>
  );
}

const isAhead = (moment: string | null): moment is string =>
  moment !== null && Date.parse(moment) > Date.now();

/** Until when someone waits, and since when. */
function Until({ person }: { person: Person }) {
  const text = useWords(resultWords);
  const { date } = useLanguage();
  const short = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;
  const { failed, fullUntil, dueAt, since } = person;
  const until = failed
    ? text.stuck
    : isAhead(fullUntil)
      ? text.fullUntil(date(fullUntil, short))
      : isAhead(dueAt)
        ? text.until(date(dueAt, short))
        : text.soon;
  return (
    <>
      <span className="block">{until}</span>
      <span className="block">{text.since(date(since, short))}</span>
    </>
  );
}

/** A list of people that gets longer when someone asks. */
function People({
  path,
  empty,
  say,
}: {
  path: string;
  empty: ReactNode;
  say: (person: Person) => ReactNode;
}) {
  const text = useWords(resultWords);
  const own = useWords(campaignWords);
  const { may } = useUser();
  const [limit, setLimit] = useState(pageSize);
  const answer = useSteady<{ people: Person[]; more: boolean }>(`${path}&limit=${limit}`);
  return (
    <Content {...answer} kind="list">
      {({ people, more }) =>
        people.length ? (
          <div className="flex flex-col gap-3">
            <List>
              {people.map((person) => {
                const { run, contact, entry } = person;
                return (
                  <ListItem
                    key={run}
                    title={
                      contact ? (
                        <TextLink to={`/contacts/${contact.id}`}>
                          <bdi>{contact.name}</bdi>
                        </TextLink>
                      ) : entry && may('entries.view') ? (
                        <TextLink to={`/forms/${entry.form}/entries/${entry.id}`}>
                          {own.spamEntry}
                        </TextLink>
                      ) : entry ? (
                        own.spamEntry
                      ) : (
                        own.hiddenPerson
                      )
                    }
                    detail={say(person)}
                  />
                );
              })}
            </List>
            {more && (
              <Button
                kind="second"
                size="small"
                className="self-start"
                onClick={() => setLimit(limit + pageSize)}
              >
                {text.more}
              </Button>
            )}
          </div>
        ) : (
          empty
        )
      }
    </Content>
  );
}

const useTitles = (steps: CampaignStep[]) => {
  const own = useWords(campaignWords);
  const { tools } = useCampaign();
  const kinds = useStepKinds();
  return (id: string) => {
    const step = allSteps(steps).find((step) => step.id === id);
    if (!step) {
      return own.goneStep;
    }
    // An email and a split on that email have the same name, so it says what kind of step it is.
    const { kind, title } = describe(step, kinds, tools, own.email);
    return kind === title ? title : `${kind} \u2068${title}\u2069`;
  };
};

function Close({ onClose }: { onClose: () => void }) {
  return (
    <Button type="button" kind="second" onClick={onClose}>
      {useWords(words).close}
    </Button>
  );
}

/** Who went through a version, or who is in it now. */
export function PeopleDialog({
  id,
  version,
  steps,
  now: isNow,
  onClose,
}: {
  id: string;
  version: number;
  steps: CampaignStep[];
  now: boolean;
  onClose: () => void;
}) {
  const text = useWords(resultWords);
  const own = useWords(campaignWords);
  const { date } = useLanguage();
  const { days } = usePeriod();
  const titleOf = useTitles(steps);
  const [only, setOnly] = useState<'all' | 'now'>(isNow ? 'now' : 'all');
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={text.people}
      intro={only === 'now' ? text.peopleNowText : text.peopleText}
      actions={<Close onClose={onClose} />}
    >
      <div className="flex flex-col gap-4">
        <Segmented
          label={text.show}
          options={[
            { value: 'all', label: text.everyone },
            { value: 'now', label: text.onlyNow },
          ]}
          value={only}
          onChange={setOnly}
        />
        <People
          key={only}
          path={`/campaigns/${id}/people?version=${version}&days=${days}&now=${only === 'now'}`}
          empty={<Empty title={text.nobody}>{text.nobodyText}</Empty>}
          say={({ startedAt, step, hidden, failed, reason }) => (
            <>
              <span className="block">
                {hidden
                  ? text.hiddenPlace
                  : step
                    ? text.at(titleOf(step))
                    : runState({ reason, failed, isAtEnd: !reason }, own)}
              </span>
              <span className="block">{text.started(date(startedAt, moment))}</span>
            </>
          )}
        />
      </div>
    </Dialog>
  );
}

/** Finds someone, and shows which way each of their runs took. */
export function FindPerson({ id, onClose }: { id: string; onClose: () => void }) {
  const text = useWords(resultWords);
  const [contact, setContact] = useState<{ id: string; name: string }>();
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={text.find}
      intro={text.findText}
      actions={<Close onClose={onClose} />}
    >
      <div className="flex min-h-72 flex-col gap-6">
        <ContactChoice
          label={text.contact}
          placeholder={text.contactPlaceholder}
          value={contact}
          onChange={setContact}
        />
        {contact && <Runs key={contact.id} path={`/campaigns/${id}/people/${contact.id}`} />}
      </div>
    </Dialog>
  );
}

function Runs({ path }: { path: string }) {
  const text = useWords(resultWords);
  const own = useWords(campaignWords);
  const { number, date } = useLanguage();
  const answer = useApi<WayOf[]>(path);
  return (
    <Content {...answer} empty={<p className="text-text-muted">{text.noRuns}</p>}>
      {(runs) => (
        <div className="flex flex-col gap-7">
          {runs.map((run) => {
            const title = text.run(own.version(number(run.version)), date(run.startedAt, moment));
            const { dueAt, fullUntil, failed } = run;
            return (
              <section key={run.id} aria-label={title}>
                <h3 className="font-semibold">{title}</h3>
                <p className="mb-3 text-small text-text-muted">
                  {[
                    runState(run, own),
                    failed
                      ? ''
                      : isAhead(fullUntil)
                        ? text.fullUntil(date(fullUntil, moment))
                        : isAhead(dueAt)
                          ? text.until(date(dueAt, moment))
                          : '',
                  ]
                    .filter(Boolean)
                    .join('. ')}
                </p>
                <RunSteps run={run} />
              </section>
            );
          })}
        </div>
      )}
    </Content>
  );
}

/** How many runs left, why, and after which step. */
export function LeftDialog({
  results,
  steps,
  onClose,
}: {
  results: CampaignResults;
  steps: CampaignStep[];
  onClose: () => void;
}) {
  const text = useWords(resultWords);
  const own = useWords(campaignWords);
  const { number } = useLanguage();
  const titleOf = useTitles(steps);
  const { left, atEnd } = results;
  return (
    <Dialog
      open
      onClose={onClose}
      title={text.left}
      intro={text.leftText}
      actions={<Close onClose={onClose} />}
    >
      {left.length ? (
        <List>
          {left.map(({ reason, step, runs }) => (
            <ListItem
              key={`${reason} ${step}`}
              title={runState({ reason, failed: false, isAtEnd: false }, own)}
              detail={step ? text.after(titleOf(step)) : text.beforeAll}
              after={<span className="font-semibold tabular-nums">{number(runs)}</span>}
            />
          ))}
        </List>
      ) : (
        <Empty title={text.nobodyLeft}>{text.nobodyLeftText}</Empty>
      )}
      {atEnd > 0 && (
        <p className="mt-4 text-small text-text-muted">{text.atEnd(atEnd, number(atEnd))}</p>
      )}
    </Dialog>
  );
}
