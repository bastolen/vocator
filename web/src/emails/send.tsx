import {
  PaperPlaneTiltIcon,
  PauseIcon,
  PlayIcon,
  StopIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Card,
  Checkbox,
  ChoicesField,
  Content,
  DateField,
  Dialog,
  Empty,
  List,
  ListItem,
  Menu,
  Notice,
  Progress,
  Section,
  Radios,
  Stack,
  Status,
  TextLink,
  TimeField,
  toast,
  useLanguage,
  useWords,
  type StatusProps,
} from '@vocator/ui-kit';

import type { SkipReason } from '../../../server/src/broadcast-people.ts';
import { sentWords } from '../contacts/sent-words.ts';
import { BrokenSegments } from '../segments/broken-segments.tsx';
import { segmentWords } from '../segments/words.ts';
import { sure } from '../sure.ts';
import { useExplain, useTask } from '../use-task.ts';
import { WaitsFor } from '../waits-for.tsx';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import type { Email } from './draft.ts';
import { sendWords } from './send-words.ts';
import { isOver, useBroadcasts, useCount, type Broadcast, type People } from './use-broadcasts.ts';

interface Segment {
  id: string;
  name: string;
  people: number;
  updatedAt: string | null;
  closed: boolean;
  /** A rule is about something that is gone. */
  broken: boolean;
}

/** Sends an email to everyone in segments, and shows what was sent before. */
export function Send({ email, canEmail }: { email: Email; canEmail: boolean }) {
  const text = useWords(sendWords);
  const sent = useWords(sentWords);
  const { may } = useUser();
  const broadcasts = useBroadcasts(email);
  const version = email.versions[0];
  const mayChoose = may('segments.view') && may('contacts.view');
  const { sends, follow, change } = broadcasts;
  const about = { sends, follow, change };

  /** To make a new one, or why that is not possible. */
  function start() {
    if (!version) {
      return (
        <Empty icon={PaperPlaneTiltIcon} title={text.publishFirst}>
          {text.publishFirstText}
        </Empty>
      );
    }
    if (!canEmail) {
      return (
        <Notice tone="wait" title={sent.cannotEmail}>
          {may('mail.view') && <TextLink to="/settings/email">{sent.toSettings}</TextLink>}
        </Notice>
      );
    }
    if (!mayChoose) {
      return <Notice title={text.notAllowed} />;
    }
    return <New email={email} version={version.number} follow={follow} />;
  }

  return (
    <Content
      {...broadcasts}
      // Without any, there is still something to do here.
      state={broadcasts.state === 'empty' ? 'ready' : broadcasts.state}
      kind="list"
    >
      {(all) => {
        const over = all.filter(isOver);
        return (
          <div className="flex max-w-3xl flex-col gap-10">
            {all
              .filter((one) => !isOver(one))
              .map((one) => (
                <Current key={one.id} broadcast={one} {...about} />
              ))}
            {may('emails.broadcast') && start()}
            <Section title={text.broadcasts}>
              {over.length ? (
                <List>
                  {over.map((one) => (
                    <Earlier key={one.id} broadcast={one} />
                  ))}
                </List>
              ) : (
                <p className="text-text-muted">{text.noBroadcastsText}</p>
              )}
            </Section>
          </div>
        );
      }}
    </Content>
  );
}

