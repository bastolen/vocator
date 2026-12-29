import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react';
import { createContext, use, useId, useState, type ReactNode } from 'react';

import { cx, Glyph, IconTile, ModeButton, useWords } from '@vocator/ui-kit';

import type { SetupStep } from '../../../server/src/setup.ts';
import type { ScreenProps } from '../login/layout.tsx';
import { LargeMark } from '../mark.tsx';
import { useScreenTitle } from '../use-screen-title.ts';
import { words } from '../words.ts';

interface Progress {
  steps: SetupStep[];
  current: SetupStep['key'];
  /** Goes back to a step. Without it, the list only shows them. */
  onChoose?: (step: SetupStep['key']) => void;
}

/** The first two are about signing in, and are over once they are done. */
export const canReopen = ({ key, done }: SetupStep) =>
  done && key !== 'account' && key !== 'two-step';

const ProgressContext = createContext<Progress>({ steps: [], current: 'account' });

export function SetupProgress({ children, ...progress }: Progress & { children: ReactNode }) {
  return <ProgressContext value={progress}>{children}</ProgressContext>;
}

/** What every step looks like, with the list of steps next to it. On a phone that list folds. */
export function SetupLayout({ title, intro, icon, tone = 'wine', children }: ScreenProps) {
  const heading = useScreenTitle(title);
  return (
    <div className="flex min-h-screen max-lg:flex-col">
      <header
        data-surface="wine"
        className="relative overflow-hidden px-5 pt-4 pb-4 lg:sticky lg:top-0 lg:h-screen lg:w-[400px] lg:shrink-0 lg:overflow-y-auto lg:px-9 lg:pt-10"
      >
        <LargeMark
          plain
          className="pointer-events-none fixed -start-[57px] -bottom-[85px] w-[547px] max-lg:hidden ltr:[clip-path:inset(0_147px_0_0)] rtl:[clip-path:inset(0_0_0_147px)]"
        />
        <img src="/assets/logo.svg" alt="Vocator" className="relative w-[110px] lg:w-[150px]" />
        <Steps />
      </header>
      <main className="flex min-w-0 grow flex-col px-5 py-8 sm:max-lg:mx-auto sm:max-lg:w-[600px] lg:px-20 lg:pt-[72px] lg:pb-24">
        <div className="w-full max-w-[560px]">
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
        <ModeButton />
      </main>
    </div>
  );
}

function Steps() {
  const text = useWords(words);
  const { steps, current, onChoose } = use(ProgressContext);
  const [open, setOpen] = useState(false);
  const list = useId();
  const at = steps.findIndex(({ key }) => key === current);
  return (
    <nav aria-label={text.setupSteps} className="relative mt-3 lg:mt-11">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-control text-start font-semibold lg:hidden"
      >
        {text.setupStepOf(at + 1, steps.length, text.setupStep[current])}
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
          const { key, done } = step;
          const isCurrent = key === current;
          const isDone = done && !isCurrent;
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
                {isDone ? <Glyph icon={CheckIcon} size={14} /> : index + 1}
              </span>
              <span>{text.setupStep[key]}</span>
              {isDone && <span className="sr-only">{text.setupStepDone}</span>}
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
              {onChoose && !isCurrent && canReopen(step) ? (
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

export const setupForm = 'mt-7 flex flex-col gap-6';
