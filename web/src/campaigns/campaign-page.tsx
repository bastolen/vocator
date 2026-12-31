import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  FlowArrowIcon,
  ListIcon,
  MagnifyingGlassIcon,
  PauseIcon,
  PlayIcon,
  RocketLaunchIcon,
  StopIcon,
} from '@phosphor-icons/react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  cx,
  FormErrors,
  IconButton,
  Notice,
  Page,
  Segmented,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  stepsOf,
  type CampaignContent,
  type CampaignProblem,
  type SplitSettings,
} from '../../../server/src/campaign-content.ts';
import { deletesContact, allSteps } from '../../../server/src/campaign-paths.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import { useDraft, type Doc, type Home } from '../emails/draft.ts';
import { NotSaved, useLeave } from '../emails/not-saved.tsx';
import { lastAddress } from '../list-address.ts';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { isChosen } from './action-steps.ts';
import { CampaignMenu } from './campaign-menu.tsx';
import { ownTools, CampaignContext } from './context.ts';
import { CampaignEditor, type EditorHandle, type View } from './editor.tsx';
import { FailedRuns } from './failed-runs.tsx';
import {
  CampaignStatus,
  GoLive,
  LiveNumbers,
  moment,
  StopCampaign,
  useVersions,
  VersionsDialog,
  type State,
} from './live.tsx';
import { CampaignNotices, ContinueCampaign } from './pauses.tsx';
import { resultWords } from './results-words.ts';
import {
  FindPerson,
  LeftDialog,
  PeopleDialog,
  PeriodChoice,
  StepResults,
  usePeriod,
  useResults,
} from './results.tsx';
import { startFields, startSubjects } from './start-choice.tsx';
import { describe, useStepKinds } from './steps.tsx';
import { TestDialog } from './test-dialog.tsx';
import { useChoices } from './use-choices.ts';
import { useEventChoices } from './use-event.ts';
import { useSay } from './use-say.ts';
import { isWaitChosen } from './wait-steps.ts';
import { campaignWords } from './words.ts';

type Campaign = Doc<CampaignContent, CampaignProblem> & {
  state: State;
  /** The revision of the draft that is live. */
  liveRevision: string | null;
};

const home: Home<CampaignContent, CampaignProblem> = {
  path: '/campaigns',
  load: (id) => api<Campaign>(`/campaigns/${id}`),
  toSave: (_name, content) => ({ content }),
};

export function CampaignPage() {
  const own = useWords(words);
  const { id } = useParams();
  const campaign = useApi<Campaign>(`/campaigns/${id}`);
  const choices = useChoices();
  const missing = campaign.data ? choices : campaign;
  if (!campaign.data || !choices.data) {
    return (
      <Page title={own.campaigns} back={lastAddress('/campaigns')}>
        <Content {...(missing as typeof campaign)} kind="form">
          {() => null}
        </Content>
      </Page>
    );
  }
  return (
    <OpenCampaign
      key={id}
      campaign={campaign.data}
      choices={choices.data}
      reload={campaign.reload}
    />
  );
}

/**
 * One campaign, with its editor, versions and results, and the dialogs to test, start and stop it.
 */
