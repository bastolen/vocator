import { useEffect, useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { toast, useLanguage, useWords } from '@vocator/ui-kit';

import { useNewest } from '../use-newest.ts';
import { useExplain, useQuickTask } from '../use-task.ts';
import { bulkWords } from './bulk-words.ts';
import type { Search } from './use-contacts.ts';

/** The ticked contacts, or everyone in the list. */
export type Target = { ids: string[] } | Pick<Search, 'query' | 'anonymous' | 'rules' | 'import'>;
export type BulkKind = 'tags' | 'owner' | 'plugin' | 'campaign' | 'delete';

const doneWords = {
  tags: 'changed',
  owner: 'changed',
  plugin: 'changed',
  campaign: 'started',
  delete: 'deleted',
} as const;

export interface BulkChange {
  id: string;
  kind: BulkKind;
  total: number;
  done: number;
  changed: number;
  ended: boolean;
  /** The command that does it on the server does not run now. */
  waiting: boolean;
  problem: 'stopped' | 'failed' | null;
}

/**
 * What someone ticked. It stays on other pages and in another order, but another search or filter
 * starts again, because then they no longer see who is in it.
 */
export function useSelection(search: Search, onPage: string[]) {
  const { query, anonymous, rules, import: imported } = search;
  const list = { query, anonymous, ...(rules && { rules }), ...(imported && { import: imported }) };
  const of = JSON.stringify(list);
  const nothing: { of: string; ids: string[]; all?: boolean } = { of, ids: [] };
  const [chosen, setChosen] = useState(nothing);
  const { ids, all = false } = chosen.of === of ? chosen : nothing;
  return {
    ids: all ? onPage : ids,
    all,
    any: all || ids.length > 0,
    target: (all ? list : { ids }) as Target,
    everyone: list as Target,
    /** What is ticked on this page now. */
    select(next: string[]) {
      const others = all ? [] : ids.filter((id) => !onPage.includes(id));
      setChosen({ of, ids: [...others, ...next.filter((id) => onPage.includes(id))] });
    },
    selectAll: () => setChosen({ of, ids: [], all: true }),
    clear: () => setChosen(nothing),
  };
}

/** Counts with how many contacts someone may do this. */
function useBulkCount(target: Target, kind: BulkKind | 'export') {
  const wanted = JSON.stringify({ target, kind });
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<{ of?: string; total?: number; failed?: unknown }>({});
  /** Which count this is, so an answer to an older one does not show. */
  const of = `${round} ${wanted}`;
  useEffect(() => {
    const stop = new AbortController();
    api<{ total: number }>('/contacts/bulk/count', {
      json: JSON.parse(wanted),
      signal: stop.signal,
    }).then(
      ({ total }) => !stop.signal.aborted && setAnswer({ of, total }),
      (failed) => !stop.signal.aborted && setAnswer({ of, failed }),
    );
    return () => stop.abort();
  }, [wanted, of]);
  const { total, failed } = answer.of === of ? answer : {};
  return { total, failed, again: () => setRound((round) => round + 1) };
}

/** Says how many contacts it is for, which can be fewer than someone selected. */
export function useAbout(
  { target, selected }: { target: Target; selected: number },
  kind: BulkKind | 'export',
) {
  const text = useWords(bulkWords);
  const { number } = useLanguage();
  const explain = useExplain();
  const { total, failed, again } = useBulkCount(target, kind);
  const missing = total === undefined ? 0 : selected - total;
  const intro = failed
    ? explain(failed)
    : total === undefined
      ? text.counting
      : total === 0
        ? text.nobody
        : [text.about(total, number(total)), missing > 0 && text.notAll(missing, number(missing))]
            .filter(Boolean)
            .join(' ');
  return { total, intro, missing, again };
}

/** The changes that are still going on, also after opening the page again. */
export function useBulkChanges(onChanged: () => void) {
  const text = useWords(bulkWords);
  const { number } = useLanguage();
  const quickly = useQuickTask();
  const [busy, setBusy] = useState<BulkChange[]>([]);
  const now = useNewest({ busy, tell, onChanged });

  /** Says how it ended. */
  function tell({ kind, changed, problem }: BulkChange) {
    const done = text[doneWords[kind]](changed, number(changed));
    if (problem === 'failed') {
      toast({ kind: 'failed', title: text.failed(done) });
    } else if (problem === 'stopped') {
      toast({ title: text.stopped(done) });
    } else {
      toast({
        title: changed ? done : kind === 'campaign' ? text.nobodyAdded : text.nothingChanged,
      });
    }
  }

  function take(change: BulkChange) {
    const others = now.current.busy.filter(({ id }) => id !== change.id);
    setBusy(change.ended ? others : [...others, change].sort((a, b) => (a.id < b.id ? -1 : 1)));
    if (!change.ended) {
      return;
    }
    now.current.tell(change);
    now.current.onChanged();
  }

  useEffect(() => {
    let here = true;
    api<BulkChange[]>('/contacts/bulk').then(
      (known) => here && known.length && setBusy(known),
      // The list works without it.
      () => {},
    );
    return () => void (here = false);
  }, []);

  const takeNow = useNewest(take);
  const ids = busy.map(({ id }) => id).join();
  useEffect(() => {
    if (!ids) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let here = true;
    async function look() {
      for (const id of ids.split(',')) {
        // Without an answer, it looks again in a moment.
        const change = await api<BulkChange>(`/contacts/bulk/${id}`).catch(() => undefined);
        if (!here) {
          return;
        }
        // It can have ended by the button in the meantime.
        if (change && now.current.busy.some((known) => known.id === id)) {
          takeNow.current(change);
        }
      }
      timer = setTimeout(() => void look(), 1000);
    }
    timer = setTimeout(() => void look(), 1000);
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [ids, now, takeNow]);

  return {
    busy,
    take,
    stop: (id: string) =>
      quickly(async () => {
        const change = await api<BulkChange>(`/contacts/bulk/${id}/stop`, { json: {} });
        if (now.current.busy.some((known) => known.id === id)) {
          take(change);
        }
      }),
  };
}
