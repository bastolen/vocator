import { useEffect, useRef } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { useMode, type Mode } from '@vocator/ui-kit';

import { useQuickTask } from './use-task.ts';

/**
 * Keeps light or dark the same as in the account, on every device. What someone picks now goes
 * first, also when that was on the login screen.
 */
export function useSavedMode(inAccount: Mode | null) {
  const { mode, chosen, follow } = useMode();
  const run = useQuickTask();
  const saved = useRef(inAccount);
  useEffect(() => {
    if (saved.current === mode) {
      return;
    }
    if (chosen) {
      saved.current = mode;
      void run(() => api('/account/mode', { method: 'PUT', json: { mode } }));
    } else if (saved.current) {
      follow(saved.current);
    }
  }, [mode, chosen]);
}
