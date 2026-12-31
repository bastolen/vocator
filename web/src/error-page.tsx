import { ArrowClockwiseIcon, FloppyDiskIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { matchPath, useLocation } from 'react-router';

import { useUser } from '@vocator/plugin-kit/screen';
import { Button, Dot, IconTile, Notice, useWords } from '@vocator/ui-kit';

import { errorWords } from './error-words.ts';
import { reportCrash } from './report-crash.ts';

/** Loads the page again, and with it everything that may be stuck. */
export const loadAgain = () => location.reload();

/**
 * What shows in place of a screen. It uses nothing around it, such as the language or the router, so
 * it also works when those are what crashed.
 */
export function ErrorPage({
  title,
  picture,
  text,
  notice,
  buttons,
  code,
}: {
  title: string;
  picture: ReactNode;
  text: string;
  notice?: ReactNode;
  buttons: ReactNode;
  /** The line with the code for an administrator. */
  code?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | Vocator`;
    // What someone was doing is gone, so a screen reader starts at what happened.
    heading.current?.focus();
  }, [title]);
  return (
    <div
      data-error-page
      className="flex min-h-full flex-col items-center justify-center px-5 py-10 text-center max-sm:py-7"
    >
      {picture}
      <h1
        ref={heading}
        tabIndex={-1}
        className="mt-6 font-display text-title font-bold tracking-[-0.012em] text-balance wrap-anywhere outline-none max-sm:text-[30px] max-sm:leading-[35px] rtl:tracking-normal"
      >
        {title}
      </h1>
      <p className="mt-2 max-w-[460px] text-lead text-pretty text-text-muted">{text}</p>
      {notice && <div className="mt-5 max-w-[460px] text-start">{notice}</div>}
      <div className="mt-7 flex justify-center gap-3 max-sm:w-full max-sm:max-w-[340px] max-sm:flex-col">
        {buttons}
      </div>
      {code}
    </div>
  );
}

export const errorDot = 'w-[232px] max-sm:w-[184px]';

/** The code of a crash, once it is in the log. */
export function useCrashCode(error: unknown) {
  const [code, setCode] = useState<string>();
  useEffect(() => {
    let current = true;
    void reportCrash(error).then((code) => current && setCode(code));
    return () => {
      current = false;
    };
  }, [error]);
  return code;
}

/** Tells an administrator where to look. */
export function CrashCode({
  code,
  text,
}: {
  code?: string;
  text: { codeBefore: string; codeAfter: string };
}) {
  return (
    // It comes a moment after the title, so its place is there from the start and nothing moves.
    <p role="status" className="mt-7 min-h-9 max-w-[460px] text-small text-text-muted">
      {code && (
        <>
          {text.codeBefore}{' '}
          <code dir="ltr" className="font-mono whitespace-nowrap">
            {code}
          </code>
          . {text.codeAfter}
        </>
      )}
    </p>
  );
}

const editors = ['emails', 'patterns', 'forms', 'pages', 'campaigns'] as const;

/** Which editor an address opens, for someone who may work in it. */
function useEditor() {
  const { pathname } = useLocation();
  const { may } = useUser();
  const id = matchPath('/:kind/:id', pathname)?.params;
  const editor = editors.find((kind) => kind === id?.kind);
  return editor && id?.id !== 'new' && may(`${editor}.edit`) ? editor : undefined;
}

/** In place of a screen that crashed. The menu is still there. */
export function CrashedScreen({ error, plugin }: { error: unknown; plugin?: string }) {
  const text = useWords(errorWords);
  const code = useCrashCode(error);
  const editor = useEditor();
  const isDashboard = useLocation().pathname === '/';
  const own = editor && text.editors[editor];
  return (
    <ErrorPage
      title={plugin ? text.plugin(`\u2068${plugin}\u2069`) : text.screen}
      // Someone who may have lost work first wants to know what happened to it.
      picture={own ? <IconTile icon={FloppyDiskIcon} size={64} /> : <Dot className={errorDot} />}
      text={own ? own.saves : plugin ? text.pluginText : text.screenText}
      notice={
        own && (
          <Notice tone="wait" title={text.maybeGone}>
            {own.look}
          </Notice>
        )
      }
      buttons={
        <>
          <Button type="button" size="large" icon={ArrowClockwiseIcon} onClick={loadAgain}>
            {own ? own.open : text.tryAgain}
          </Button>
          {!isDashboard && (
            <Button kind="second" size="large" to="/">
              {text.toDashboard}
            </Button>
          )}
        </>
      }
      code={<CrashCode code={code} text={text} />}
    />
  );
}

/**
 * For an address without a screen, and for a screen that this person may not open. It never says
 * which of the two it is.
 */
export function NotHere() {
  const text = useWords(errorWords);
  return (
    <ErrorPage
      title={text.notHere}
      picture={<Dot pose="look" className={errorDot} />}
      text={text.notHereText}
      buttons={
        <Button size="large" to="/">
          {text.toDashboard}
        </Button>
      }
    />
  );
}
