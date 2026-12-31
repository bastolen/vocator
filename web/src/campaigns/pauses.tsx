import { CalendarBlankIcon, PauseIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Dialog,
  Notice,
  Radios,
  Stack,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { moment, usePlanMoment, type State } from './live.tsx';
import { campaignWords } from './words.ts';

interface Props {
  id: string;
  state: State;
  onDone: () => void;
}

/** Says since when a campaign is paused and why, and what goes live by itself. */
export function CampaignNotices({
  id,
  state: { pause, plan, endsAt },
  onDone,
  shown,
  onFailed,
}: Props & {
  /** The number of the version on the screen. */ shown?: number;
  onFailed: () => void;
}) {
  const text = useWords(campaignWords);
  const { number, date } = useLanguage();
  const mayRun = useUser().may('campaigns.run');
  const { busy, run, problem } = useTask();
  const phone = usePhone();
  const planned = usePlanMoment();
  if (!pause && !plan && !endsAt) {
    return null;
  }
  async function cancel() {
    if (!(await run(() => api(`/campaigns/${id}/plan`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: text.planCanceled });
    onDone();
  }
  const since = pause && date(pause.at, moment);
  const reason = pause?.reason;
  const step = reason && 'failed' in reason ? reason : undefined;
  const failed = step && (
    <Button size="small" kind="second" onClick={onFailed}>
      {text.seeFailed}
    </Button>
  );
  const cancelPlan = plan && mayRun && (
    <Button size="small" kind="second" busy={busy} onClick={cancel}>
      {text.cancelPlan}
    </Button>
  );
  /** A phone has no room for buttons next to the text. */
  const below = (buttons: ReactNode) =>
    phone &&
    buttons && (
      <span data-surface="white" className="mt-3 block bg-transparent">
        {buttons}
      </span>
    );
  return (
    <div className="mb-4 flex flex-col gap-3">
      {pause && (
        <Notice
          tone={step ? 'bad' : 'wait'}
          icon={step ? undefined : PauseIcon}
          title={
            // Without a name, nobody was there: test mode went off in .env.
            step || (reason && !pause.by)
              ? text.pausedItself(sure(since))
              : text.pausedBy(sure(since), `\u2068${pause.by ?? text.someone}\u2069`)
          }
          action={!phone && failed}
        >
          {step && `${text.pausedWhy(number(step.failed))} `}
          {reason && !step && `${text.pausedByTest} `}
          {text.pausedText}
          {below(failed)}
        </Notice>
      )}
      {plan && (
        <Notice
          icon={CalendarBlankIcon}
          title={text.planned(number(plan.version), date(plan.at, planned))}
          action={!phone && cancelPlan}
        >
          {plan.version !== shown && (
            <TextLink to={`?version=${plan.version}`}>
              {text.openVersion(text.version(number(plan.version)))}
            </TextLink>
          )}
          {problem && <span role="alert">{problem}</span>}
          {below(cancelPlan)}
        </Notice>
      )}
      {endsAt && <p className="text-small">{text.endsOn(date(endsAt, planned))}</p>}
    </div>
  );
}

type Waits = 'now' | 'longer';
type Kept = 'start' | 'leave';

/** Asks what happens with everything that waited for the end of the pause. */
export function ContinueCampaign({
  id,
  state: { pause, counts },
  onClose,
  onDone,
}: Props & { onClose: () => void }) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { busy, run, problem } = useTask();
  const [waits, setWaits] = useState<Waits>('now');
  const [kept, setKept] = useState<Kept>('start');
  const { waited, kept: entries } = pause ?? { waited: 0, kept: 0 };
  async function save() {
    const json = { waitLonger: waits === 'longer', startKept: kept === 'start' };
    if (!(await run(() => api(`/campaigns/${id}/continue`, { json })))) {
      return;
    }
    toast({ title: text.isContinued });
    onDone();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.continueTitle}
      intro={text.continueText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.continue}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        {counts.runsNow > 0 && (
          <Radios
            label={text.waited(waited, number(waited))}
            options={[
              { value: 'now', label: text.waitsNow, detail: text.waitsNowText },
              { value: 'longer', label: text.waitsLonger, detail: text.waitsLongerText },
            ]}
            value={waits}
            onChange={setWaits}
          />
        )}
        {entries > 0 && (
          <Radios
            label={text.kept(entries, number(entries))}
            options={[
              { value: 'start', label: text.keptStart, detail: text.keptStartText },
              { value: 'leave', label: text.keptLeave, detail: text.keptLeaveText },
            ]}
            value={kept}
            onChange={setKept}
          />
        )}
      </Stack>
    </Dialog>
  );
}