/** Chooses who gets it and when. */
function New({
  email,
  version,
  follow,
}: {
  email: Email;
  version: number;
  follow: (broadcast: Broadcast) => void;
}) {
  const text = useWords(sendWords);
  const { number, date } = useLanguage();
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const segments = useApi<Segment[]>('/segments');
  const empty = { segments: [] as string[], without: [] as string[], again: false };
  const [who, setWho] = useState(empty);
  const [isLater, setIsLater] = useState(false);
  const [day, setDay] = useState('');
  const [time, setTime] = useState('09:00');
  const [inBackground, setInBackground] = useState(true);
  const [wrong, setWrong] = useState<{ segments?: string; moment?: string }>({});
  /** What someone is asked about. With the same ID, pressing again sends nothing twice. */
  const [asked, setAsked] = useState<{ id: string; startAt?: string }>();
  const people: People = { email: email.id, ...who };
  const counted = useCount(people);
  /** With nobody who can get it, a test still shows what would happen. */
  const isTest = Boolean(counted.count?.skipped['test-mode']);
  const change = (next: Partial<typeof who>) => {
    setWrong({});
    setWho((before) => ({ ...before, ...next }));
  };
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' });

  function ask() {
    const start = isLater && day && time ? new Date(`${day}T${time}`) : undefined;
    const isPast = isLater && (!start || start.getTime() <= Date.now());
    const next = {
      ...(!who.segments.length && { segments: text.segmentsNeeded }),
      ...(isPast && { moment: text.pastMoment }),
    };
    setWrong(next);
    if (Object.keys(next).length) {
      return;
    }
    setAsked({ id: crypto.randomUUID(), startAt: start?.toISOString() });
  }

  return (
    <Section title={text.newBroadcast} intro={text.newBroadcastText}>
      <Content
        {...segments}
        kind="form"
        empty={
          <Empty
            icon={UsersThreeIcon}
            title={text.noSegments}
            action={
              <Button kind="second" to="/segments">
                {text.toSegments}
              </Button>
            }
          >
            {text.noSegmentsText}
          </Empty>
        }
      >
        {(all) => (
          <Stack gap="large">
            <Stack>
              <Choice
                label={text.segments}
                hint={text.segmentsHint}
                error={wrong.segments}
                segments={all}
                values={who.segments}
                onChange={(segments) =>
                  change({ segments, without: who.without.filter((id) => !segments.includes(id)) })
                }
              />
              <Choice
                label={text.without}
                hint={text.withoutHint}
                placeholder={text.none}
                segments={all}
                values={who.without}
                onChange={(without) =>
                  change({ without, segments: who.segments.filter((id) => !without.includes(id)) })
                }
              />
              <BrokenSegments segments={all} chosen={[...who.segments, ...who.without]} />
              <Checkbox
                label={text.again}
                checked={who.again}
                onChange={({ target }) => change({ again: target.checked })}
              />
            </Stack>
            <Stack>
              <Radios
                beside
                label={text.when}
                options={[
                  { value: 'now', label: text.now },
                  { value: 'later', label: text.later },
                ]}
                value={isLater ? 'later' : 'now'}
                onChange={(value) => {
                  setWrong({});
                  setIsLater(value === 'later');
                }}
              />
              {isLater ? (
                <>
                  <div className="flex flex-wrap items-start gap-4">
                    <div className="w-56 max-w-full">
                      <DateField
                        label={text.day}
                        error={wrong.moment}
                        min={isoToday()}
                        value={day}
                        onChange={(day) => {
                          setWrong({});
                          setDay(day);
                        }}
                      />
                    </div>
                    <div className="w-32">
                      <TimeField
                        label={text.time}
                        required
                        value={time}
                        onChange={({ target }) => {
                          setWrong({});
                          setTime(target.value);
                        }}
                      />
                    </div>
                  </div>
                  <p className="text-small text-text-muted">
                    {text.zone(timeZone.replaceAll('_', ' '))} {text.laterText}
                  </p>
                </>
              ) : (
                <Checkbox
                  label={text.inBackground}
                  hint={inBackground ? text.inBackgroundHint : text.inBrowserHint}
                  checked={inBackground}
                  onChange={({ target }) => setInBackground(target.checked)}
                />
              )}
            </Stack>
            {who.segments.length > 0 && <Numbers counted={counted} isLater={isLater} />}
            <div>
              <Button
                icon={PaperPlaneTiltIcon}
                disabled={!isLater && counted.count?.people === 0 && !isTest && !counted.isBusy}
                onClick={ask}
              >
                {isLater ? text.plan : text.send}
              </Button>
            </div>
          </Stack>
        )}
      </Content>
      {asked && (
        <Ask
          title={
            asked.startAt
              ? text.planQuestion(moment(asked.startAt))
              : counted.count
                ? counted.count.isEstimate
                  ? text.aboutQuestion(number(counted.count.people))
                  : text.sendQuestion(counted.count.people, number(counted.count.people))
                : text.newBroadcast
          }
          intro={[
            asked.startAt ? text.planText : text.sendText(number(version)),
            isTest && text.testText,
          ]
            .filter(Boolean)
            .join(' ')}
          action={asked.startAt ? text.plan : text.send}
          onClose={() => setAsked(undefined)}
          onDone={async () => {
            const way = inBackground || asked.startAt ? 'background' : 'browser';
            const json = { ...people, ...asked, way };
            const broadcast = await api<Broadcast>('/broadcasts', { json });
            setAsked(undefined);
            setWho(empty);
            setIsLater(false);
            follow(broadcast);
            const { startAt } = asked;
            // It is above this form, which can be out of sight. The dialog gives the focus back first.
            setTimeout(() => document.getElementById(broadcast.id)?.focus());
            toast({ title: startAt ? text.planned(moment(startAt)) : text.started });
          }}
        />
      )}
    </Section>
  );
}

