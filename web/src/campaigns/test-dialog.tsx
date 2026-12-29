import { FastForwardIcon, PlayIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Dialog,
  Glyph,
  Notice,
  Radios,
  Switch,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { CampaignContent, SplitSettings } from '../../../server/src/campaign-content.ts';
import { allSteps } from '../../../server/src/campaign-paths.ts';
import type { TestAnswer, TestDone } from '../../../server/src/campaign-tests.ts';
import { ContactChoice } from '../contacts/contact-choice.tsx';
import { ShownEmail } from '../contacts/send-email.tsx';
import { sentWords } from '../contacts/sent-words.ts';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { actionWords } from './action-words.ts';
import { useCampaign } from './context.ts';
import { eventWords } from './event-words.ts';
import { useSayWho } from './path-fields.tsx';
import { describe, pathTitles, useStepKinds } from './steps.tsx';
import { systemWords } from './system-words.ts';
import { isAboutOther } from './wait-steps.ts';
import { campaignWords } from './words.ts';

/** As the browser gets it. */
type Answer = Omit<TestAnswer, 'start' | 'next'> & {
  start: { entry?: string; event?: string; isEmpty?: true };
  next?: { step: string; at: string; isHidden?: true };
};
interface Row {
  at: string;
  done: TestDone;
}
interface Walk {
  began: string;
  rows: Row[];
  answer: Answer;
}

/** Goes through the draft with one contact. Someone presses a button instead of waiting. */
export function TestDialog({
  id,
  revision,
  content,
  onClose,
}: {
  id: string;
  revision: string;
  content: CampaignContent;
  onClose: () => void;
}) {
  const text = useWords(campaignWords);
  const event = useWords(eventWords);
  const { inTest } = useWords(actionWords);
  const own = useWords(words);
  const { date } = useLanguage();
  const { may, email: myAddress } = useUser();
  const [contact, setContact] = useState<{ id: string; name: string }>();
  const [walk, setWalk] = useState<Walk>();
  const [toMe, setToMe] = useState(false);
  const [path, setPath] = useState('');
  const { busy, run, problem, clear } = useTask();
  const { tools, answers, timeZone } = useCampaign();
  const kinds = useStepKinds();
  const { say } = useSayWho(answers);
  const steps = allSteps(content.steps);
  const now = useRef<HTMLDivElement>(null);

  const ask = (began: string, more: object = {}) =>
    api<Answer>(`/campaigns/${id}/test`, {
      json: { contact: sure(contact).id, began, revision, time: began, ...more },
    });
  const begin = () =>
    run(async () => {
      const began = new Date().toISOString();
      setWalk({ began, rows: [], answer: await ask(began) });
    });
  const goOn = ({ began, rows, answer }: Walk) =>
    run(async () => {
      const { step, at } = sure(answer.next);
      const more = { at: step, time: at, toMe, ...(answer.choose && { path }) };
      const result = await ask(began, more);
      setPath('');
      setWalk({
        began,
        rows: result.done ? [...rows, { at, done: result.done }] : rows,
        // The step waits for a choice, so it is still the next one.
        answer: result.choose ? { ...result, next: answer.next } : result,
      });
    });
  // The newest step is at the bottom, and a dialog can be longer than the screen.
  useEffect(() => {
    const dialog = now.current?.closest('dialog');
    if (walk) {
      dialog?.scrollTo({ top: dialog.scrollHeight });
    }
  }, [walk]);

  const find = (id: string) => steps.find((step) => step.id === id);
  const look = (id: string) => {
    const step = find(id);
    if (!step) {
      return;
    }
    const { icon, kind, title } = describe(step, kinds, tools, text.email);
    // Only "2 days" does not say what happens.
    const isWait = step.type === 'wait';
    if (isAboutOther(step.type) && kind !== title) {
      return { icon, isWait, title: `${kind}: \u2068${title}\u2069` };
    }
    return { icon, isWait, title: isWait && !step.name?.trim() ? text.testWait(title) : title };
  };
  const titlesOf = (id: string) => {
    const step = find(id);
    if (!step) {
      return [];
    }
    const titles = pathTitles(step, kinds, tools, text.pathAt);
    return (step.paths ?? []).map((path, index) => ({
      value: path.id,
      label: sure(titles[index]),
    }));
  };
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short', timeZone });

  /** What happened at a step. */
  function linesOf({ step: id, path, isSkipped, isChange }: TestDone) {
    const step = find(id);
    const title = titlesOf(id).find(({ value }) => value === path)?.label;
    const { paths } = (step?.settings ?? {}) as unknown as SplitSettings;
    const rules = step?.type === 'split' && paths.find((one) => one.id === path)?.rules;
    return [
      title &&
        (rules && say
          ? text.tookPathWhy(`\u2068${title}\u2069`, say(rules))
          : text.tookPath(`\u2068${title}\u2069`)),
      isSkipped && text.testPlugin,
      isChange && inTest,
    ].filter((line) => typeof line === 'string');
  }

  const { answer, rows = [], began } = walk ?? {};
  const next = answer?.next;
  const shown = next && look(next.step);
  const last = rows.at(-1)?.at ?? began;
  const isLater = next && !next.isHidden && last && new Date(next.at) > new Date(last);
  const isOver = answer && !next;
  const start = content.start.type;

  return (
    <Dialog
      large
      open
      width="wide"
      onClose={onClose}
      onSubmit={() => (isOver ? onClose() : walk ? goOn(walk) : begin())}
      title={walk && contact ? text.testWith(contact.name) : text.test}
      intro={text.testText}
      actions={
        <>
          {walk ? (
            <Button
              type="button"
              kind="second"
              onClick={() => {
                clear();
                setPath('');
                setWalk(undefined);
              }}
            >
              {text.testAgain}
            </Button>
          ) : null}
          {!isOver && (
            <Button type="button" kind="second" onClick={onClose}>
              {walk ? own.close : own.cancel}
            </Button>
          )}
          {/* It stays the same button, so the keyboard stays at it. */}
          <Button
            busy={busy}
            icon={isOver ? undefined : isLater ? FastForwardIcon : PlayIcon}
            disabled={walk ? Boolean(answer?.choose && !path) : !contact}
          >
            {isOver
              ? own.done
              : !walk
                ? text.testStart
                : isLater
                  ? text.testSkipWait
                  : text.testStep}
          </Button>
        </>
      }
    >
      {!walk && (
        <ContactChoice
          label={text.testContact}
          placeholder={text.testFind}
          value={contact}
          onChange={setContact}
        />
      )}
      {!isOver && may('emails.edit') && steps.some(({ type }) => type === 'email') && (
        <Switch
          label={text.testToMe}
          hint={text.testToMeText(`\u2068${myAddress}\u2069`)}
          on={toMe}
          onChange={setToMe}
        />
      )}
      {answer && (
        <>
          {start === 'form' && (
            <p className="text-text-muted">
              {answer.start.entry ? text.testEntry(moment(answer.start.entry)) : text.testNoEntry}
            </p>
          )}
          {start === 'event' && (
            <p className="text-text-muted">
              {answer.start.event ? event.test(moment(answer.start.event)) : event.testEmpty}
            </p>
          )}
          {start === 'plugin' && <p className="text-text-muted">{text.testNoStart}</p>}
          {answer.exitHidden && <Notice>{text.testExitHidden}</Notice>}
          {rows.length > 0 && (
            <ol aria-label={text.testDone} className="flex flex-col gap-4">
              {rows.map(({ at, done }) => {
                const step = look(done.step);
                return (
                  <li key={done.step} className="flex items-start gap-3">
                    {step && (
                      <Glyph icon={step.icon} size={18} className="mt-0.5 shrink-0 text-link" />
                    )}
                    <div className="flex min-w-0 grow flex-col items-start gap-1 wrap-anywhere">
                      <p className="flex w-full flex-wrap justify-between gap-x-4">
                        <b className="font-semibold">
                          <bdi>{step?.title ?? text.goneStep}</bdi>
                        </b>
                        <span className="text-small text-text-muted">{moment(at)}</span>
                      </p>
                      {linesOf(done).map((line) => (
                        <p key={line} className="text-text-muted">
                          {line}
                        </p>
                      ))}
                      <PluginText done={done} />
                      {done.request && <TestedRequest request={done.request} />}
                      {done.email && contact && (
                        <TestedEmail
                          email={done.email}
                          name={contact.name}
                          address={`/campaigns/${id}/test/email?${new URLSearchParams({
                            ...{ contact: contact.id, began: sure(began), step: done.step },
                          })}`}
                        />
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <div
            ref={now}
            role="status"
            className="flex flex-col gap-1 rounded-card bg-surface-strong p-4"
          >
            {next ? (
              <>
                <p className="flex items-center gap-2 font-semibold wrap-anywhere">
                  {shown && <Glyph icon={shown.icon} size={18} className="shrink-0 text-link" />}
                  <span>{text.testNext(`\u2068${shown?.title ?? text.goneStep}\u2069`)}</span>
                </p>
                <p className="text-text-muted">
                  {next.isHidden
                    ? text.testTimeHidden
                    : isLater
                      ? (shown?.isWait ? text.testWaitsUntil : text.testWaits)(moment(next.at))
                      : text.testNow}
                </p>
              </>
            ) : (
              <>
                <p className="font-semibold">
                  {answer.isAtEnd ? text.staysAtEnd : text.testEnds[answer.ended ?? 'end']}
                </p>
                {answer.exit && say && (
                  <p className="wrap-anywhere text-text-muted">{text.exitWhy(say(answer.exit))}</p>
                )}
              </>
            )}
          </div>
          {answer.choose && (
            <Radios
              label={text.testChoose[answer.choose.why]}
              options={titlesOf(answer.choose.step)}
              value={path}
              onChange={setPath}
            />
          )}
        </>
      )}
      {problem && <Notice tone="bad">{problem}</Notice>}
    </Dialog>
  );
}

/** What another system would get. The headers can have a key in them, so they are not here. */
function TestedRequest({ request }: { request: NonNullable<TestDone['request']> }) {
  const text = useWords(systemWords);
  const { method, address, content } = request;
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-text-muted">{text.wouldSend(method)}</p>
      <p dir="ltr" className="font-mono text-small wrap-anywhere">
        {address}
      </p>
      {content !== undefined && <Code>{content}</Code>}
    </div>
  );
}

function PluginText({ done: { text, texts } }: { done: TestDone }) {
  const { language } = useLanguage();
  return text ? <p className="text-text-muted">{texts?.[language] ?? text}</p> : null;
}

/** What an email in a test would do, and what it looks like for this person. */
function TestedEmail({
  email: { subject, hides, sentTo, problem },
  name,
  address,
}: {
  email: NonNullable<TestDone['email']>;
  name: string;
  address: string;
}) {
  const text = useWords(campaignWords);
  const sent = useWords(sentWords);
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <p className="text-text-muted">
        {problem
          ? text.testNotSent(sent.problems[problem as keyof typeof sent.problems] ?? problem)
          : sentTo
            ? text.testSentTo(`\u2068${sentTo}\u2069`)
            : text.testNotReally}
      </p>
      {subject !== undefined && (
        <Button
          kind="quiet"
          size="small"
          type="button"
          className="-ms-[11px]"
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? text.testHideEmail : text.testShowEmail}
        </Button>
      )}
      {isOpen && (
        <div className="mt-2 w-full">
          <ShownEmail subject={sure(subject)} title={sent.previewFor(name)} address={address} />
          {hides && <p className="mt-2 text-small text-text-muted">{sent.hides}</p>}
        </div>
      )}
    </>
  );
}
