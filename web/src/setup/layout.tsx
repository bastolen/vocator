import { CaretDownIcon, CheckIcon, MinusIcon } from '@phosphor-icons/react';
import { createContext, use, useId, useState, type ReactNode } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  cx,
  Dot,
  DotContext,
  Glyph,
  IconTile,
  ModeButton,
  Notice,
  useLanguage,
  useWords,
  type DotProps,
} from '@vocator/ui-kit';

import type { OwnStep, SetupStep } from '../../../server/src/setup.ts';
import type { ScreenProps } from '../login/layout.tsx';
import { LargeMark } from '../mark.tsx';
import { sure } from '../sure.ts';
import { useFieldAboveKeyboard } from '../use-field-above-keyboard.ts';
import { useScreenTitle } from '../use-screen-title.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';

interface Progress {
  steps: SetupStep[];
  current: SetupStep['key'];
  /** Goes back to a step. Without it, the list only shows them. */
  onChoose?: (step: SetupStep['key']) => void;
  /** After someone skipped the step of now. */
  onSkipped?: () => void;
  /** Whoever opens the finished setup again can choose any step. */
  reopened?: boolean;
}

/** The first two are about signing in, and are over once they are done. */
export const canOpen = ({ key, done, skipped }: SetupStep, reopened = false) =>
  (done || skipped || reopened) && key !== 'account' && key !== 'two-step';

/** What a step is called. A plugin brings the title of its own. */
export function useStepName() {
  const text = useWords(words);
  const { language } = useLanguage();
  return ({ key, title, titles }: SetupStep) =>
    title ? (titles?.[language] ?? title) : text.setupStep[key as OwnStep];
}

const ProgressContext = createContext<Progress>({ steps: [], current: 'account' });

export function SetupProgress({ children, ...progress }: Progress & { children: ReactNode }) {
  return <ProgressContext value={progress}>{children}</ProgressContext>;
}

/** What every step looks like, with the list of steps next to it. On a phone that list folds. */
export function SetupLayout({
  title,
  intro,
  icon,
  tone = 'wine',
  dot: pose,
  children,
}: ScreenProps & {
  /** Shows Dot like this, unless that is off. Only for the first and the last step. */
  dot?: DotProps['pose'];
}) {
  const showsDot = use(DotContext) && pose;
  const heading = useScreenTitle(title);
  useFieldAboveKeyboard();
  return (
    <div className="flex min-h-screen max-lg:flex-col max-sm:min-h-svh">
      <header
        data-surface="wine"
        className="relative overflow-hidden px-5 pt-4 pb-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[400px] lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:px-9 lg:pt-10"
      >
        <LargeMark
          plain
          className="pointer-events-none fixed -start-[57px] -bottom-[85px] w-[547px] max-lg:hidden ltr:[clip-path:inset(0_147px_0_0)] rtl:[clip-path:inset(0_0_0_147px)]"
        />
        <img
          src="/assets/logo.svg"
          alt="Vocator"
          className="relative w-[110px] shrink-0 self-start max-sm:max-w-[calc(100%-56px)] lg:w-[150px]"
        />
        <div className="absolute end-5 top-1.5 sm:hidden">
          <ModeButton />
        </div>
        <Steps />
        {showsDot && (
          // Gets smaller in a low window, so the steps always fit first.
          <div className="relative mt-6 flex min-h-0 grow items-end justify-center max-lg:hidden [@media(height<600px)]:hidden">
            <Dot pose={pose} className="max-h-full w-[230px]" />
          </div>
        )}
      </header>
      <main className="flex min-w-0 grow flex-col px-5 py-8 sm:max-lg:mx-auto sm:max-lg:w-[600px] lg:px-20 lg:pt-[72px] lg:pb-24">
        <div className="w-full max-w-[560px]">
          {showsDot && <Dot pose={pose} className="mb-4 w-[112px] lg:hidden" />}
          {icon && (
            <div className="mb-[26px]">
              <IconTile icon={icon} tone={tone} size={64} />
            </div>
          )}
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-display text-[32px] leading-10 font-bold tracking-[-0.012em] outline-none lg:text-[42px] lg:leading-[50px] rtl:tracking-normal"
          >
            {title}
          </h1>
          {intro && <p className="mt-1 text-lead text-text-muted">{intro}</p>}
          {children}
        </div>
        <div className="contents max-sm:hidden">
          <ModeButton />
        </div>
      </main>
    </div>
  );
}

