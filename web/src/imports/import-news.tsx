import { useEffect } from 'react';
import { useNavigate } from 'react-router';

import { api } from '@vocator/plugin-kit/screen';
import { toast, useWords } from '@vocator/ui-kit';

import { useNewest } from '../use-newest.ts';
import type { ImportInList } from './use-imports.ts';
import { importWords } from './words.ts';

/** How often to ask while an import of this person is busy. */
const rest = 5000;

/** Says on every page that an import of this person ended. */
export function ImportNews({ pathname }: { pathname: string }) {
  const text = useWords(importWords);
  const navigate = useNavigate();
  const now = useNewest({ text, navigate });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const lookNow = () => void look();
    async function look() {
      // Nobody sees it now, so it can wait until they are back.
      if (document.hidden) {
        return;
      }
      const news = await api<{ imports: ImportInList[]; working: boolean }>('/imports/news', {
        method: 'POST',
      }).catch(() => undefined);
      for (const { id, name, status } of news?.imports ?? []) {
        const path = `/contacts/import/${id}`;
        if (location.pathname.endsWith(path)) {
          continue;
        }
        const isDone = status === 'done';
        toast({
          kind: isDone ? 'done' : 'wait',
          title: now.current.text.news(`\u2068${name}\u2069`, isDone),
          action: {
            label: now.current.text.seeReport,
            onClick: () => now.current.navigate(path),
          },
        });
      }
      clearTimeout(timer);
      if (current && news?.working) {
        timer = setTimeout(lookNow, rest);
      }
    }
    lookNow();
    document.addEventListener('visibilitychange', lookNow);
    return () => {
      current = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', lookNow);
    };
  }, [pathname, now]);
  return null;
}
