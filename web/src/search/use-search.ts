import { useEffect, useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';

import { isEnough } from '../../../server/src/search-text.ts';
import type { FoundGroup } from '../../../server/src/search.ts';

/** In milliseconds. Someone who types on does not need the answer. */
const pause = 120;

/** What the server finds. Only the answer to what someone typed last counts. */
export function useSearch(query: string) {
  const typed = query.trim();
  const [answer, setAnswer] = useState<{ typed: string; groups: FoundGroup[]; failed?: boolean }>({
    ...{ typed: '', groups: [] },
  });
  const isAsked = isEnough(typed);
  if (!isAsked && answer.typed) {
    setAnswer({ typed: '', groups: [] });
  }

  useEffect(() => {
    if (!isAsked) {
      return;
    }
    const request = new AbortController();
    const search = async () => {
      try {
        const { signal } = request;
        const { groups } = await api<{ groups: FoundGroup[] }>('/search', {
          ...{ json: { typed }, signal },
        });
        if (!signal.aborted) {
          setAnswer({ typed, groups });
        }
      } catch {
        if (!request.signal.aborted) {
          setAnswer({ typed, groups: [], failed: true });
        }
      }
    };
    const timer = setTimeout(() => void search(), pause);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [typed, isAsked]);

  return {
    /** Those of what someone typed before stay until the new ones are there. */
    groups: isAsked ? answer.groups : [],
    failed: isAsked && Boolean(answer.failed),
    busy: isAsked && answer.typed !== typed,
  };
}
