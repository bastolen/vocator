import { useCallback, useEffect, useState } from 'react';

import { api, isOffline } from '@vocator/plugin-kit/screen';

import type { RunShown, StepDone } from '../../../server/src/campaign-history.ts';
import type { ContactChanges } from '../../../server/src/contact-events.ts';
import type { ShownAnswer } from '../../../server/src/form-entries.ts';
import type { SegmentMove } from '../../../server/src/segment-uses.ts';
import type { ShownDevice } from '../../../server/src/timeline.ts';
import type { ShownVisit } from '../../../server/src/website-visits.ts';

/** As the browser gets it. */
export type Run = Omit<RunShown, 'endedAt' | 'steps'> & {
  endedAt: string | null;
  steps: (Omit<StepDone, 'at'> & { at: string })[];
};

/** Something that happened with a contact. */
export interface ContactEvent {
  id: string;
  at: string;
  /** One of a plugin looks like `hello:greeted`. */
  kind: string;
  /** Nobody when an import, an app or a plugin did it. */
  userName: string | null;
  /** The name of another contact that it is about, when this person may see it. */
  other?: string | null;
  /** What someone filled in, when this person may see entries. */
  answers?: ShownAnswer[];
  /** What a run of a campaign did, when this person may see campaigns. */
  run?: Run;
  /** The pages of a visit to a website. */
  visit?: Omit<ShownVisit, 'lastViewAt'>;
  /** With what someone visited a website, or opened or clicked in an email. */
  device?: ShownDevice;
  /** When the mail service said that the email arrived. */
  arrivedAt?: string;
  /** The address behind a link with a merge tag, when this person may see it. */
  opened?: string;
  details: Omit<ContactChanges, 'import' | 'form' | 'email' | 'broadcast' | 'campaign'> &
    Partial<SegmentMove> & {
      what?: string;
      detail?: string;
      /** What caused it, in the words of a plugin. */
      why?: string;
      /** With the ID when this person can open it. */
      import?: { id?: string; name: string };
      /** With the IDs when this person can open the entry. */
      form?: { id?: string; name: string; entry?: string };
      /** With the IDs when this person may see emails. */
      email?: { id?: string; name: string; version?: number; sent?: string };
      /** Only the names of segments that this person may see. */
      broadcast?: { segments: string[] };
      /** With the IDs when this person may see campaigns. */
      campaign?: { id?: string; name: string; run?: string };
    };
  note: string | null;
  changedAt: string | null;
  mayEdit: boolean;
  mayDelete: boolean;
}

export type Only =
  | ''
  | 'people'
  | 'notes'
  | 'changes'
  | 'segments'
  | 'scores'
  | 'campaigns'
  | 'emails'
  | 'forms'
  | 'visits'
  | 'plugins';

interface Answer {
  events: ContactEvent[];
  /** Whether there are older ones. */
  more: boolean;
  counts: Record<Exclude<Only, ''> | 'all', number>;
}

const pageSize = 25;

/**
 * Loads the timeline again when `contact` does. What was there stays until then, so the page does not
 * jump. Older events come by asking for a longer list, so none is in it twice after a change.
 */
export function useTimeline(contact: { id: string }, only: Only) {
  const { id } = contact;
  const [limit, setLimit] = useState(pageSize);
  const [answer, setAnswer] = useState<{ data?: Answer; failed?: unknown; of?: string }>({});
  const [round, setRound] = useState(0);
  const path = `/contacts/${id}/events?limit=${limit}${only && `&only=${only}`}`;

  useEffect(() => {
    let current = true;
    api<Answer>(path).then(
      (data) => current && setAnswer({ data, of: path }),
      (failed) => current && setAnswer({ failed, of: path }),
    );
    return () => {
      current = false;
    };
  }, [path, contact, round]);

  const reload = useCallback(() => setRound((round) => round + 1), []);
  const { data, failed, of } = answer;
  return {
    data,
    reload,
    onRetry: () => {
      setAnswer({});
      reload();
    },
    /** Whether it still waits for what someone asked for last. */
    waiting: of !== path,
    showOlder: () => setLimit((limit) => limit + pageSize),
    restart: () => setLimit(pageSize),
    offline: isOffline(failed),
    state: failed ? ('failed' as const) : data ? ('ready' as const) : ('loading' as const),
  };
}
