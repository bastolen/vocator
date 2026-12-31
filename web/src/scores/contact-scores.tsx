import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Card,
  Content,
  Dialog,
  Line,
  More,
  LineSample,
  mostLines,
  Notice,
  NumberField,
  Section,
  Segmented,
  SelectField,
  Tag,
  TextArea,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { OneContact } from '../contacts/use-contacts.ts';
import { sure } from '../sure.ts';
import { useWide } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { isolate, useShownTitle, withSign } from './use-scores.ts';
import { scoreWords } from './words.ts';

interface ContactScore {
  id: string;
  title: string;
  points: number;
  /** The name of the level that they have now. */
  level: string;
  next: { title: string; least: number } | null;
  /** With how many points the graph starts. */
  before: number;
  /** The points at the end of each day on which they changed. */
  days: { day: string; points: number }[];
}

interface Scores {
  from: string;
  to: string;
  mayEdit: boolean;
  /** Since when they have no scores, because they do not want that. */
  leftOutAt: string | null;
  scores: ContactScore[];
}

const periods = ['30', '90', '365', '730'] as const;
type Period = (typeof periods)[number];

/** The scores of a contact, with a graph of how they changed. */
export function ContactScores({
  contact,
  name,
  onChanged,
}: {
  contact: OneContact;
  name: string;
  onChanged: () => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const { date } = useLanguage();
  const [values, setValues] = useSearchParams();
  const period = periods.find((period) => period === values.get('scores')) ?? '90';
  const { data, ...answer } = useApi<Scores>(`/contacts/${contact.id}/scores?days=${period}`);
  // What is there stays until another period has loaded, so the page does not jump.
  const [last, setLast] = useState<{ data: Scores; period: Period }>();
  if (data && data !== last?.data) {
    setLast({ data, period });
  }
  const [changes, setChanges] = useState(false);
  const isUsed = last?.data.scores.some(
    ({ points, before, days }) => points || before || days.length,
  );
  const done = () => {
    setChanges(false);
    answer.reload();
    onChanged();
  };
  return (
    <Section
      title={own.scores}
      actions={
        <>
          {isUsed && (
            <div className="w-44 sm:-my-1.5">
              <SelectField
                hideLabel
                label={text.period}
                value={period}
                options={periods.map((value) => ({ value, label: text.periods[value] }))}
                onChange={(value) =>
                  setValues(
                    (before) => {
                      before.set('scores', value);
                      return before;
                    },
                    { replace: true, preventScrollReset: true },
                  )
                }
              />
            </div>
          )}
          {last?.data.mayEdit && last.data.scores.length > 0 && (
            <Button kind="second" className="sm:-my-1.5" onClick={() => setChanges(true)}>
              {text.change}
            </Button>
          )}
        </>
      }
    >
      <Content
        {...answer}
        kind="text"
        data={last}
        state={last && answer.state === 'loading' ? 'ready' : answer.state}
      >
        {({ data, period }) => (
          <>
            {data.leftOutAt ? (
              <p>{text.leftOutSince(date(data.leftOutAt, { dateStyle: 'long' }))}</p>
            ) : data.scores.length ? (
              <Shown {...{ data, period, name }} hasGraph={Boolean(isUsed)} />
            ) : (
              <p className="text-text-muted">{text.noScores}</p>
            )}
            {changes && (
              <ChangeScore
                contact={contact}
                scores={data.scores}
                onClose={() => setChanges(false)}
                onDone={done}
              />
            )}
          </>
        )}
      </Content>
    </Section>
  );
}

/**
 * Whether the graph or the cards are open. A cookie remembers it for every contact, until then they
 * start as `first` says.
 */
function useOpen(part: 'graph' | 'cards', first: boolean) {
  const cookie = `vocator-score-${part}`;
  const [chosen, setChosen] = useState(
    () => document.cookie.match(`(?:^|; )${cookie}=(open|closed)`)?.[1],
  );
  const isOpen = chosen ? chosen === 'open' : first;
  const choose = (open: boolean) => {
    // The browser also says so when the page itself opens it.
    if (open === isOpen) {
      return;
    }
    const next = open ? 'open' : 'closed';
    const year = 60 * 60 * 24 * 365;
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${cookie}=${next}; Path=/; Max-Age=${year}; SameSite=Lax${secure}`;
    setChosen(next);
  };
  return { open: isOpen, onToggle: choose };
}

function Shown({
  data: { from, to, scores },
  period,
  name,
  hasGraph,
}: {
  data: Scores;
  period: Period;
  name: string;
  hasGraph: boolean;
}) {
  const text = useWords(scoreWords);
  const { number, locale } = useLanguage();
  const shown = useShownTitle();
  const isWide = useWide();
  const graph = useOpen('graph', true);
  // On a phone, more than one card pushes the details far down.
  const levels = useOpen('cards', isWide || scores.length === 1);
  const cards = scores.map(({ id, title, points, level, next, before }, place) => (
    <li key={id} className="min-w-0">
      <Card className="flex h-full flex-col gap-1 p-4!">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {hasGraph && place < mostLines && <LineSample line={place} />}
          <h3 className="min-w-0 font-semibold wrap-anywhere">
            <bdi>{shown(title)}</bdi>
          </h3>
          <span className="ms-auto">
            <Tag wrap>{shown(level)}</Tag>
          </span>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-display text-title font-bold tabular-nums">
            <bdi>{number(points)}</bdi>
          </span>
          {hasGraph && (
            <span className="text-small text-text-muted">
              {points === before
                ? text.noChange
                : text.since[period](withSign(points - before, locale))}
            </span>
          )}
        </p>
        <p className="text-small text-text-muted">
          {next ? text.next(isolate(shown(next.title)), number(next.least)) : text.highest}
        </p>
      </Card>
    </li>
  ));
  const list = (
    <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">{cards}</ul>
  );
  if (!hasGraph) {
    return list;
  }
  return (
    <div className="[&>details+details]:border-t-0">
      <More flush title={text.graphTitle} {...graph}>
        <Graph {...{ from, to, name }} scores={scores.slice(0, mostLines)} />
        {scores.length > mostLines && (
          <p className="mt-2 text-small text-text-muted">{text.firstOnly(number(mostLines))}</p>
        )}
      </More>
      <More flush title={text.pointsAndLevels} {...levels}>
        {list}
      </More>
    </div>
  );
}

/** `Date` reads a day without a time as UTC, where every day is as long as the others. */
const oneDay = 24 * 60 * 60 * 1000;

/** A line for each score. It stays the same until a day on which the score changed. */
function Graph({
  from,
  to,
  name,
  scores,
}: Pick<Scores, 'from' | 'to' | 'scores'> & { name: string }) {
  const text = useWords(scoreWords);
  const { date } = useLanguage();
  const shown = useShownTitle();
  // One day alone makes no line, so then it starts a day earlier, with the points from before.
  const start = Date.parse(from) - (from === to ? oneDay : 0);
  const count = (Date.parse(to) - start) / oneDay + 1;
  const days = Array.from({ length: count }, (_, at) =>
    new Date(start + at * oneDay).toISOString().slice(0, 10),
  );
  const hasYears = days[0]?.slice(0, 4) !== to.slice(0, 4);
  const changed = new Set(scores.flatMap(({ days }) => days.map(({ day }) => day)));
  // At noon, so no time zone makes it the day before.
  const dayOf = (day: string) =>
    date(new Date(`${day}T12:00:00`), {
      ...{ day: 'numeric', month: 'short', ...(hasYears && { year: 'numeric' }) },
    });
  return (
    <Line
      {...{ steps: true, namesAtEnd: true, ticks: true }}
      label={text.graph(name)}
      periods={days.map(dayOf)}
      stops={days.flatMap((day, at) =>
        at === 0 || at === count - 1 || changed.has(day) ? [at] : [],
      )}
      lines={scores.map(({ title, before, days: own }) => {
        const points = new Map(own.map(({ day, points }) => [day, points]));
        let now = before;
        return { title: shown(title), values: days.map((day) => (now = points.get(day) ?? now)) };
      })}
    />
  );
}

/** Adds or takes away points by hand, or sets the score to a number. It asks why. */
function ChangeScore({
  contact,
  scores,
  onClose,
  onDone,
}: {
  contact: OneContact;
  scores: ContactScore[];
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const shown = useShownTitle();
  const [scoreId, setScoreId] = useState(sure(scores[0]).id);
  const [way, setWay] = useState<'add' | 'take' | 'set'>('add');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const { busy, run, error, problem, clear } = useTask();
  const now = scores.find(({ id }) => id === scoreId)?.points ?? 0;
  const isNumber = way === 'set' ? /^-?\d+$/.test(points) : /^\d+$/.test(points) && +points > 0;
  const after = way === 'set' ? +points : way === 'add' ? now + +points : now - +points;
  const isOfPoints = error?.code === 'score-points';

  async function save() {
    clear();
    setChecked(true);
    if (!isNumber || !reason.trim()) {
      return;
    }
    const json = { scoreId, way, points: +points, reason };
    if (await run(() => api(`/contacts/${contact.id}/scores`, { json }))) {
      toast({ title: own.saved });
      onDone();
    }
  }

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => void save()}
      title={text.change}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{own.save}</Button>
        </>
      }
    >
      {problem && !isOfPoints && <Notice tone="bad" title={problem} />}
      {scores.length > 1 && (
        <SelectField
          label={text.score}
          value={scoreId}
          onChange={setScoreId}
          options={scores.map(({ id, title }) => ({ value: id, label: shown(title) }))}
        />
      )}
      <Segmented
        label={text.way}
        value={way}
        onChange={setWay}
        options={(['add', 'take', 'set'] as const).map((value) => ({
          ...{ value, label: text.ways[value] },
        }))}
      />
      <NumberField
        autoFocus
        label={text.howMany}
        hint={isNumber ? text.becomes(number(now), number(after)) : text.now(number(now))}
        step={1}
        min={way === 'set' ? undefined : 1}
        value={points}
        error={checked && !isNumber ? text.badPoints : isOfPoints ? problem : undefined}
        onChange={({ target }) => setPoints(target.value)}
      />
      <TextArea
        name="reason"
        rows={3}
        maxLength={500}
        label={text.reason}
        hint={text.reasonHint}
        value={reason}
        error={checked && !reason.trim() ? text.reasonMissing : undefined}
        onChange={({ target }) => setReason(target.value)}
      />
    </Dialog>
  );
}

/** Someone can say that they want no scores. That deletes the ones they have, so it asks first. */
export function LeaveOutOfScores({
  contact,
  name,
  onClose,
  onDone,
}: {
  contact: OneContact;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <Dialog
      open
      tone="bad"
      title={text.leaveOutTitle(name)}
      intro={text.leaveOutText}
      onClose={onClose}
      onSubmit={async () => {
        if (await run(() => saveLeftOut(contact, true))) {
          onDone();
        }
      }}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button kind="danger" busy={busy}>
            {text.leaveOut}
          </Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}

export const saveLeftOut = (contact: OneContact, leftOut: boolean) =>
  api(`/contacts/${contact.id}/scores/left-out`, { method: 'PUT', json: { leftOut } });
