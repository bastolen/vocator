import { useEffect, useRef, useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import { toast, useWords } from '@vocator/ui-kit';

import type { AudienceCount } from '../../../server/src/broadcast-people.ts';
import type { Broadcast as Row } from '../../../server/src/broadcasts.ts';
import { useNewest } from '../use-newest.ts';
import { sendWords } from './send-words.ts';

/** As the server gives it, with moments as text. */
export type Broadcast = {
  [Key in keyof Row]: Date extends Row[Key] ? string | Exclude<Row[Key], Date> : Row[Key];
};

/** Who a broadcast goes to. */
export interface People {
  email: string;
  segments: string[];
  without: string[];
  again: boolean;
}

/** Counts who gets it. What was there stays until the new numbers come. */
export function useCount(people: People) {
  const wanted = JSON.stringify(people);
  const [answer, setAnswer] = useState<{ of?: string; count?: AudienceCount; failed?: unknown }>(
    {},
  );
  const [round, setRound] = useState(0);
  const hasPeople = people.segments.length > 0;
  // Without anyone there is nothing to keep either.
  if (!hasPeople && answer.of !== undefined) {
    setAnswer({});
  }
  useEffect(() => {
    if (!hasPeople) {
      return;
    }
    const stop = new AbortController();
    api<AudienceCount>('/broadcasts/count', { json: JSON.parse(wanted), signal: stop.signal }).then(
      (count) => !stop.signal.aborted && setAnswer({ of: wanted, count }),
      (failed) => !stop.signal.aborted && setAnswer({ of: wanted, failed }),
    );
    return () => stop.abort();
  }, [wanted, hasPeople, round]);
  return {
    ...answer,
    isBusy: hasPeople && answer.of !== wanted,
    again: () => setRound((round) => round + 1),
  };
}

export const isOver = ({ status }: Broadcast) => status === 'sent' || status === 'stopped';

/** The broadcasts of an email. It follows what happens to them, and sends what this page has to. */
export function useBroadcasts(email: { id: string; name: string }) {
  const text = useWords(sendWords);
  const answer = useApi<Broadcast[]>(`/broadcasts?email=${email.id}`);
  /** The newest answers for single ones, which are newer than the list. */
  const [changed, setChanged] = useState<Record<string, Broadcast>>({});
  /** What this page sends. */
  const [sends, setSends] = useState<string>();
  /** What needs no pause when this page stops sending it. */
  const done = useRef<string>(undefined);
  const list = answer.data?.map((one) => changed[one.id] ?? one);
  const added = Object.values(changed).filter(({ id }) => !list?.some((one) => one.id === id));
  const all = list && [...added, ...list];

  const take = (broadcast: Broadcast) =>
    setChanged((before) => ({ ...before, [broadcast.id]: broadcast }));

  const now = useNewest({ text, email });

  useEffect(() => {
    if (!sends) {
      return;
    }
    let here = true;
    let timer: ReturnType<typeof setTimeout>;
    const path = `/broadcasts/${sends}`;
    const end = () => {
      done.current = sends;
      setSends(undefined);
    };
    async function next() {
      let wait = 5;
      try {
        const broadcast = await api<Broadcast & { wait: number }>(`${path}/next`, { json: {} });
        if (!here) {
          return;
        }
        take(broadcast);
        const { way, status } = broadcast;
        const goesOn = way === 'browser' && (status === 'planned' || status === 'sending');
        if (!goesOn) {
          return end();
        }
        wait = broadcast.wait;
      } catch {
        // Without a connection, it tries again in a moment.
        if (!here) {
          return;
        }
      }
      timer = setTimeout(() => void next(), wait * 1000);
    }
    const pause = () => {
      here = false;
      clearTimeout(timer);
      // It still arrives when the page closes.
      return api(`${path}/pause`, { json: {}, keepalive: true }).catch(() => {});
    };
    const sayLeft = () => {
      const { text, email } = now.current;
      toast({ kind: 'info', title: text.leftPage(email.name) });
    };
    // The browser asks whether someone is sure.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const leave = () => {
      void pause();
      // The browser can show this page again as it was.
      end();
    };
    void next();
    addEventListener('beforeunload', warn);
    addEventListener('pagehide', leave);
    return () => {
      removeEventListener('beforeunload', warn);
      removeEventListener('pagehide', leave);
      here = false;
      clearTimeout(timer);
      // It ended, or someone paused it with the button.
      if (done.current === sends) {
        return;
      }
      void pause();
      sayLeft();
    };
  }, [sends, now]);

  const busy = all?.filter((one) => !isOver(one) && one.id !== sends && isGoing(one)) ?? [];
  const ids = busy.map(({ id }) => id).join();
  useEffect(() => {
    if (!ids) {
      return;
    }
    let here = true;
    const timer = setInterval(() => {
      for (const id of ids.split(',')) {
        // Without an answer, it looks again in a moment.
        api<Broadcast>(`/broadcasts/${id}`).then(
          (one) => here && take(one),
          () => {},
        );
      }
    }, 2000);
    return () => {
      here = false;
      clearInterval(timer);
    };
  }, [ids]);

  return {
    ...answer,
    data: all,
    sends,
    /** After starting or continuing one, which this page then sends when that was asked. */
    follow(broadcast: Broadcast) {
      take(broadcast);
      if (broadcast.way !== 'browser' || isOver(broadcast)) {
        return;
      }
      done.current = undefined;
      setSends(broadcast.id);
    },
    async change(id: string, what: 'pause' | 'stop') {
      const broadcast = await api<Broadcast>(`/broadcasts/${id}/${what}`, { json: {} });
      take(broadcast);
      if (id !== sends) {
        return;
      }
      done.current = id;
      setSends(undefined);
    },
  };
}

/** Whether something happens to it by itself soon. */
const isGoing = ({ status, startAt }: Broadcast) =>
  status === 'sending' || (status === 'planned' && Date.parse(startAt) < Date.now() + 60_000);