function Steps() {
  const text = useWords(words);
  const { steps, current, onChoose, reopened } = use(ProgressContext);
  const stepName = useStepName();
  const [open, setOpen] = useState(false);
  const list = useId();
  const at = steps.findIndex(({ key }) => key === current);
  return (
    <nav aria-label={text.setupSteps} className="relative mt-3 shrink-0 lg:mt-11">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-control text-start font-semibold lg:hidden"
      >
        {text.setupStepOf(at + 1, steps.length, stepName(sure(steps[at])))}
        <Glyph icon={CaretDownIcon} size={18} className={cx(open && 'rotate-180')} />
      </button>
      <div aria-hidden className="mt-1 flex gap-1 lg:hidden">
        {steps.map(({ key }, index) => (
          <span
            key={key}
            className={cx('h-[3px] grow rounded-full', index <= at ? 'bg-petal' : 'bg-wine-raised')}
          />
        ))}
      </div>
      <ol id={list} className={cx('flex flex-col gap-1 max-lg:mt-3', !open && 'max-lg:hidden')}>
        {steps.map((step, index) => {
          const { key, done, optional, skipped } = step;
          const isCurrent = key === current;
          const isDone = done && !isCurrent;
          const isSkipped = skipped && !isCurrent;
          const look =
            'flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-2 text-start';
          const inside = (
            <>
              <span
                aria-hidden
                className={cx(
                  'grid size-6 shrink-0 place-items-center rounded-[6px] text-small font-semibold',
                  isCurrent && 'bg-plaster text-ink',
                  isDone && 'bg-wine-raised text-plaster',
                  !isCurrent && !isDone && 'border border-edge',
                )}
              >
                {isDone ? (
                  <Glyph icon={CheckIcon} size={14} />
                ) : isSkipped ? (
                  <Glyph icon={MinusIcon} size={14} />
                ) : (
                  index + 1
                )}
              </span>
              <span className="min-w-0 grow">{stepName(step)}</span>
              {isDone ? (
                <span className="sr-only">{text.setupStepDone}</span>
              ) : (
                optional &&
                !isCurrent && (
                  <span className="shrink-0 text-small">
                    {isSkipped ? text.setupStepSkipped : text.setupStepOptional}
                  </span>
                )
              )}
            </>
          );
          return (
            <li
              key={key}
              aria-current={isCurrent ? 'step' : undefined}
              className={cx(
                'rounded-control',
                isCurrent ? 'bg-surface-strong font-semibold' : 'text-text-muted',
              )}
            >
              {onChoose && !isCurrent && canOpen(step, reopened) ? (
                <button
                  type="button"
                  className={cx(look, 'hover:bg-surface-strong hover:text-text')}
                  onClick={() => {
                    setOpen(false);
                    onChoose(key);
                  }}
                >
                  {inside}
                </button>
              ) : (
                <div className={look}>{inside}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The buttons under a step. */
export function SetupButtons({ children }: { children: ReactNode }) {
  return (
    <div className="mt-3 flex gap-3 border-t border-line pt-6 max-sm:flex-col sm:flex-wrap">
      {children}
    </div>
  );
}

/** Goes on without this step. It stays in the list, so someone can still go back to it. */
export function SkipButton() {
  const text = useWords(words);
  const { current, onSkipped } = use(ProgressContext);
  const { busy, run, problem } = useTask();
  const skip = async () => {
    await api('/setup/skip', { json: { step: current } });
    onSkipped?.();
  };
  return (
    <>
      <Button type="button" size="large" kind="second" busy={busy} onClick={() => run(skip)}>
        {text.skipStep}
      </Button>
      {problem && <Notice tone="bad" title={problem} />}
    </>
  );
}

export const setupForm = 'mt-7 flex flex-col gap-6';
