import { EyeIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  IconButton,
  List,
  ListItem,
  Notice,
  Radios,
  Stack,
  Status,
  Switch,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { CampaignStart } from '../../../server/src/campaign-content.ts';
import type { CampaignState, RunCounts, VersionRow } from '../../../server/src/campaign-live.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { actionWords } from './action-words.ts';
import { useCampaign } from './context.ts';
import { eventWords } from './event-words.ts';
import { MomentFields } from './time-fields.tsx';
import { campaignWords } from './words.ts';

/** As the browser gets it. */
export type Version = Omit<VersionRow, 'liveAt' | 'plannedFor' | 'endsAt'> & {
  liveAt: string;
  plannedFor: string | null;
  endsAt: string | null;
};
export type State = Omit<CampaignState, 'liveAt' | 'stoppedAt' | 'endsAt' | 'plan' | 'pause'> & {
  liveAt: string | null;
  stoppedAt: string | null;
  endsAt: string | null;
  plan: { version: number; at: string } | null;
  pause: (Omit<NonNullable<CampaignState['pause']>, 'at'> & { at: string }) | null;
};

/** Not "now" or "today", because these stay in a sentence about when it began. */
export const moment = { dateStyle: 'long', timeStyle: 'short' } as const;

/** For what someone plans: in the time zone of Vocator, just like where they chose it. */
export function usePlanMoment(): Intl.DateTimeFormatOptions {
  const { timeZone } = useCampaign();
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (own === timeZone) {
    return moment;
  }
  return {
    ...{ year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' },
    ...{ timeZone, timeZoneName: 'short' },
  };
}

export const useVersions = (id: string) => useApi<Version[]>(`/campaigns/${id}/versions`);

const statusTones = {
  live: 'live',
  paused: 'wait',
  stopped: 'quiet',
  planned: 'wait',
  draft: 'draft',
} as const;

export function CampaignStatus({ status }: { status: State['status'] }) {
  const text = useWords(campaignWords);
  return <Status tone={statusTones[status]}>{text.statuses[status]}</Status>;
}

interface DayAndTime {
  date: string;
  time: string;
}
type EndOrFinish = 'finish' | 'end';

/** Asks before the draft becomes the version that new people get. */
export function GoLive({
  id,
  state,
  revision,
  startsWith,
  deletes,
  onClose,
  onDone,
}: {
  id: string;
  state: State;
  revision: string;
  startsWith: CampaignStart['type'];
  /** Whether a step in it deletes contacts. */
  deletes: boolean;
  onClose: () => void;
  onDone: (version: number) => void;
}) {
  const text = useWords(campaignWords);
  const event = useWords(eventWords);
  const own = useWords(words);
  const actions = useWords(actionWords);
  const { number, date } = useLanguage();
  const { busy, run, problem } = useTask();
  const [older, setOlder] = useState<EndOrFinish>('finish');
  const planned = usePlanMoment();
  const [at, setAt] = useState<DayAndTime>();
  const [until, setUntil] = useState<DayAndTime>();
  /** Someone pressed the button before every date was there. */
  const [isAsked, setAsked] = useState(false);
  const missing = (moment?: DayAndTime) => Boolean(moment && !(moment.date && moment.time));
  const errorOf = (moment: DayAndTime) =>
    isAsked && missing(moment) ? text.problems['no-date'] : undefined;
  const next = number(state.next);
  const isSegment = startsWith === 'segment';
  const { runsNow } = state.counts;
  async function save() {
    setAsked(true);
    if (missing(at) || missing(until)) {
      return;
    }
    const json = { revision, endOlder: older === 'end', at, until };
    await run(async () => {
      const { version } = await api<{ version: number }>(`/campaigns/${id}/live`, { json });
      toast({ title: at ? text.isPlanned(next) : text.isLive(next) });
      onDone(version);
    });
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.goLiveTitle(next)}
      intro={
        isSegment
          ? text.goLiveSegment
          : startsWith === 'plugin'
            ? text.goLivePlugin
            : startsWith === 'event'
              ? event.goLive
              : text.goLiveText
      }
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{at ? text.plan : text.goLive}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        {deletes && <Notice tone="bad">{actions.deletesLive}</Notice>}
        {state.pause && <Notice>{text.livePaused}</Notice>}
        {state.plan && <Notice>{text.replacesPlan(date(state.plan.at, planned))}</Notice>}
        {isSegment && <WhoStarts id={id} later={Boolean(at)} />}
        <Radios
          label={text.when}
          options={[
            { value: 'now', label: text.liveNow },
            { value: 'at', label: text.liveAt },
          ]}
          value={at ? 'at' : 'now'}
          onChange={(when) => setAt(when === 'at' ? { date: '', time: '09:00' } : undefined)}
        />
        {at && (
          <MomentFields
            label={text.firstDay}
            value={at}
            error={errorOf(at)}
            onChange={(part) => setAt({ ...at, ...part })}
          />
        )}
        <Switch
          label={text.hasEnd}
          hint={text.hasEndHint}
          on={Boolean(until)}
          onChange={(on) => setUntil(on ? { date: '', time: '17:00' } : undefined)}
        />
        {until && (
          <div role="group" aria-label={text.hasEnd} className="flex flex-col gap-4">
            <MomentFields
              label={text.lastDay}
              value={until}
              error={errorOf(until)}
              onChange={(part) => setUntil({ ...until, ...part })}
            />
          </div>
        )}
        {runsNow > 0 && (
          <Radios
            label={text.whoIsIn(runsNow, number(runsNow))}
            options={[
              { value: 'finish', label: text.finish, detail: text.finishOld },
              { value: 'end', label: at ? text.endThen : text.end, detail: text.endOld },
            ]}
            value={older}
            onChange={setOlder}
          />
        )}
      </Stack>
    </Dialog>
  );
}

/** How many people in the segment start as soon as the draft goes live. */
function WhoStarts({ id, later }: { id: string; later: boolean }) {
  const text = useWords(campaignWords);
  const { number } = useLanguage();
  const people = useApi<{ people: number }>(`/campaigns/${id}/present`).data?.people;
  if (people === undefined) {
    return null;
  }
  return <Notice>{text[later ? 'startThen' : 'startNow'](people, number(people))}</Notice>;
}

/** Asks what happens to whoever is in it now. For a campaign that stopped, it only ends those. */
export function StopCampaign({
  id,
  state,
  onClose,
  onDone,
}: {
  id: string;
  state: State;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { busy, run, problem } = useTask();
  // One that finishes can be paused too.
  const isLive = ['live', 'paused'].includes(state.status);
  const [now, setNow] = useState<EndOrFinish>(isLive ? 'finish' : 'end');
  const { runsNow } = state.counts;
  async function save() {
    const json = { endRuns: now === 'end' };
    if (!(await run(() => api(`/campaigns/${id}/stop`, { json })))) {
      return;
    }
    toast({ title: isLive ? text.isStopped : text.runsEnded });
    onDone();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={isLive ? text.stopTitle : text.endTitle(runsNow, number(runsNow))}
      intro={isLive ? text.stopText : text.endNow}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{isLive ? text.stop : text.endRuns}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        {isLive && runsNow > 0 && (
          <Radios
            label={text.whoIsIn(runsNow, number(runsNow))}
            options={[
              { value: 'finish', label: text.finish, detail: text.finishStop },
              { value: 'end', label: text.end, detail: text.endNow },
            ]}
            value={now}
            onChange={setNow}
          />
        )}
      </Stack>
    </Dialog>
  );
}

/** Every version that was live, the newest first. */
export function VersionsDialog({
  id,
  isPaused,
  onOpen,
  onPeople,
  onClose,
}: {
  id: string;
  isPaused: boolean;
  onOpen: (version: Version) => void;
  /** Shows who they are, or only who is in it now. */
  onPeople?: (version: Version, now: boolean) => void;
  onClose: () => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const { someone } = text;
  const { number, date } = useLanguage();
  const say = useSayCounts();
  const planned = usePlanMoment();
  const versions = useVersions(id);
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={text.versions}
      intro={text.versionsText}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.close}
        </Button>
      }
    >
      <Content {...versions}>
        {(all) => (
          <List>
            {all.map((version) => {
              const { number: count, liveAt, liveBy, isLive, plannedFor } = version;
              const title = text.version(number(count));
              const who = `\u2068${liveBy ?? someone}\u2069`;
              return (
                <ListItem
                  key={count}
                  title={title}
                  detail={
                    <>
                      {!plannedFor && (
                        <span className="flex flex-wrap gap-x-4 text-body text-text">
                          {say(version).map((said, index) =>
                            onPeople &&
                            (index ? version.runsNow > version.spamNow : version.runs > 0) ? (
                              <button
                                key={said}
                                type="button"
                                className="text-link underline underline-offset-3"
                                onClick={() => onPeople(version, index > 0)}
                              >
                                {said}
                              </button>
                            ) : (
                              <span key={said}>{said}</span>
                            ),
                          )}
                        </span>
                      )}
                      {plannedFor
                        ? text.plannedBy(date(plannedFor, planned), who)
                        : text.liveBy(date(liveAt, moment), who)}
                    </>
                  }
                  after={
                    <span className="flex items-center gap-3">
                      {isLive && <CampaignStatus status={isPaused ? 'paused' : 'live'} />}
                      {plannedFor && <CampaignStatus status="planned" />}
                      <IconButton
                        icon={EyeIcon}
                        label={text.openVersion(title)}
                        onClick={() => onOpen(version)}
                      />
                    </span>
                  }
                />
              );
            })}
          </List>
        )}
      </Content>
    </Dialog>
  );
}

