import { useEffect, useState } from 'react';

import { ApiError } from '@vocator/plugin-kit/screen';
import { toast, useWords } from '@vocator/ui-kit';

import { sure } from './sure.ts';
import { words } from './words.ts';

/** Says in the user's language what went wrong. */
export function useExplain() {
  const text = useWords(words);
  return (error: unknown) => {
    if (!(error instanceof ApiError)) {
      return sure(text.errors.offline);
    }
    if (error.code === 'too-many') {
      return text.tooMany(error.wait ?? 60);
    }
    return text.errors[error.code ?? ''] ?? error.message;
  };
}

/** For something that a button starts: whether it is busy, and what went wrong. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const explain = useExplain();

  /** Says whether it worked. */
  async function run(work: () => Promise<unknown>) {
    if (busy) {
      return false;
    }
    setBusy(true);
    setError(undefined);
    try {
      await work();
      return true;
    } catch (error) {
      if (!isCancelled(error)) {
        setError(error);
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    run,
    error: error as ApiError | undefined,
    problem: error ? explain(error) : undefined,
    clear: () => setError(undefined),
  };
}

/** For a change without a form around it. What goes wrong shows up in the corner. */
export function useQuickTask() {
  const explain = useExplain();
  return async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      if (!isCancelled(error)) {
        toast({ kind: 'failed', title: explain(error) });
      }
    }
  };
}

/** Someone closed the question for their password, so there is nothing to report. */
const isCancelled = (error: unknown) => error instanceof ApiError && error.code === 'cancelled';

/** Counts down the seconds that a wrong password has to wait. */
export function useWait(error: ApiError | undefined) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!error?.wait) {
      return;
    }
    const until = Date.now() + error.wait * 1000;
    const count = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    count();
    const timer = setInterval(count, 250);
    return () => clearInterval(timer);
  }, [error]);
  return error?.wait ? left : 0;
}