function OpenCampaign({
  campaign,
  choices: all,
  reload,
}: {
  campaign: Campaign;
  choices: CampaignChoices;
  reload: () => void;
}) {
  const text = useWords(campaignWords);
  const resultText = useWords(resultWords);
  const { number, date } = useLanguage();
  const { may } = useUser();
  const mayEdit = may('campaigns.edit');
  const navigate = useNavigate();
  const phone = usePhone();
  const kinds = useStepKinds();
  const say = useSay();
  const { draft, state } = useDraft(campaign, home);
  const { content, problems, status } = state;
  const [search, setSearch] = useSearchParams();
  const look = (change: Record<string, string>) =>
    setSearch(
      (now) => {
        const { step, ...rest } = Object.fromEntries(now);
        // The step is one of the version that is in the address with it.
        return { ...rest, ...(step && !change.version && { step }), ...change };
      },
      { replace: true },
    );
  const live = campaign.state;
  const versions = useVersions(campaign.id);
  const wantedVersion =
    search.get('version') ??
    (live.status === 'live' || live.status === 'paused' ? live.version : 'draft');
  /** The version that someone looks at. Without it, it is the draft. */
  const version = Number(wantedVersion) || undefined;
  const counted = versions.data?.find(({ number }) => number === version);
  const [asked, setAsked] = useState<
    'live' | 'stop' | 'versions' | 'continue' | 'failed' | 'test' | 'find'
  >();
  const pausing = useTask();
  const wantedView = search.get('view');
  // On a phone there is little room for a canvas, so it starts with the list.
  const view: View =
    wantedView === 'list' || wantedView === 'canvas' ? wantedView : phone ? 'list' : 'canvas';
  /** What was missing when someone asked. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: CampaignProblem[]; round: number }>();
  const [can, setCan] = useState({ undo: false, redo: false });
  const editor = useRef<EditorHandle>(null);
  useLeave(draft);

  const { id, name } = campaign;
  const { choices, refresh } = useEventChoices(id, content.start, all);
  const { emails } = choices;
  const open = useOpen(id, content, choices, refresh);

  // A new step is never finished, so what is missing in it only shows after someone asks. But nobody
  // expects that what they chose does not work any more.
  const shown = problems.filter(({ at, problem }) => {
    if (wanted?.problems.some((other) => other.at === at)) {
      return true;
    }
    if (['form-gone', 'plugin', 'broken', 'after-leave'].includes(problem)) {
      return true;
    }
    const { type, settings } = stepsOf(content).find((step) => step.id === at) ?? {};
    const isEmailGone = settings?.email && !emails.some(({ id }) => id === settings.email);
    // Everything was chosen, so something in it is gone or does not add up.
    const isSplitWrong =
      type === 'random' ||
      (type === 'split' &&
        (settings as unknown as SplitSettings).paths.every(({ rules }) => rules.rules.length));
    return (
      problem === 'own' &&
      Boolean(
        isEmailGone ||
        settings?.field ||
        isSplitWrong ||
        (type &&
          (isChosen({ type, settings: sure(settings) }) ||
            isWaitChosen({ type, settings: sure(settings) }))),
      )
    );
  });

  /** Says whether nothing is missing, and otherwise shows what. */
  async function isComplete() {
    if (mayEdit && !(await draft.flush())) {
      return false;
    }
    const { problems } = draft.get();
    setWanted((before) =>
      problems.length ? { problems, round: (before?.round ?? 0) + 1 } : undefined,
    );
    return !problems.length;
  }
  async function goLive() {
    if (!(await isComplete())) {
      return;
    }
    if (live.status === 'live' && !live.plan && draft.get().revision === campaign.liveRevision) {
      return void toast({ kind: 'info', title: text.sameAsLive });
    }
    setAsked('live');
  }
  // A test is about the draft, with someone from the contacts.
  const mayTest = !version && mayEdit && may('contacts.view');
  const test = async () => {
    if (await isComplete()) {
      setAsked('test');
    }
  };
  function loadAgain() {
    setAsked(undefined);
    reload();
    versions.reload();
  }
  const pause = () =>
    pausing.run(async () => {
      await api(`/campaigns/${id}/pause`, { method: 'POST' });
      toast({ title: text.isPaused });
      loadAgain();
    });
  function sayAt(problem: CampaignProblem) {
    const all = stepsOf(content);
    const place = all.findIndex((step) => step.id === problem.at);
    const step = all[place];
    if (problem.at === 'spam') {
      return text.atSpam(say(problem));
    }
    if (!step) {
      return problem.at === 'start' ? text.atStart(say(problem)) : say(problem);
    }
    const { title } = describe(step, kinds, open.tools, text.email);
    return text.atStep(number(place + 1), `\u2068${title}\u2069`, say(problem));
  }

  const latest = live.version ? number(live.version) : '';
  const isRunning = version !== undefined && version === live.version && live.status === 'live';

  return (
    <CampaignContext value={open}>
      {/* The dots of the canvas go on behind the title. */}
      <div
        className={cx(
          'contents',
          view === 'canvas' &&
            '[&>[data-page]]:bg-[radial-gradient(color-mix(in_srgb,var(--color-edge)_60%,transparent)_1px,transparent_1.2px)] [&>[data-page]]:bg-size-[22px_22px]',
        )}
      >
        <Page
          compact
          surface={isRunning ? 'wine' : 'white'}
          title={name}
          back={lastAddress('/campaigns')}
          intro={
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-small">
              {live.version ? (
                <>
                  <Segmented
                    label={text.whichVersion}
                    options={[
                      ...(version && version !== live.version
                        ? [{ value: String(version), label: text.version(number(version)) }]
                        : []),
                      {
                        value: String(live.version),
                        label: text.versionIs(latest, text.statuses[live.status]),
                      },
                      { value: 'draft', label: text.draftTab },
                    ]}
                    value={String(version ?? 'draft')}
                    onChange={(version) => look({ version })}
                  />
                  {counted &&
                    (counted.plannedFor
                      ? text.versionPlanned
                      : text.liveSince(date(counted.liveAt, moment)))}
                </>
              ) : (
                <CampaignStatus status="draft" />
              )}
              {!version && mayEdit && status === 'saved' && text.saved}
              {!version && mayEdit && status === 'saving' && text.saving}
            </span>
          }
          actions={
            <>
              <Segmented
                label={text.view}
                options={[
                  { value: 'canvas', label: text.canvas, icon: phone ? undefined : FlowArrowIcon },
                  { value: 'list', label: text.list, icon: phone ? undefined : ListIcon },
                ]}
                value={view}
                onChange={(view) => look({ view })}
              />
              {/* On a phone, everything has to fit next to each other. */}
              <span className="flex max-sm:-mx-1.5">
                {mayEdit && !version && (
                  <>
                    <IconButton
                      mirror
                      icon={ArrowCounterClockwiseIcon}
                      label={text.undo}
                      disabled={!can.undo}
                      onClick={() => editor.current?.undo()}
                    />
                    <IconButton
                      mirror
                      icon={ArrowClockwiseIcon}
                      label={text.redo}
                      disabled={!can.redo}
                      onClick={() => editor.current?.redo()}
                    />
                  </>
                )}
                <CampaignMenu
                  campaign={{ ...campaign, status: live.status }}
                  startNow={content.start}
                  onVersions={live.version ? () => setAsked('versions') : undefined}
                  // Next to the other buttons there is no room for it on a phone.
                  onTest={phone && mayTest ? test : undefined}
                  beforeCopy={() => draft.flush()}
                  onRenamed={reload}
                  onDeleted={() => {
                    draft.forget();
                    void navigate(lastAddress('/campaigns'));
                  }}
                />
              </span>
              {mayTest && !phone && (
                <Button kind="second" onClick={test}>
                  {text.testShort}
                </Button>
              )}
              {version && may('contacts.view') && (
                <Button kind="second" icon={MagnifyingGlassIcon} onClick={() => setAsked('find')}>
                  {resultText.find}
                </Button>
              )}
              {!version && (
                <Button
                  kind="second"
                  onClick={async () => (await isComplete()) && toast({ title: text.complete })}
                >
                  {text.check}
                </Button>
              )}
              {!version && may('campaigns.run') && (
                <Button icon={RocketLaunchIcon} onClick={goLive}>
                  {text.goLive}
                </Button>
              )}
              {version === live.version &&
                may('campaigns.run') &&
                (live.status === 'live' || live.status === 'paused' || live.counts.runsNow > 0) && (
                  <>
                    <Button kind="second" icon={StopIcon} onClick={() => setAsked('stop')}>
                      {live.status === 'stopped' ? text.endRuns : text.stop}
                    </Button>
                    {live.pause ? (
                      <Button icon={PlayIcon} onClick={() => setAsked('continue')}>
                        {text.continue}
                      </Button>
                    ) : (
                      <Button kind="second" icon={PauseIcon} busy={pausing.busy} onClick={pause}>
                        {text.pause}
                      </Button>
                    )}
                  </>
                )}
            </>
          }
        >
          <CampaignNotices
            {...{ id, state: live }}
            onDone={loadAgain}
            shown={version}
            onFailed={() => setAsked('failed')}
          />
          {pausing.problem && <Notice tone="bad">{pausing.problem}</Notice>}
          {version ? (
            <VersionView
              key={version}
              {...{ id, version, view, choices }}
              isPlanned={Boolean(counted?.plannedFor)}
              // Otherwise the notice above has this button.
              onFailed={
                live.pause?.reason && 'failed' in live.pause.reason
                  ? undefined
                  : () => setAsked('failed')
              }
            />
          ) : (
            <>
              <NotSaved draft={draft} reload={reload} own={text} />
              {wanted && problems.length > 0 && (
                <FormErrors
                  compact
                  key={wanted.round}
                  // What is solved in the meantime goes away.
                  errors={problems
                    .filter(({ at }) => wanted.problems.some((other) => other.at === at))
                    .map((problem) => ({ field: problem.at, text: sayAt(problem) }))}
                  onGo={(at) => editor.current?.go(at)}
                />
              )}
              <CampaignEditor
                {...{ content, mayEdit, view, choices }}
                problems={shown}
                handle={editor}
                onSteps={setCan}
                onChange={(content) => draft.change({ content })}
              />
            </>
          )}
        </Page>
      </div>
      {asked === 'live' && (
        <GoLive
          {...{ id, state: live, revision: state.revision }}
          startsWith={content.start.type}
          deletes={stepsOf(content).some(deletesContact)}
          onClose={() => setAsked(undefined)}
          onDone={(version) => {
            look({ version: String(version) });
            loadAgain();
          }}
        />
      )}
      {asked === 'test' && (
        <TestDialog
          {...{ id, content }}
          revision={state.revision}
          onClose={() => setAsked(undefined)}
        />
      )}
      {asked === 'stop' && (
        <StopCampaign
          {...{ id, state: live }}
          onClose={() => setAsked(undefined)}
          onDone={loadAgain}
        />
      )}
      {asked === 'continue' && (
        <ContinueCampaign
          {...{ id, state: live }}
          onClose={() => setAsked(undefined)}
          onDone={loadAgain}
        />
      )}
      {asked === 'failed' && (
        <FailedRuns
          id={id}
          onClose={() => setAsked(undefined)}
          onDone={() => {
            reload();
            versions.reload();
          }}
        />
      )}
      {asked === 'find' && <FindPerson id={id} onClose={() => setAsked(undefined)} />}
      {asked === 'versions' && (
        <VersionsDialog
          {...{ id, isPaused: live.status === 'paused' }}
          onClose={() => setAsked(undefined)}
          onOpen={({ number }) => {
            setAsked(undefined);
            look({ version: String(number) });
          }}
          onPeople={
            may('contacts.view')
              ? ({ number }, now) => {
                  setAsked(undefined);
                  // The list counts everyone, so the period does too.
                  look({ version: String(number), days: 'all', people: now ? 'now' : 'all' });
                }
              : undefined
          }
        />
      )}
    </CampaignContext>
  );
}