/** Says how many went through it, such as "12 runs by 10 people, 3 in progress". */
function useSayCounts() {
  const text = useWords(campaignWords);
  const { number } = useLanguage();
  return ({ runs, people, runsNow, spamNow }: RunCounts) => [
    [text.runs(runs, number(runs)), text.byPeople(people, number(people))].join(' '),
    text.inProgress(number(runsNow - spamNow)),
  ];
}

/** Below the canvas of a version: how many are in it. */
export function LiveNumbers({
  counts,
  onFailed,
  children,
}: {
  counts: Omit<RunCounts, 'peopleNow'>;
  onFailed?: () => void;
  children?: ReactNode;
}) {
  const text = useWords(campaignWords);
  const { number } = useLanguage();
  const { runs, people, runsNow, failed, spam, spamNow } = counts;
  const items = [
    { count: runs, said: text.runsBy(runs, text.byPeople(people, number(people))) },
    { count: runsNow - spamNow, said: text.now },
    ...(spam ? [{ count: spam, said: text.spamRuns }] : []),
    ...(failed ? [{ count: failed, said: text.failedNow(failed) }] : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-10 gap-y-3">
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        {items.map(({ count, said }) => (
          <div key={said} className="flex flex-col-reverse">
            <dt className="text-small text-text-muted">{said}</dt>
            <dd className="font-display text-heading font-bold tabular-nums">{number(count)}</dd>
          </div>
        ))}
      </dl>
      {failed > 0 && onFailed && (
        <Button size="small" kind="second" onClick={onFailed}>
          {text.seeFailed}
        </Button>
      )}
      {children}
    </div>
  );
}