const isoToday = () => {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

/** Segments with how many people are in them, and since when that is so. */
function Choice({
  segments,
  ...props
}: Omit<Parameters<typeof ChoicesField>[0], 'options'> & { segments: Segment[] }) {
  const text = useWords(sendWords);
  const { number } = useLanguage();
  const { moment } = useWhen();
  const { misses } = useWords(segmentWords);
  return (
    <ChoicesField
      {...props}
      options={segments
        .filter(({ closed }) => !closed)
        .map(({ id, name, people, updatedAt, broken }) => ({
          ...{ value: id, label: name },
          detail: [
            updatedAt
              ? text.inSegment(people, number(people), lower(moment(updatedAt)))
              : text.neverUpdated,
            ...(broken ? [misses] : []),
          ].join(', '),
        }))}
    />
  );
}

/** For in the middle of a sentence. */
const lower = (words: string) => sure(words[0]).toLowerCase() + words.slice(1);

/** How many people get it, and why others do not. */
function Numbers({
  counted: { count, failed, isBusy, again },
  isLater,
}: {
  counted: ReturnType<typeof useCount>;
  isLater: boolean;
}) {
  const text = useWords(sendWords);
  const explain = useExplain();
  const { number } = useLanguage();
  if (failed && !isBusy) {
    return (
      <Notice
        tone="bad"
        title={explain(failed)}
        action={
          <Button kind="second" size="small" onClick={again}>
            {text.countAgain}
          </Button>
        }
      />
    );
  }
  const reasons = Object.keys(text.reasons) as SkipReason[];
  const skipped = reasons.filter((reason) => count?.skipped[reason]);
  return (
    <Card quiet aria-live="polite" aria-busy={isBusy}>
      {!count ? (
        <p>{text.counting}</p>
      ) : (
        <div className={isBusy ? 'opacity-60' : undefined}>
          <p className="text-subheading font-semibold">
            {count.isEstimate
              ? text.about(number(count.people))
              : text.getIt(count.people, number(count.people))}
          </p>
          {skipped.length > 0 && (
            <>
              <p className="mt-3 text-small text-text-muted">{text.skipped}</p>
              <dl className="mt-1">
                {skipped.map((reason) => (
                  <div key={reason} className="flex justify-between gap-4 py-1">
                    <dt>{text.reasons[reason]}</dt>
                    <dd className="shrink-0 tabular-nums">
                      {count.isEstimate
                        ? text.aboutNumber(number(sure(count.skipped[reason])))
                        : number(sure(count.skipped[reason]))}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {(count.isEstimate || isLater) && (
            <p className="mt-3 text-small text-text-muted">
              {count.isEstimate && text.estimate} {isLater && text.countLater}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

function Ask({
  title,
  intro,
  action,
  cancel,
  onClose,
  onDone,
}: {
  title: string;
  intro: ReactNode;
  action: string;
  cancel?: string;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => run(onDone)}
      title={title}
      intro={intro}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {cancel ?? own.cancel}
          </Button>
          <Button busy={busy}>{action}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}

const tones: Record<Broadcast['status'], StatusProps['tone']> = {
  ...{ planned: 'wait', sending: 'live', paused: 'wait', sent: 'good', stopped: 'quiet' },
};

/** Where it goes, with the segments that are left out. */
export function useTitle() {
  const text = useWords(sendWords);
  const { locale } = useLanguage();
  const names = (segments: Broadcast['segments']) =>
    new Intl.ListFormat(locale).format(
      segments.map(({ name }) => (name === null ? text.hiddenSegment : `\u2068${name}\u2069`)),
    );
  return ({ segments, without }: Broadcast) =>
    [text.to(names(segments)), without.length > 0 && text.leavingOut(names(without))]
      .filter(Boolean)
      .join(', ');
}

const countOrder = ['sent', 'sending', 'waiting', 'held', 'test', 'failed', 'unclear'] as const;

/** What happened to the emails, such as "412 sent, 3 held back". */
function useCounts() {
  const text = useWords(sendWords);
  const { number } = useLanguage();
  return ({ count, status, total, limited }: Broadcast) => {
    const known = countOrder.flatMap((key) =>
      count[key] ? [text.counts[key](number(count[key]))] : [],
    );
    const left = (total ?? 0) - Object.values(count).reduce((sum, count) => sum + count, 0);
    if (status === 'stopped' && left > 0) {
      known.push(text.notReached(number(left)));
    }
    if (limited) {
      known.push(text.limited(number(limited)));
    }
    return known.join(', ') || (status === 'sent' ? text.nobody : '');
  };
}

/** One that did not end. */
function Current({
  broadcast,
  sends,
  follow,
  change,
}: { broadcast: Broadcast } & Pick<
  ReturnType<typeof useBroadcasts>,
  'sends' | 'follow' | 'change'
>) {
  const text = useWords(sendWords);
  const sent = useWords(sentWords);
  const { may } = useUser();
  const { date, number } = useLanguage();
  const titleOf = useTitle();
  const countsOf = useCounts();
  const { busy, run, problem } = useTask();
  const [isStopping, setIsStopping] = useState(false);
  /** How they want to continue, while they read what the risk is. */
  const [asks, setAsks] = useState<'browser' | 'background'>();
  const { id, status, way, count, total, startAt, startedAt, nextTry, isWaiting, isTest } =
    broadcast;
  const by = `\u2068${broadcast.userName}\u2069`;
  const isHere = sends === id;
  // The page of a contact leads to one of them.
  const isWanted = useRef(useSearchParams()[0].get('broadcast') === id);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isWanted.current) {
      card.current?.focus();
    }
  }, []);
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' });
  // eslint-disable-next-line react-hooks/purity -- Something else draws this again as time goes by.
  const isDue = Date.parse(startAt) <= Date.now();
  const done = (total ?? 0) - (count.waiting ?? 0) - (count.sending ?? 0);
  const why = broadcast.problem;
  const { reports } = broadcast;
  function whyPaused() {
    if ((why === 'bounces' || why === 'spam') && reports) {
      const { sent, bounced, spam } = reports;
      const count = why === 'spam' ? spam : bounced;
      const part = number(sent && count / sent, { style: 'percent', maximumFractionDigits: 1 });
      return text.tooMany[why](number(count), number(sent), part);
    }
    return why
      ? (text.whyPaused[why] ?? sent.problems[why as keyof typeof sent.problems])
      : undefined;
  }
  const goOnIn = async (way: 'browser' | 'background') =>
    follow(await api<Broadcast>(`/broadcasts/${id}/continue`, { json: { way } }));
  const goOn = (way: 'browser' | 'background') =>
    reports ? setAsks(way) : void run(() => goOnIn(way));
  return (
    <Card ref={card} id={id} tabIndex={-1} role="group" aria-label={titleOf(broadcast)}>
      <Stack>
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h2 className="text-subheading font-semibold">{titleOf(broadcast)}</h2>
            <p className="text-small text-text-muted">
              {status !== 'planned'
                ? text.by(moment(startedAt ?? startAt), by)
                : isDue
                  ? text.startsSoon
                  : text.startsAt(moment(startAt))}
            </p>
          </div>
          <Status tone={tones[status]}>{text.statuses[status]}</Status>
        </div>
        {total !== null && total > 0 && (
          <div aria-live="off">
            <Progress label={text.progress} value={done} max={total} />
            <p className="mt-1 text-small text-text-muted">{countsOf(broadcast)}</p>
          </div>
        )}
        {status === 'paused' && why && (
          <Notice tone={why === 'closed' || why === 'test-mode' ? 'wait' : 'bad'}>
            {whyPaused()}
          </Notice>
        )}
        {status === 'sending' && nextTry && (
          <p>{text.triesAgain(date(nextTry, { timeStyle: 'short' }))}</p>
        )}
        {isTest && <p>{text.isTest}</p>}
        {isHere && <Notice>{text.keepOpen}</Notice>}
        {way === 'browser' && !isHere && status === 'sending' && <p>{text.otherPage}</p>}
        {isWaiting && !nextTry && <WaitsFor command="email:send" />}
        {problem && <Notice tone="bad" title={problem} />}
        {may('emails.broadcast') && (
          <div className="flex flex-wrap gap-2">
            {status === 'sending' && (
              <Button
                kind="second"
                icon={PauseIcon}
                busy={busy}
                onClick={() => run(() => change(id, 'pause'))}
              >
                {text.pause}
              </Button>
            )}
            {status === 'paused' && (
              <Menu
                items={[
                  { label: text.goOnBackground, onSelect: () => goOn('background') },
                  { label: text.goOnHere, onSelect: () => goOn('browser') },
                ]}
                trigger={(open) => (
                  <Button {...open} icon={PlayIcon} busy={busy}>
                    {text.goOn}
                  </Button>
                )}
              />
            )}
            <Button kind="second" icon={StopIcon} onClick={() => setIsStopping(true)}>
              {text.stop}
            </Button>
          </div>
        )}
      </Stack>
      {asks && (
        <Ask
          title={text.goOnQuestion}
          intro={
            <>
              <span className="block font-semibold">{whyPaused()}</span>
              <span className="mt-2 block">{text.goOnRisk}</span>
            </>
          }
          action={text.goOnAnyway}
          onClose={() => setAsks(undefined)}
          onDone={async () => {
            await goOnIn(asks);
            setAsks(undefined);
          }}
        />
      )}
      {isStopping && (
        <Ask
          title={text.stopQuestion}
          intro={text.stopText}
          action={text.stop}
          cancel={text.keepGoing}
          onClose={() => setIsStopping(false)}
          onDone={async () => {
            await change(id, 'stop');
            setIsStopping(false);
          }}
        />
      )}
    </Card>
  );
}

/** One that is over. */
function Earlier({ broadcast }: { broadcast: Broadcast }) {
  const text = useWords(sendWords);
  const { moment } = useWhen();
  const titleOf = useTitle();
  const countsOf = useCounts();
  const { status, startedAt, createdAt, userName } = broadcast;
  return (
    <ListItem
      to={broadcast.startedAt ? `?tab=results&broadcast=${broadcast.id}` : undefined}
      title={titleOf(broadcast)}
      detail={
        <>
          <span className="block">{countsOf(broadcast)}</span>
          {text.by(moment(startedAt ?? createdAt), `\u2068${userName}\u2069`)}
        </>
      }
      after={<Status tone={tones[status]}>{text.statuses[status]}</Status>}
    />
  );
}
