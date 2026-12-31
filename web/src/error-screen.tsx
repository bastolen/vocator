import { ArrowClockwiseIcon } from '@phosphor-icons/react';
import { useEffect, type ReactNode } from 'react';

import { Button, directionOf, Dot, readLanguage, useWords } from '@vocator/ui-kit';

import { ErrorBoundary } from './error-boundary.tsx';
import { CrashCode, errorDot, ErrorPage, loadAgain, useCrashCode } from './error-page.tsx';
import { errorWords } from './error-words.ts';

/** The page without the menu, for when there is nothing around it. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <header data-surface="wine" className="px-6 py-4 max-sm:px-5">
        <img src="/assets/logo.svg" alt="Vocator" className="w-[110px]" />
      </header>
      <main className="grid grow">{children}</main>
    </div>
  );
}

/** Goes around everything, so there is always a page that says what happened. */
export function CatchAll({ children }: { children: ReactNode }) {
  return <ErrorBoundary instead={(error) => <Crashed error={error} />}>{children}</ErrorBoundary>;
}

/** Finds out the language itself, because what does that for the other screens may have crashed. */
function Crashed({ error }: { error: unknown }) {
  const language = readLanguage();
  const text = language === 'nl' ? errorWords.nl : errorWords.en;
  const code = useCrashCode(error);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = directionOf(language);
  }, [language]);
  return (
    <Frame>
      <ErrorPage
        title={text.everything}
        picture={<Dot className={errorDot} />}
        text={text.everythingText}
        buttons={
          <Button type="button" size="large" icon={ArrowClockwiseIcon} onClick={loadAgain}>
            {text.loadAgain}
          </Button>
        }
        code={<CrashCode code={code} text={text} />}
      />
    </Frame>
  );
}

/** For when Vocator does not answer, so nobody knows yet who is signed in. */
export function Away({ busy, onRetry }: { busy: boolean; onRetry: () => void }) {
  const text = useWords(errorWords);
  return (
    <Frame>
      <ErrorPage
        title={text.away}
        picture={<Dot className={errorDot} />}
        text={text.awayText}
        buttons={
          <Button
            type="button"
            size="large"
            icon={ArrowClockwiseIcon}
            busy={busy}
            onClick={onRetry}
          >
            {text.tryAgain}
          </Button>
        }
      />
    </Frame>
  );
}
