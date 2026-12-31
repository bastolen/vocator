import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { api, ApiError, isOffline } from '@vocator/plugin-kit/screen';
import type { Unchecked } from '@vocator/plugin-kit/screen';

import type { DashboardAnswer } from '../../../server/src/dashboard.ts';
import { useNewest } from '../use-newest.ts';

/** After this many seconds, coming back to the page counts again. The server has the same number. */
const staysNew = 5 * 60;

type Answers = Map<string, DashboardAnswer<Unchecked> & { at: number }>;
/** What the page got before, because a part that moves to the other column starts again. */
export const AnswersContext = createContext<Answers>(new Map());

/**
 * The numbers of one part. First it shows what was counted last, however old that is, and then it asks for
 * new numbers when it is time. A page that stays open asks nothing, until someone comes back to it.
 */
export function usePart<Data>(id: string) {
  const before = useContext(AnswersContext);
  const [answer, setAnswer] = useState<(DashboardAnswer<Data> & { at: number }) | undefined>(() =>
    before.get(id),
  );
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const latest = useNewest(answer);
  const isOpen = useRef(false);
  const isBusy = useRef(false);
  const path = `/dashboard/parts/${encodeURIComponent(id)}`;

  const ask = useCallback(async (work: () => Promise<void>) => {
    if (isBusy.current) {
      return;
    }
    isBusy.current = true;
    setBusy(true);
    try {
      await work();
      if (isOpen.current) {
        setError(undefined);
      }
    } catch (error) {
      if (isOpen.current) {
        setError(error);
      }
    } finally {
      isBusy.current = false;
      if (isOpen.current) {
        setBusy(false);
      }
    }
  }, []);
  const get = useCallback(
    async (count?: { force: boolean }) => {
      const answer = await api<DashboardAnswer<Data>>(
        count ? `${path}/count` : path,
        count && { json: count },
      );
      const now = { ...answer, at: Date.now() };
      before.set(id, now);
      if (isOpen.current) {
        setAnswer(now);
      }
      return answer;
    },
    [path, id, before],
  );

  useEffect(() => {
    isOpen.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- It shows that it is busy from the start.
    void ask(async () => {
      if ((await get()).old) {
        await get({ force: false });
      }
    });
    function comeBack() {
      const { current: now } = latest;
      if (document.visibilityState !== 'visible' || !now) {
        return;
      }
      if (ageOf(now) >= staysNew) {
        void ask(async () => void (await get({ force: false })));
      }
    }
    document.addEventListener('visibilitychange', comeBack);
    return () => {
      isOpen.current = false;
      document.removeEventListener('visibilitychange', comeBack);
    };
  }, [ask, get, latest]);

  const refresh = useCallback(() => ask(async () => void (await get({ force: true }))), [ask, get]);

  const data = answer?.data ?? undefined;
  const failed = Boolean(error) || Boolean(answer?.failed);
  const noAccess = error instanceof ApiError && error.status === 403;
  return {
    ...{ data, busy, refresh, offline: isOffline(error) },
    /** While it counts for the first time, there is nothing to show yet. */
    state: noAccess
      ? ('no-access' as const)
      : data !== undefined
        ? ('ready' as const)
        : failed && !busy
          ? ('failed' as const)
          : ('loading' as const),
    /** The numbers are there, but newer ones are not. */
    failed: failed && !busy && data !== undefined,
    /** When it was counted, by the clock of this device. */
    countedAt: answer?.age == null ? undefined : answer.at - answer.age * 1000,
  };
}

const ageOf = ({ age, at }: { age: number | null; at: number }) =>
  (age ?? Infinity) + (Date.now() - at) / 1000;