/** What the steps need to know about the campaign that is open. */
function useOpen(
  id: string,
  { start, steps }: CampaignContent,
  choices: CampaignChoices,
  refresh: () => Promise<void>,
) {
  const { language, locale } = useLanguage();
  const text = useWords(campaignWords);
  const { contact, timeZone } = choices;
  return useMemo(
    () => ({
      ...{ id, timeZone, choices, refresh, answers: startSubjects(start, choices) },
      tools: {
        ...{ language, locale, ...ownTools(choices, language, allSteps(steps)) },
        fields: [...startFields(start, choices, text, language), ...contact],
      },
    }),
    [id, timeZone, language, locale, contact, start, steps, choices, refresh, text],
  );
}

interface Old {
  id: string;
  version: number;
  view: View;
  choices: CampaignChoices;
  /** Nobody is in it yet. */
  isPlanned: boolean;
  onFailed?: () => void;
}

/** A version as it was put live. Nobody can change it any more. */
function VersionView(props: Old) {
  const answer = useApi<{ content: CampaignContent }>(
    `/campaigns/${props.id}/versions/${props.version}`,
  );
  return (
    <Content {...answer} kind="form">
      {({ content }) => <OldSteps {...props} content={content} />}
    </Content>
  );
}

/** The steps of an earlier or live version, with its results and the people at each step. */
function OldSteps({
  id,
  version,
  content,
  view,
  choices: all,
  isPlanned,
  onFailed,
}: Old & { content: CampaignContent }) {
  const text = useWords(resultWords);
  const { may } = useUser();
  const { choices, refresh } = useEventChoices(id, content.start, all);
  const open = useOpen(id, content, choices, refresh);
  const editor = useRef<EditorHandle>(null);
  const { days } = usePeriod();
  const { data } = useResults(id, version, days);
  const results = isPlanned ? undefined : data;
  const [isLeft, setLeft] = useState(false);
  // In the address, because the list of versions leads here.
  const [search, setSearch] = useSearchParams();
  const people = search.get('people');
  const setPeople = (people?: string) =>
    setSearch(
      (now) => {
        const { people: _before, ...rest } = Object.fromEntries(now);
        return { ...rest, ...(people && { people }) };
      },
      { replace: true },
    );
  const steps = stepsOf(content);
  const failed = Object.values(results?.steps ?? {}).reduce((sum, { failed }) => sum + failed, 0);
  return (
    <CampaignContext value={open}>
      <CampaignEditor
        {...{ content, view, choices, results }}
        mayEdit={false}
        // The page of a contact leads to the step that comes next.
        openAt={search.get('step') ?? undefined}
        problems={[]}
        handle={editor}
        onSteps={() => {}}
        onChange={() => {}}
        about={(step) => results && <StepResults {...{ id, version, step, results }} />}
        foot={
          results && (
            <div className="pointer-events-auto flex flex-col gap-4">
              <PeriodChoice />
              <LiveNumbers
                counts={{ ...results, runsNow: results.runsNow + results.spamNow, failed }}
                onFailed={onFailed}
              >
                {may('contacts.view') && results.runs > 0 && (
                  <Button size="small" kind="second" onClick={() => setPeople('all')}>
                    {text.people}
                  </Button>
                )}
                {results.runs > 0 && (
                  <Button size="small" kind="second" onClick={() => setLeft(true)}>
                    {text.left}
                  </Button>
                )}
              </LiveNumbers>
            </div>
          )
        }
      />
      {people && may('contacts.view') && (
        <PeopleDialog
          {...{ id, version, steps }}
          now={people === 'now'}
          onClose={() => setPeople()}
        />
      )}
      {isLeft && results && <LeftDialog {...{ results, steps }} onClose={() => setLeft(false)} />}
    </CampaignContext>
  );
}
