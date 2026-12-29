import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from 'react-router';

import { Button, Dialog, Page, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

/**
 * Asks before someone loses what they typed: on the way out of the form, with the back button of the
 * browser, and when they close the tab. Call `saved` before going on after saving.
 */
export function useKeepTyped(changed: boolean) {
  const text = useWords(words);
  const sure = useRef(false);
  const [leave, setLeave] = useState<() => void>();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      changed && !sure.current && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!changed) {
      return;
    }
    const ask = (event: BeforeUnloadEvent) => !sure.current && event.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [changed]);

  function stay() {
    setLeave(undefined);
    blocker.reset?.();
  }
  function go() {
    sure.current = true;
    setLeave(undefined);
    if (blocker.state === 'blocked') {
      blocker.proceed();
    } else {
      leave?.();
    }
  }
  return {
    saved: () => void (sure.current = true),
    /** Closes the form with `close`, after asking if that is needed. */
    close: (close: () => void) => (changed ? setLeave(() => close) : close()),
    question: (
      <Dialog
        open={Boolean(leave) || blocker.state === 'blocked'}
        onClose={stay}
        onSubmit={go}
        title={text.loseTitle}
        intro={text.loseText}
        actions={
          <>
            <Button type="button" kind="second" onClick={stay}>
              {text.keepEditing}
            </Button>
            <Button kind="danger">{text.lose}</Button>
          </>
        }
      />
    ),
  };
}

/** A form that is a dialog over a page, or a page itself. */
export function FormScreen({
  asPage,
  title,
  intro,
  back,
  actions,
  question,
  onClose,
  onSubmit,
  children,
}: {
  asPage?: boolean;
  title: string;
  intro?: string;
  /** Where the arrow of the page goes. */
  back?: string;
  actions: ReactNode;
  /** Of `useKeepTyped`. */
  question: ReactNode;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {asPage ? (
        <Page title={title} intro={intro} back={back}>
          <form
            className="flex max-w-[560px] flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            {children}
            <div className="mt-1 flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse">
              {actions}
            </div>
          </form>
        </Page>
      ) : (
        <Dialog
          large
          open
          title={title}
          intro={intro}
          actions={actions}
          onClose={onClose}
          onSubmit={onSubmit}
        >
          {children}
        </Dialog>
      )}
      {question}
    </>
  );
}
